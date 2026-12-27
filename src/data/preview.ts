import fixture from "../../fixtures/demo.json";
import type { Asset, Channel, Chat, Message, Workspace, Source } from "./model";
import { available, chatFilters, sectionError } from "./model";
import { validShots } from "./storyboard";
import { hydrateMessage } from "./reply/resources";
import type {
	Change,
	ChannelChange,
	Repository,
	SaveAsset,
	Send,
} from "./repository";

export type Preview = { data: Workspace; threads: Record<string, Message[]> };
type Legacy = Omit<Workspace, "channels" | "assets" | "kept"> &
	Partial<Pick<Workspace, "channels" | "assets" | "kept">>;
const key = "chatvcr-preview-v1";
// JSON imports widen literal types. Keep the fixture boundary in the dev adapter.
const seed = fixture as Omit<Workspace, "chats"> & {
	chats: (Chat & { messages: Message[] })[];
};
const { chats, ...fields } = seed;
export const demo: Workspace = {
	...fields,
	chats: chats.map(({ messages, ...chat }) => chat),
};
const demoThreads: Preview["threads"] = Object.fromEntries(
	chats.map((c) => [c.id, c.messages]),
);
export function upgrade({
	data,
	threads,
}: {
	data: Legacy;
	threads: Preview["threads"];
}): Preview {
	if (data.channels && data.assets)
		return {
			data: {
				...data,
				kept: data.kept ?? [],
				channels: data.channels,
				assets: data.assets,
			},
			threads,
		};
	const sample = data.id === "demo";
	const position = data.chats.reduce((n, c) => Math.max(n, c.position), -1) + 1;
	const additions = sample
		? demo.chats.filter((c) => !data.chats.some((old) => old.id === c.id))
		: [];
	const projects = sample
		? demo.projects.filter(
				(p) =>
					!data.projects.some(
						(old) =>
							old.id === p.id ||
							(p.name === "Locked chats" && old.name === p.name),
					),
			)
		: [];
	const prefs = data.preferences;
	return {
		data: {
			...data,
			kept: [],
			channels: sample ? demo.channels : [],
			assets: sample ? demo.assets : [],
			chats: [
				...data.chats,
				...additions.map((c, i) => ({ ...c, position: position + i })),
			],
			projects: [...data.projects, ...projects],
			preferences: {
				...prefs,
				group: prefs.group === "By connection" ? "By channel" : prefs.group,
				hidden: prefs.hidden.filter((v) =>
					["Pinned", "Projects", "Project chats", "Other files"].includes(v),
				),
			},
		},
		threads: sample ? { ...demoThreads, ...threads } : threads,
	};
}
function read(): Preview {
	const saved = localStorage.getItem(key);
	if (!saved) return { data: demo, threads: demoThreads };
	const state = JSON.parse(saved);
	const migrated = upgrade(state);
	if (!state.data.channels) localStorage.setItem(key, JSON.stringify(migrated));
	return migrated;
}
function changeChannel(channel: Channel, action: ChannelChange): Channel {
	if (action.kind === "unlink")
		return { ...channel, linked: false, status: "unavailable", job: undefined };
	if (action.kind === "advance") {
		const { job } = channel;
		if (
			!channel.linked ||
			!job ||
			job.token !== action.token ||
			job.cursor !== action.cursor
		)
			throw Error("Stale job");
		const plan =
			job.retry && channel.retryPlan?.length ? channel.retryPlan : channel.plan;
		const step = plan[job.cursor];
		if (!step) throw Error("Bad cursor");
		const cursor = job.cursor + 1;
		const more = cursor < plan.length;
		return {
			...channel,
			status: step.status,
			readyTranscriptCount: step.readyTranscriptCount,
			error: step.error,
			job: more ? { ...job, cursor } : undefined,
			failedIds: more ? channel.failedIds : step.failedIds,
			syncedAt: more ? channel.syncedAt : Math.floor(Date.now() / 1000),
		};
	}
	if (
		channel.linked === (action.kind === "link") ||
		channel.job ||
		!channel.plan.length
	)
		throw Error("Invalid sync");
	return {
		...channel,
		linked: true,
		status: "queued",
		error: "",
		job: {
			token: action.token,
			cursor: 0,
			retry: !!action.retry,
			failedIds: channel.failedIds ?? [],
		},
	};
}
function saveAsset({ data, threads }: Preview, action: SaveAsset): Asset {
	const { parentId, id, chatId, outputId, assetKind: kind, content } = action;
	const title = action.title.trim();
	if (
		!title ||
		!content.trim() ||
		kind === "Transcript" ||
		(action.shots && (kind !== "Storyboard" || !validShots(action.shots))) ||
		data.assets.some((a) => a.id === id)
	)
		throw Error("Invalid asset");
	if (parentId) {
		const parent = data.assets.find(
			(a) => a.id === parentId && a.kind === kind,
		);
		if (!parent) throw Error("Unknown parent");
		const rootId = parent.rootId ?? parent.id;
		const version =
			data.assets.reduce(
				(v, a) => ((a.rootId ?? a.id) === rootId ? Math.max(v, a.version) : v),
				0,
			) + 1;
		return {
			...parent,
			id,
			title,
			rootId,
			parentId,
			version,
			content,
			shots: action.shots ?? parent.shots,
		};
	}
	const chat = data.chats.find((c) => c.id === chatId);
	const output = chat?.outputs.find(
		(o) => o.id === outputId && o.kind === kind,
	);
	if ((chatId && !chat) || (outputId && !output)) throw Error("Missing origin");
	const source = data.assets.find((a) => a.id === output?.assetId);
	const owner =
		chat &&
		threads[chat.id]?.find(
			(m) => m.id === action.messageId && m.role === "assistant",
		);
	if (action.messageId && (!owner || outputId)) throw Error("Unknown answer");
	return {
		id,
		title,
		content,
		kind,
		version: 1,
		source: chat?.title ?? "Local draft",
		chatId,
		outputId,
		shots: action.shots ?? output?.shots ?? source?.shots,
		brief: output?.brief ?? source?.brief,
		messageId: owner?.id,
		references: owner?.references ?? output?.references ?? source?.references,
	};
}
function addSource(groups: Source[], name: string, id: string): Source[] {
	const group = groups.find((g) => g.name === name);
	if (!group)
		return [...groups, { id: name.toLowerCase(), name, entries: [id] }];
	if (group.entries.includes(id)) return groups;
	return groups.map((g) =>
		g === group ? { ...g, entries: [...g.entries, id] } : g,
	);
}
function hasLaterBrief(thread: Message[], promptId: string): boolean {
	const index = thread.findIndex((m) => m.id === promptId);
	const later = new Set(
		thread
			.slice(index + 1)
			.filter((m) => m.role === "user")
			.map((m) => m.id),
	);
	return thread.some((m) => m.brief && m.reply && later.has(m.reply.promptId));
}

