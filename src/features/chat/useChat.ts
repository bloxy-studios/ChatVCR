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
} from "./assistant";
import { previousStoryboard } from "./production";
import { generate, requestContext, type ProviderRequest } from "./generation";
import { fixtureReferences } from "./demoReplies";
import { useAttempts } from "./useAttempts";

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

// Use the displayed prompt order even for older databases whose index was
// updated by a retry. Seeded conversations may have only an indexed brief.
function lastBrief(messages: Message[]): Brief | undefined {
	for (let i = messages.length - 1; i >= 0; i--) {
		if (messages[i].brief) return messages[i].brief;
	}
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
	const sending = useRef(false);
	const current = useRef({ active, temporary });
	current.current = { active, temporary };
	const controllers = useRef<Pending>({});
	const id = temporary ? temporaryId : active;
	const saved = temporary ? undefined : data.chats.find((c) => c.id === id);
	const history = useMessages(store, saved);
	const attempts = useAttempts(store, id, history.messages, history.retry);
	const messages = attempts.messages ?? [];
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
				brief: lastBrief(messages),
			}
		: saved && {
				...saved,
				references,
				brief: lastBrief(messages) ?? saved.brief,
			};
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
		const regular = { ...controllers.current };
		delete regular[temporaryId];
		controllers.current = regular;
		setPending(regular);
		setDrafts((prev) => ({ ...prev, [temporaryId]: blank }));
		setPrivateOutputs([]);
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
				editOf: action.editOf,
				reply: action.reply,
				channelId: action.channelId,
				project: action.project,
				brief,
				role,
				mode,
				text,
				references,
				outputIds: outputs?.map((o) => o.id),
				citations: [...(citations ?? [])],
			},
		]);
		if (outputs) setPrivateOutputs((prev) => [...outputs, ...prev]);
		return true;
	}
	function canStart(target: string) {
		if (sending.current || controllers.current[target]) return false;
		if (Object.keys(controllers.current).length < 4) return true;
		notify({ text: "Wait for a reply to finish or stop another run." });
		return false;
	}
	async function respond(
		request: ProviderRequest,
		promptId: string,
		revision: number,
	) {
		const target = request.threadId;
		if (controllers.current[target]) return;
		const controller = new AbortController();
		const ownsRun = () =>
			controllers.current[target] === controller &&
			(target !== temporaryId || current.current.temporary);
		mark(target, controller);
		let latestId: string | undefined;
		try {
			const result = await generate({
				data,
				request,
				promptId,
				revision,
				service,
				signal: controller.signal,
				update: (message) => {
					if (!ownsRun()) return;
					if (!latestId) attempts.select(promptId, message.id);
					latestId = message.id;
					attempts.show(message, target);
				},
			});
			if (!ownsRun()) return;
			const { id: messageId, outputs, ...rest } = result;
			const action: Send = {
				...rest,
				outputs,
				id: target,
				messageId,
				kind: "send",
			};
			async function commit() {
				if (await save(action)) {
					await attempts.flush(action);
					if (ownsRun())
						attempts.show(
							{ ...rest, id: messageId, outputIds: outputs?.map((o) => o.id) },
							target,
						);
				} else if (target !== temporaryId) {
					notify({
						text: "Reply could not be saved.",
						action: "Retry save",
						run: () => void commit(),
					});
					attempts.show({ ...rest, id: messageId }, target);
				}
			}
			await commit();
		} catch {
			if (ownsRun()) {
				attempts.clear(target, latestId);
				notify({
					text: "Reply failed.",
					action: "Retry",
					run: () => void respond(request, promptId, revision),
				});
			}
		} finally {
			if (controllers.current[target] === controller) mark(target);
		}
	}
	function prepare(
		message: Pick<Message, "mode" | "text" | "project">,
		prior: Message[],
		selection: ReturnType<typeof resolveSelection>,
		threadId: string,
		brief?: Brief,
	): ProviderRequest {
		const mode = message.mode ?? "work";
		return requestContext(
			{
				threadId,
				mode,
				text: message.text ?? "",
				project: message.project,
				brief,
				previousStoryboard:
					mode === "work" &&
					selection.sources.some((s) => s.kind === "Storyboard")
						? previousStoryboard(prior, data.assets)
						: undefined,
				...selection,
			},
			prior,
		);
	}
	function retryAnswer(message: Message) {
		if (!canStart(id) || !message.reply) return;
		const index = messages.findIndex(
			(m) => m.role === "user" && m.id === message.reply?.promptId,
		);
		if (index < 0) return;
		const prompt = messages[index];
		const selection = resolveSelection(data, prompt.references ?? []);
		const prior = messages.slice(0, index);
		const brief = lastBrief(prior);
		const request = prepare(prompt, prior, selection, id, brief);
		void respond(request, prompt.id, attempts.versions(message).length + 1);
	}
	async function submit(source: Draft, original?: Message): Promise<boolean> {
		const text = source.text.trim();
		if (!text || !canStart(id)) return false;
		sending.current = true;
		const target = id || crypto.randomUUID();
		const chosen = fixtureReferences(data, text, source.references);
		const selection = resolveSelection(data, chosen);
		const { references, channelId } = selection;
		const prompt: Send = {
			kind: "send",
			role: "user",
			id: target,
			messageId: crypto.randomUUID(),
			text,
			mode: source.mode,
			project: source.project,
			references,
			channelId,
			editOf: original?.id,
		};
		try {
			if (!(await save(prompt))) return false;
			if (!original) clearSentDraft(target, references);
			if (!id) {
				expand("recents", true);
				if (!current.current.active && !current.current.temporary) go(target);
			}
			const prior = original
				? messages.slice(0, messages.indexOf(original))
				: messages;
			const brief = original ? lastBrief(prior) : chat?.brief;
			if (target !== temporaryId || current.current.temporary)
				void respond(
					prepare(prompt, prior, selection, target, brief),
					prompt.messageId,
					1,
				);
			return true;
		} finally {
			sending.current = false;
		}
	}
	function editQuestion(message: Message, text: string) {
		if (message.role !== "user" || !messages.includes(message))
			return Promise.resolve(false);
		return submit(
			{
				text,
				mode: message.mode ?? draft.mode,
				project: message.project ?? chat?.project,
				references: message.references ?? [],
			},
			message,
		);
	}
	function clearSentDraft(target: string, references: Reference[]) {
		setDrafts((prev) => {
			const next = prev[id] ?? draft;
			const updated = {
				...next,
				text: next.text === draft.text ? "" : next.text,
				references:
					next.references === draft.references ? references : next.references,
			};
			if (!id)
				return {
					...prev,
					"": next === draft ? blank : next,
					[target]: { ...draft, text: "", references },
				};
			return { ...prev, [target]: updated };
		});
	}
	const composer = {
		draft: draft.text,
		edit: (text: string) => update({ text }),
		work: draft.mode === "work",
		toggle: () => update({ mode: draft.mode === "work" ? "chat" : "work" }),
		send: () => submit(draft),
		pending: !!pending[id],
		cancel: () => controllers.current[id]?.abort(),
		project: data.projects.find((p) => p.id === draft.project)?.name,
		choose: (project?: string) => update({ project }),
		references: draft.references,
		remove: (key: string) =>
			update({ references: draft.references.filter((r) => r.id !== key) }),
	};
	const replies = {
		retryAnswer,
		editQuestion,
		change: attempts.change,
		select: attempts.select,
		versions: attempts.versions,
	};
	return {
		composer,
		...history,
		messages: attempts.messages,
		replies,
		chat,
		thread,
		id,
		attach,
		newChat,
	};
}
