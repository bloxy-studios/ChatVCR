import {
	available,
	segmentAt,
	type Asset,
	type Brief,
	type Citation,
	type Mode,
	type Output,
	type Reference,
	type Workspace,
} from "../../data/model";
import { clock, compose } from "./production";
import { replay } from "./demoReplies";
import type { ProviderRequest, Replay } from "./generation";
import type { ProviderPart, RunIds } from "../../data/reply/stream";
import type { ReplyFile } from "../../data/reply/resources";

export function resolveSelection(data: Workspace, selection: Reference[]) {
	const sources: Asset[] = [];
	const references: Reference[] = [];
	const gaps: string[] = [];
	let channelId: string | undefined;
	function add(asset: Asset, startSeconds?: number) {
		if (references.some((r) => r.id === asset.id) || references.length >= 32)
			return;
		if (!available(data, asset)) {
			gaps.push(`${asset.title} is unavailable.`);
			return;
		}
		if (data.channels.some((c) => c.id === asset.channelId && c.linked))
			channelId ??= asset.channelId;
		references.push({ id: asset.id, version: asset.version, startSeconds });
		if (startSeconds !== undefined && !segmentAt(asset, startSeconds)) {
			gaps.push(
				`${asset.title} · Transcript unavailable at ${clock(startSeconds)}. Choose a timestamp in the saved excerpt.`,
			);
			return;
		}
		sources.push(asset);
	}
	for (const ref of selection) {
		const channel = data.channels.find((c) => c.id === ref.id);
		if (channel) {
			if (!channel.linked) {
				gaps.push(`${channel.title} was unlinked.`);
				continue;
			}
			channelId ??= channel.id;
			const transcripts = data.assets.filter(
				(a) => a.channelId === ref.id && a.segments?.length,
			);
			for (const transcript of transcripts) {
				const explicit = selection.find(
					(r) => r.id === transcript.id && r.version === transcript.version,
				);
				add(transcript, explicit?.startSeconds);
			}
			if (transcripts.length < channel.videoCount)
				gaps.push(
					channel.title +
						" · " +
						transcripts.length +
						" of " +
						channel.videoCount +
						" video excerpts available locally.",
				);
		} else {
			const asset = data.assets.find(
				(a) => a.id === ref.id && a.version === ref.version,
			);
			if (asset) add(asset, ref.startSeconds);
			else gaps.push("A selected revision is unavailable.");
		}
	}
	return { sources, references, channelId, gaps };
}
export interface Request extends ReturnType<typeof resolveSelection> {
	text: string;
	mode: Mode;
	threadId: string;
	project?: string;
	brief?: Brief;
	previousOpening?: number;
	previousStoryboard?: Reference;
}
export interface Reply {
	text: string;
	citations?: Citation[];
	outputs?: Output[];
	brief?: Brief;
}
export interface ChatService {
	replay?: (
		request: ProviderRequest,
		ids: RunIds,
		signal: AbortSignal,
		delay?: number,
	) => Replay | undefined;
	delay?: number;
	stream?: (
		request: ProviderRequest,
		signal: AbortSignal,
		register: (files: ReplyFile[]) => void,
	) => AsyncIterable<ProviderPart>;
	reply: (request: Request, signal: AbortSignal) => Promise<Reply>;
}
function analyze(request: Request): Reply {
	const { text, sources, references } = request;
	const pacing = /\b(?:pace|pacing|rhythm|beats?)\b/i.test(text);
	const ending = /\b(?:payoff|end|ending)\b/i.test(text);
	const phrase = text
		.match(/["“]([^"”\n]{1,180})["”]/)?.[1]
		.trim()
		.toLowerCase();
	const citations: Citation[] = [];
	const findings: string[] = [];
	for (const source of sources.slice(0, 8)) {
		const segments = source.segments;
		if (!segments?.length) continue;
		const start = references.find((r) => r.id === source.id)?.startSeconds;
		let segment = start !== undefined ? segmentAt(source, start) : segments[0];
		if (phrase) {
			const candidates =
				start !== undefined ? [segment] : segments.slice(0, 500);
			segment = candidates.find((s) => s?.text.toLowerCase().includes(phrase));
		} else if (start === undefined) {
			if (ending) segment = segments[segments.length - 1];
			else if (pacing && segments[1]) segment = segments[1];
		}
		if (!segment) continue;
		const elapsed = segment.startSeconds - segments[0].startSeconds;
		const timing =
			pacing && elapsed > 0 ? `${elapsed} seconds after the first line · ` : "";
		findings.push(`${source.title} · ${timing}“${segment.text}”`);
		citations.push({
			id: source.id,
			version: source.version,
			startSeconds: segment.startSeconds,
		});
	}
	const limits =
		/retention|viral|click.through|\bctr\b|camera|movement|lens/i.test(text)
			? "Transcript text alone cannot verify camera movement, retention, click-through rates or why a video went viral. "
			: "";
	if (!citations.length) {
		if (phrase)
			return {
				text:
					limits +
					"I couldn’t find that phrase in the selected excerpts. Try a shorter quote or paste the relevant transcript.",
			};
		const saved = sources.find((a) => a.kind !== "Transcript");
		return {
			text:
				limits +
				(saved ? `Selected draft · ${saved.content.slice(0, 420)}\n\n` : "") +
				"I need a transcript excerpt to compare openings. Attach a ready video or paste the opening lines. As a starting point, show the result first and delay the explanation by one beat.",
		};
	}
	const both =
		citations.length === 2 &&
		citations.every((c) => c.startSeconds === 0) &&
		citations[0].id === "asset-5" &&
		citations[1].id === "asset-8";
	let observation =
		both && !pacing && !ending && !phrase
			? "Both open on the glow. The first directs your eye to the sand under someone’s feet. The second promises a whole beach turning blue. Try moving from a single footprint to the wider wave."
			: findings.join("\n");
	if (/thumbnail/i.test(text))
		observation +=
			"\n\nThumbnail idea · Isolate one bright footprint on a dark shoreline. The contrast keeps the question readable at small sizes.";
	else if (/title/i.test(text))
		observation +=
			"\n\nTitle idea · Why did the shore light up? It names the mystery without spoiling the explanation.";
	else if (pacing || ending)
		observation +=
			"\n\nSuggestion · Let the action answer the opening question, then hold the result for one beat. These excerpts cover only the opening.";
	else if (!both && !phrase)
		observation +=
			"\n\nSuggestion · Start with a visible change and follow it with a question the next shot can answer.";
	return { text: limits + observation, citations };
}
export function answer(request: Request): Reply {
	const prompt = request.text;
	if (
		!/video|short|script|idea|narrat|voice|character|hook|story|photo|shot|prompt|film|title|channel|scene|transcript|clip|intro|first|opening|cold[ -]open|audience|pace|pacing|thumbnail|payoff|viral|camera|retention|click.through|\bctr\b|reel|packag|angle|sound|animation|image|youtube|beats?|second|draft|reference|compar|tone|edit|visual|footage|mention|quote|rhythm/i.test(
			prompt,
		) &&
		!request.brief
	)
		return {
			text: "What video would you like to make? Share an idea, audience, script or production question.",
		};
	const response =
		request.mode === "work" ? compose(request) : analyze(request);
	return { ...response, text: [response.text, ...request.gaps].join("\n\n") };
}
export const demoService: ChatService = {
	replay,
	async reply(request, signal) {
		await new Promise<void>((resolve, reject) => {
			const timer = setTimeout(resolve, 650);
			signal.addEventListener(
				"abort",
				() => {
					clearTimeout(timer);
					reject(signal.reason);
				},
				{ once: true },
			);
		});
		const result = answer(request);
		return { ...result, text: `Demo response · ChatVCR\n\n${result.text}` };
	},
};
export const unconfiguredService: ChatService = {
	async reply() {
		return {
			text: "No creator assistant is connected. Configure an authorized provider to generate a reply.",
		};
	},
};