function append(state: Preview, action: Send): Preview {
	const { data, threads } = state;
	const {
		id,
		role,
		project,
		mode = "chat",
		references = [],
		channelId,
		brief,
		outputs = [],
		messageId,
	} = action;
	const text = action.reply ? action.text : action.text.trim();
	const current = data.chats.find((c) => c.id === id);
	if (!text.trim() || id === "temporary" || (!current && role !== "user"))
		throw Error("Invalid message");
	const message: Message = {
		reply: action.reply,
		editOf: action.editOf,
		project,
		id: messageId,
		role,
		text,
		mode,
		references,
		channelId,
		brief,
		citations: [...(action.citations ?? [])],
		outputIds: outputs.map((o) => o.id),
	};
	const existing = threads[id]?.find((m) => m.id === messageId);
	if (existing) {
		if (
			JSON.stringify({ ...existing, replyState: undefined }) !==
			JSON.stringify(message)
		)
			throw Error("Conflicting message");
		return state;
	}
	const thread = threads[id] ?? [];
	const promptExists = (key: string) =>
		thread.some((m) => m.role === "user" && m.id === key);
	if (action.editOf && (role !== "user" || !promptExists(action.editOf)))
		throw Error("Unknown prompt");
	const record = action.reply;
	if (record) {
		const previous = thread.filter(
			(m) => m.reply?.promptId === record.promptId,
		);
		if (
			role !== "assistant" ||
			record.response.id !== messageId ||
			!promptExists(record.promptId) ||
			record.revision !== previous.length + 1 ||
			record.status === "streaming" ||
			Object.values(threads).some((list) =>
				list.some((m) => m.reply?.runId === record.runId),
			)
		)
			throw Error("Invalid response revision");
	}
	let sources = current?.sources ?? [];
	if (channelId) {
		if (!data.channels.some((c) => c.id === channelId && c.linked))
			throw Error("Unlinked channel");
		sources = addSource(sources, "Channels", channelId);
	}
	for (const r of references) {
		const asset = data.assets.find(
			(a) => a.id === r.id && a.version === r.version,
		);
		if (!asset || !available(data, asset)) throw Error("Missing revision");
		sources = addSource(
			sources,
			asset.kind === "Transcript" ? "Transcripts" : "Library",
			asset.id,
		);
	}
	for (const citation of action.citations ?? []) {
		if (
			!references.some(
				(r) => r.id === citation.id && r.version === citation.version,
			) ||
			!data.assets
				.find((a) => a.id === citation.id)
				?.segments?.some((s) => s.startSeconds === citation.startSeconds)
		)
			throw Error("Invalid citation");
	}
	const updated = data.chats.reduce((n, c) => Math.max(n, c.updated), 0) + 1;
	const chat: Chat = {
		...(current ?? {
			id,
			title: Array.from(text.split("\n")[0]).slice(0, 64).join(""),
			placement: "recents",
			position: data.chats.length,
			connection: "ChatVCR",
			tags: [],
			project,
		}),
		mode: role === "user" ? mode : current?.mode,
		channelId: current?.channelId ?? channelId,
		references: role === "user" ? references : current?.references,
		updated,
		brief:
			brief && !(record && hasLaterBrief(thread, record.promptId))
				? brief
				: current?.brief,
		sources,
		outputs: [
			...outputs.map((o) => ({ ...o, brief, references })),
			...(current?.outputs ?? []),
		],
	};
	return {
		data: {
			...data,
			chats: current
				? data.chats.map((c) => (c === current ? chat : c))
				: [...data.chats, chat],
			preferences: current ? data.preferences : reveal(data, chat, "recents"),
		},
		threads: { ...threads, [id]: [...(threads[id] ?? []), message] },
	};
}
export function reducePreview(state: Preview, action: Change): Preview {
	const { data, threads } = state;
	const { chats } = data;
	const update = (next: Partial<Workspace>) => ({
		data: { ...data, ...next },
		threads,
	});
	if (action.kind === "preferences")
		return update({ preferences: action.value });
	const { id } = action;
	switch (action.kind) {
		case "section":
			if (sectionError(action.name, data.sections))
				throw Error("Invalid section");
			return update({
				sections: [...data.sections, { id, name: action.name.trim() }],
			});
		case "send":
			return append(state, action);
		case "saveAsset":
			return update({ assets: [saveAsset(state, action), ...data.assets] });
		case "setReplyState": {
			const thread = threads[id] ?? [];
			const owner = thread.find((m) => m.id === action.messageId);
			if (!owner?.reply || owner.reply.revision !== action.revision)
				throw Error("Unknown revision");
			const response = owner.reply.response;
			for (const [choice, option] of Object.entries(action.state.choices)) {
				if (
					!response.blocks.some(
						(b) =>
							b.type === "choice" &&
							b.id === choice &&
							b.options.some((o) => o.id === option),
					)
				)
					throw Error("Invalid choice");
			}
			return {
				data,
				threads: {
					...threads,
					[id]: thread.map((m) =>
						m === owner ? { ...m, replyState: action.state } : m,
					),
				},
			};
		}
		case "keep":
			if (!data.assets.some((a) => a.id === id && a.segments?.length))
				throw Error("Unknown transcript");
			return update({ kept: Array.from(new Set([...data.kept, id])) });
		case "link":
		case "sync":
		case "advance":
		case "unlink": {
			if (!data.channels.some((c) => c.id === id))
				throw Error("Unknown channel");
			return update({
				channels: data.channels.map((c) =>
					c.id === id ? changeChannel(c, action) : c,
				),
			});
		}
	}
	const current = chats.find((c) => c.id === id);
	if (!current) throw Error("Missing chat");
	if (action.kind === "swap") {
		const other = chats.find(
			(c) => c.id === action.other && c.placement === current.placement,
		);
		if (!other) throw Error("Missing row");
		return update({
			chats: chats.map((c) =>
				c === other
					? { ...c, position: current.position }
					: c === current
						? { ...c, position: other.position }
						: c,
			),
		});
	}
	if (
		!["recents", "pinned", "archived"].includes(action.to) &&
		!data.sections.some((s) => s.id === action.to)
	)
		throw Error("Missing section");
	return update({
		chats: chats.map((c) => (c.id === id ? { ...c, placement: action.to } : c)),
		preferences: reveal(data, current, action.to),
	});
}
function reveal(data: Workspace, chat: Chat, to: string) {
	const prefs = data.preferences;
	const show = [...chatFilters(data, chat), to === "pinned" && "Pinned"];
	return to === "archived"
		? prefs
		: { ...prefs, hidden: prefs.hidden.filter((v) => !show.includes(v)) };
}
function owned(workspace: string) {
	const state = read();
	if (state.data.id !== workspace) throw Error("Unknown workspace");
	return state;
}
export const preview: Repository = {
	load: async () => read().data,
	thread: async (workspace, id) =>
		(owned(workspace).threads[id] ?? []).map(hydrateMessage),
	change: async (workspace, action) => {
		const next = reducePreview(owned(workspace), action);
		localStorage.setItem(key, JSON.stringify(next));
		return next.data;
	},
};
