import type { ReplyRecord, ReplyState } from "./reply/resources";
import type { Stage } from "./reply/stream";

export interface Named {
	id: string;
	name: string;
}
export type Mode = "chat" | "work";
export type View = "Channels" | "Library";
export type AssetKind =
	| "Script"
	| "Character"
	| "Voice"
	| "Storyboard"
	| "Transcript"
	| "Visual"
	| "Hooks"
	| "Image prompts"
	| "Video prompts"
	| "Packaging";
export interface Brief {
	topic: string;
	audience: string;
	duration: number;
	aspect: string;
	tone: string;
	character: string;
	voice: string;
	ending: string;
}
export interface Shot {
	id: string;
	start: number;
	end: number;
	action: string;
	framing?: string;
	motion?: string;
	sound?: string;
	transition?: string;
}
export interface Reference {
	id: string;
	version: number;
	startSeconds?: number;
}
export interface Citation extends Reference {
	startSeconds: number;
}
export interface Asset {
	messageId?: string;
	media?: {
		mime:
			| "image/png"
			| "image/jpeg"
			| "image/webp"
			| "audio/mpeg"
			| "audio/wav"
			| "video/mp4"
			| "video/webm";
		base64: string;
		width?: number;
		height?: number;
		durationMs?: number;
		captions?: string;
	};
	id: string;
	title: string;
	kind: AssetKind;
	version: number;
	content: string;
	source: string;
	chatId?: string;
	outputId?: string;
	parentId?: string;
	rootId?: string;
	videoId?: string;
	channelId?: string;
	language?: string;
	segments?: { startSeconds: number; endSeconds?: number; text: string }[];
	shots?: Shot[];
	brief?: Brief;
	references?: Reference[];
}
export type Status =
	| "ready"
	| "queued"
	| "syncing"
	| "partial"
	| "unavailable"
	| "failed"
	| "offline";
export interface Video {
	id: string;
	youtubeId: string;
	title: string;
	durationSeconds: number;
	status: Status;
}
interface Progress {
	status: Status;
	readyTranscriptCount: number;
	error?: string;
	failedIds?: string[];
}
interface Step extends Progress {
	delayMs: number;
}
export interface Channel extends Progress {
	id: string;
	title: string;
	handle: string;
	topic: string;
	initial: string;
	color: string;
	videoCount: number;
	recentVideos: Video[];
	linked: boolean;
	syncedAt: number;
	plan: Step[];
	retryPlan?: Step[];
	job?: { token: string; cursor: number; retry: boolean; failedIds: string[] };
}
export interface Output extends Named {
	type: string;
	preview?: string;
	assetId?: string;
	kind?: AssetKind;
	content?: string;
	shots?: Shot[];
	brief?: Brief;
	references?: Reference[];
	demoPreviewOnly?: boolean;
}
export interface Source extends Named {
	entries: string[];
}
export interface Message {
	editOf?: string;
	reply?: ReplyRecord;
	replyState?: ReplyState;
	stage?: Stage;
	project?: string;
	id: string;
	role: string;
	mode?: Mode;
	references?: Reference[];
	citations?: Citation[];
	outputIds?: string[];
	brief?: Brief;
	channelId?: string;
	storyboard?: { time: string; image: string; camera: string; sound: string }[];
	notes?: string[];
	text?: string;
	time?: string;
	more?: string;
	activity?: string;
	paragraphs?: string[];
	cards?: { id?: string; name: string; caption: string }[];
	comparison?: { name: string; tools: string[] }[];
	intro?: string;
	table?: { headers: string[]; rows: string[][] };
	citation?: string;
	description?: string;
	list?: string[];
	linkLabel?: string;
}
export interface Chat {
	id: string;
	title: string;
	placement: string;
	position: number;
	updated: number;
	project?: string;
	mode?: Mode;
	brief?: Brief;
	channelId?: string;
	references?: Reference[];
	connection: string;
	tags: string[];
	outputs: Output[];
	sources: Source[];
}
export interface Preferences {
	group: string;
	sort: string;
	hidden: string[];
}
export interface Workspace extends Named {
	tier: string;
	suggestions: string[];
	projects: Named[];
	sections: Named[];
	chats: Chat[];
	preferences: Preferences;
	channels: Channel[];
	assets: Asset[];
	kept: string[];
}
export function segmentAt(asset: Asset, seconds: number) {
	return asset.segments?.find((segment, index, segments) => {
		// Without an end time or a following line, only the start is known.
		const end = segment.endSeconds ?? segments[index + 1]?.startSeconds;
		return (
			seconds === segment.startSeconds ||
			(seconds > segment.startSeconds && end !== undefined && seconds < end)
		);
	});
}
export function available(data: Workspace, asset: Asset): boolean {
	return (
		asset.kind !== "Transcript" ||
		(!!asset.segments?.length &&
			(!asset.channelId ||
				data.kept.includes(asset.id) ||
				data.channels.some((c) => c.id === asset.channelId && c.linked)))
	);
}
export function chatFilters(data: Workspace, chat: Chat): string[] {
	const kinds = [
		...chat.outputs.map((o) => o.kind),
		...data.assets.filter((a) => a.chatId === chat.id).map((a) => a.kind),
	];
	const filters = [chat.mode === "work" ? "Work" : "Chat", ...chat.tags];
	if (chat.channelId) filters.push("Channel research");
	if (chat.project) filters.push("Project chats");
	if (data.assets.some((a) => a.chatId === chat.id))
		filters.push("Saved drafts");
	for (const kind of kinds) {
		if (kind === "Voice") filters.push("Voiceovers");
		else if (kind === "Storyboard") filters.push("Storyboards");
		else if (kind === "Script" || kind === "Hooks") filters.push("Scripts");
		else filters.push("Other files");
	}
	return filters;
}
export function visibleChats(data: Workspace, placement: string): Chat[] {
	const { sort, hidden } = data.preferences;
	return data.chats
		.filter(
			(chat) =>
				chat.placement === placement &&
				(!hidden.length ||
					!chatFilters(data, chat).some((tag) => hidden.includes(tag))),
		)
		.sort((a, b) =>
			sort === "Manual order" ? a.position - b.position : b.updated - a.updated,
		);
}
export function sectionError(input: string, sections: Named[]): string {
	const name = input.trim();
	if (!name) return "Enter a name";
	if (Array.from(name).length > 24) return "Use 24 characters or fewer";
	if (sections.some((s) => s.name.toLowerCase() === name.toLowerCase()))
		return "Section already exists";
	return "";
}
