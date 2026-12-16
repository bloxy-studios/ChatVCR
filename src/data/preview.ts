import demo from "../../fixtures/demo.json";
import type { Message, Workspace, Chat } from "./model";
import { sectionError } from "./model";
import type { Change, Repository } from "./repository";

type Preview = { data: Workspace; threads: Record<string, Message[]> };
const key = "chatvcr-preview-v1";
function read(): Preview {
	const saved = localStorage.getItem(key);
	if (saved) return JSON.parse(saved);
	const chats = demo.chats.map(({ messages, ...chat }) => chat);
	const threads = Object.fromEntries(demo.chats.map((c) => [c.id, c.messages]));
	return { data: { ...demo, chats }, threads };
}
export function reducePreview(state: Preview, action: Change): Preview {
	const { data, threads } = state;
	const { chats, preferences } = data;
	const update = (next: Partial<Workspace>) => ({
		data: { ...data, ...next },
		threads,
	});
	if (action.kind === "preferences")
		return update({ preferences: action.value });
	const { id } = action;
	if (action.kind === "section") {
		if (sectionError(action.name, data.sections))
			throw Error("Invalid section");
		return update({
			sections: [...data.sections, { id, name: action.name.trim() }],
		});
	}
	const current = chats.find((c) => c.id === id);
	if (action.kind === "send") {
		if (threads[id]?.some((m) => m.id === action.messageId)) return state;
		const text = action.text.trim();
		if (!text || (!current && action.role !== "user"))
			throw Error("Invalid message");
		const updated = chats.reduce((n, c) => Math.max(n, c.updated), 0) + 1;
		const created: Chat = {
			id,
			title: Array.from(text.split("\n")[0]).slice(0, 64).join(""),
			placement: "recents",
			position: chats.length,
			updated,
			connection: "ChatVCR",
			tags: [],
			project: action.project,
			outputs: [],
			sources: [],
		};
		const next = update(
			current
				? { chats: chats.map((c) => (c.id === id ? { ...c, updated } : c)) }
				: {
						chats: [...chats, created],
						preferences: reveal(preferences, created, "recents"),
					},
		);
		return {
			...next,
			threads: {
				...threads,
				[id]: [
					...(threads[id] ?? []),
					{ id: action.messageId, role: action.role, text },
				],
			},
		};
	}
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
		preferences: reveal(preferences, current, action.to),
	});
}
function reveal(prefs: Workspace["preferences"], chat: Chat, to: string) {
	const show = [
		...chat.tags,
		chat.connection,
		chat.project && "Project chats",
		to === "pinned" && "Pinned",
	];
	return to === "archived"
		? prefs
		: { ...prefs, hidden: prefs.hidden.filter((v) => !show.includes(v)) };
}
export const preview: Repository = {
	load: async () => read().data,
	thread: async (_, id) => read().threads[id] ?? [],
	change: async (_, action) => {
		const next = reducePreview(read(), action);
		localStorage.setItem(key, JSON.stringify(next));
		return next.data;
	},
};
