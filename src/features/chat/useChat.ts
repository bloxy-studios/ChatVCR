import { useEffect, useRef, useState } from "react";
import type {
	Workspace,
	Message,
	Mode,
	Reference,
	Output,
	Brief,
	Chat,
} from "../../data/model";
import type { Repository, Send } from "../../data/repository";
import type { useWorkspace } from "../../app/useWorkspace";
import {
	demoService,
	unconfiguredService,
	resolveSelection,
	type Request,
} from "./assistant";
import { previousStoryboard } from "./production";

export const temporaryId = "temporary";
export type Store = ReturnType<typeof useWorkspace> & {
	data: Workspace;
	client: Repository;
};
interface Draft {
	text: string;
	mode: Mode;
	project?: string;
	references: Reference[];
}
type Pending = Record<string, AbortController>;
const blank: Draft = { text: "", mode: "work", references: [] };

function lastUserReferences(messages: Message[]): Reference[] {
	for (let i = messages.length - 1; i >= 0; i--) {
		if (messages[i].role === "user") return messages[i].references ?? [];
	}
	return [];
}

function useMessages(
	{ active, temporary, client, data, local }: Store,
	chat?: Chat,
) {
	const [loaded, setLoaded] = useState<{
		id: string;
		revision: string;
		messages: Message[];
	}>();
	const [error, setError] = useState("");
	const [attempt, retry] = useState(0);
	const revision = [active, chat?.updated, attempt].join(":");
	useEffect(() => {
		if (!active || temporary || loaded?.revision === revision) return;
		let alive = true;
		setError("");
		client
			.thread(data.id, active)
			.then((messages) => {
				if (alive) setLoaded({ id: active, revision, messages });
			})
			.catch(() => {
				if (alive) setError(active);
			});
		return () => {
			alive = false;
		};
	}, [active, temporary, data.id, client, revision, loaded?.revision]);
	return {
		messages: temporary
			? local
			: loaded?.id === active
				? loaded.messages
				: undefined,
		failed: !!active && error === active,
		retry: () => retry((n) => n + 1),
	};
}

