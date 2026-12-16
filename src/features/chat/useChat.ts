import { useEffect, useRef, useState } from "react";
import type { Workspace, Message } from "../../data/model";
import type { Change, Repository } from "../../data/repository";
import type { useWorkspace } from "../../app/useWorkspace";

export const temporaryId = "temporary";
interface ChatService {
	reply: (input: string, signal: AbortSignal) => Promise<string>;
}
const demo: ChatService = {
	reply: async (input, signal) => {
		await new Promise<void>((resolve, reject) => {
			const timeout = setTimeout(resolve, 750);
			signal.addEventListener(
				"abort",
				() => {
					clearTimeout(timeout);
					reject(signal.reason);
				},
				{ once: true },
			);
		});
		return `Demo response · ChatVCR\n\nYou wrote “${Array.from(input).slice(0, 180).join("")}${input.length > 180 ? "…" : ""}”. This example reply was generated locally.`;
	},
};
type Store = ReturnType<typeof useWorkspace> & {
	data: Workspace;
	client: Repository;
};
type Pending = Record<string, AbortController>;
export function useChat(store: Store) {
	const { data, temporary, active, mutate, go, expand, client, notify } = store;
	const [drafts, setDrafts] = useState<Record<string, string>>({});
	const [pending, setPending] = useState<Pending>({});
	const { local, setLocal } = store;
	const [loaded, setLoaded] = useState<{
		id: string;
		revision: string;
		messages: Message[];
	}>();
	const [error, setError] = useState("");
	const [attempt, retry] = useState(0);
	const sending = useRef(false);
	const current = useRef({ active, temporary });
	current.current = { active, temporary };
	const controllers = useRef<Pending>({});
	const id = temporary ? temporaryId : active;
	const chat = data.chats.find((c) => c.id === active);
	const draft = drafts[id] ?? "";
	const [project, choose] = useState<string>();
	useEffect(() => {
		if (temporary) return;
		controllers.current[temporaryId]?.abort();
		setDrafts((d) => ({ ...d, [temporaryId]: "" }));
	}, [temporary]);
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
	function mark(target: string, controller?: AbortController) {
		const next = { ...controllers.current };
		if (controller) next[target] = controller;
		else delete next[target];
		controllers.current = next;
		setPending(next);
	}
	async function save(action: Extract<Change, { kind: "send" }>) {
		if (action.id !== temporaryId) return mutate(action);
		if (!current.current.temporary) return false;
		setLocal((prev) => [
			...prev,
			{ id: action.messageId, role: action.role, text: action.text },
		]);
		return true;
	}
	async function respond(target: string, input: string) {
		const controller = new AbortController();
		mark(target, controller);
		const replyId = crypto.randomUUID();
		try {
			const text = await demo.reply(input, controller.signal);
			if (controller.signal.aborted) return;
			const action = {
				kind: "send",
				role: "assistant",
				id: target,
				messageId: replyId,
				text,
			} as const;
			if (!(await save(action))) {
				notify({
					text: "Demo reply could not be saved.",
					action: "Retry",
					run: () => void save(action),
				});
			}
		} catch {
			if (!controller.signal.aborted)
				notify({
					text: "Demo reply failed.",
					action: "Retry",
					run: () => void respond(target, input),
				});
		} finally {
			if (controllers.current[target] === controller) mark(target);
		}
	}
	async function send() {
		const text = draft.trim();
		if (!text || sending.current || controllers.current[id]) return;
		sending.current = true;
		const target = id || crypto.randomUUID();
		try {
			const ok = await save({
				kind: "send",
				role: "user",
				id: target,
				messageId: crypto.randomUUID(),
				text,
				project: !id ? project : undefined,
			});
			if (!ok) return;
			setDrafts((d) => (d[id] === draft ? { ...d, [id]: "" } : d));
			if (!id) {
				choose(undefined);
				expand("recents", true);
				if (!current.current.active && !current.current.temporary) go(target);
			}
			if (target !== temporaryId || current.current.temporary)
				void respond(target, text);
		} finally {
			sending.current = false;
		}
	}
	const messages = temporary
		? local
		: loaded?.id === id
			? loaded.messages
			: undefined;
	const composer = {
		draft,
		edit: (value: string) => setDrafts((prev) => ({ ...prev, [id]: value })),
		send,
		pending: !!pending[id],
		cancel: () => controllers.current[id]?.abort(),
		demo: data.id === "demo",
		project: data.projects.find((p) => p.id === project)?.name,
		choose,
	};
	return {
		composer,
		messages,
		chat,
		thread: temporary ? local.length > 0 : !!chat,
		id,
		failed: !!active && error === active,
		retry: () => retry((n) => n + 1),
	};
}