export function useChat(store: Store) {
	const {
		data,
		temporary,
		active,
		mutate,
		go,
		expand,
		notify,
		local,
		setLocal,
	} = store;
	const [drafts, setDrafts] = useState<Record<string, Draft>>({});
	const [pending, setPending] = useState<Pending>({});
	const [privateOutputs, setPrivateOutputs] = useState<Output[]>([]);
	const [privateBrief, setPrivateBrief] = useState<Brief>();
	const sending = useRef(false);
	const current = useRef({ active, temporary });
	current.current = { active, temporary };
	const controllers = useRef<Pending>({});
	const id = temporary ? temporaryId : active;
	const saved = temporary ? undefined : data.chats.find((c) => c.id === id);
	const history = useMessages(store, saved);
	// Earlier demo profiles only stored the selection on individual turns.
	const references = saved?.references?.length
		? saved.references
		: lastUserReferences(history.messages ?? []);
	const chat: Chat | undefined = temporary
		? {
				id,
				title: "Temporary chat",
				placement: "",
				position: 0,
				updated: 0,
				connection: "",
				tags: [],
				outputs: privateOutputs,
				sources: [],
				references,
				brief: privateBrief,
			}
		: saved && { ...saved, references };
	const draft = drafts[id] ?? {
		...blank,
		mode: chat?.mode ?? "work",
		references: chat?.references ?? [],
		project: chat?.project,
	};
	const service = data.id === "demo" ? demoService : unconfiguredService;
	const thread = temporary ? local.length > 0 : !!saved;
	function update(change: Partial<Draft>) {
		setDrafts((prev) => ({
			...prev,
			[id]: { ...(prev[id] ?? draft), ...change },
		}));
	}
	function attach(reference: Reference, mode = draft.mode, text = draft.text) {
		const video = data.assets.find(
			(a) => a.id === reference.id && a.kind === "Transcript",
		);
		const refs = draft.references.filter(
			(r) => r.id !== reference.id && r.id !== video?.channelId,
		);
		if (refs.length >= 32) {
			notify({ text: "Remove a reference before adding another." });
			return;
		}
		update({ references: [...refs, reference], mode, text });
	}
	function newChat() {
		setDrafts((prev) => ({ ...prev, "": blank }));
		go("");
	}
	useEffect(() => {
		if (temporary) return;
		controllers.current[temporaryId]?.abort();
		setDrafts((prev) => ({ ...prev, [temporaryId]: blank }));
		setPrivateOutputs([]);
		setPrivateBrief(undefined);
	}, [temporary]);
	function mark(target: string, controller?: AbortController) {
		const next = { ...controllers.current };
		if (controller) next[target] = controller;
		else delete next[target];
		controllers.current = next;
		setPending(next);
	}
	async function save(action: Send) {
		if (action.id !== temporaryId) return mutate(action);
		if (!current.current.temporary) return false;
		const {
			messageId,
			role,
			mode,
			text,
			references,
			outputs,
			citations,
			brief,
		} = action;
		setLocal((prev) => [
			...prev,
			{
				id: messageId,
				role,
				mode,
				text,
				references,
				outputIds: outputs?.map((o) => o.id),
				citations: [...(citations ?? [])],
			},
		]);
		if (outputs) setPrivateOutputs((prev) => [...outputs, ...prev]);
		if (brief) setPrivateBrief(brief);
		return true;
	}
	async function respond(request: Request) {
		const { threadId: target, references, mode, channelId, project } = request;
		if (controllers.current[target]) return;
		const controller = new AbortController();
		mark(target, controller);
		try {
			const reply = await service.reply(request, controller.signal);
			if (controller.signal.aborted) return;
			const action: Send = {
				kind: "send",
				role: "assistant",
				id: target,
				messageId: crypto.randomUUID(),
				mode,
				references,
				channelId,
				project,
				...reply,
			};
			if (!(await save(action))) {
				notify({
					text: "Reply could not be saved.",
					action: "Retry",
					run: () => void save(action),
				});
			}
		} catch {
			if (!controller.signal.aborted)
				notify({
					text: "Reply failed.",
					action: "Retry",
					run: () => void respond(request),
				});
		} finally {
			if (controllers.current[target] === controller) mark(target);
		}
	}
	async function send() {
		const text = draft.text.trim();
		if (!text || sending.current || controllers.current[id]) return;
		sending.current = true;
		const target = id || crypto.randomUUID();
		const selection = resolveSelection(data, draft.references);
		const { mode, project } = draft;
		const { references, channelId } = selection;
		try {
			const ok = await save({
				kind: "send",
				role: "user",
				id: target,
				messageId: crypto.randomUUID(),
				text,
				mode,
				project,
				references,
				channelId,
			});
			if (!ok) return;
			setDrafts((prev) => {
				const next = prev[id] ?? draft;
				const unchanged = next.references === draft.references;
				const updated = {
					...next,
					text: next.text === draft.text ? "" : next.text,
					references: unchanged ? references : next.references,
				};
				if (!id)
					return {
						...prev,
						"": next === draft ? blank : next,
						[target]: { ...draft, text: "", references },
					};
				return { ...prev, [target]: updated };
			});
			if (!id) {
				expand("recents", true);
				if (!current.current.active && !current.current.temporary) go(target);
			}
			if (target !== temporaryId || current.current.temporary)
				void respond({
					threadId: target,
					mode,
					text,
					project,
					brief: chat?.brief,
					previousStoryboard:
						mode === "work" &&
						selection.sources.some((s) => s.kind === "Storyboard")
							? previousStoryboard(history.messages ?? [], data.assets)
							: undefined,
					...selection,
				});
		} finally {
			sending.current = false;
		}
	}
	const composer = {
		draft: draft.text,
		edit: (text: string) => update({ text }),
		work: draft.mode === "work",
		toggle: () => update({ mode: draft.mode === "work" ? "chat" : "work" }),
		send,
		pending: !!pending[id],
		cancel: () => controllers.current[id]?.abort(),
		project: data.projects.find((p) => p.id === draft.project)?.name,
		choose: (project?: string) => update({ project }),
		references: draft.references,
		remove: (key: string) =>
			update({ references: draft.references.filter((r) => r.id !== key) }),
	};
	return { composer, ...history, chat, thread, id, attach, newChat };
}
