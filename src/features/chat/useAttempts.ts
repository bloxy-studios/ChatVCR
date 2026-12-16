import { useCallback, useEffect, useRef, useState } from "react";
import type { Message } from "../../data/model";
import type { ReplyState } from "../../data/reply/resources";
import type { Send } from "../../data/repository";
import type { Store } from "./useChat";
import { versionedHistory } from "./generation";

// Keep optimistic changes outside the immutable transcript. Writes are ordered
// by the workspace repository. A failed old write cannot undo a newer choice.
export function useAttempts(
	store: Store,
	id: string,
	history: Message[] | undefined,
	refresh: () => void,
) {
	const { temporary, mutate, setLocal } = store;
	const [live, setLive] = useState<Record<string, Message>>({});
	const [selection, setSelection] = useState<Record<string, string>>({});
	const [pendingState, setPendingState] = useState<Record<string, ReplyState>>(
		{},
	);
	const latest = useRef<Record<string, ReplyState>>({});
	const active = live[id];

	function show(message: Message, target: string) {
		setLive((prev) => ({ ...prev, [target]: message }));
	}
	const clear = useCallback((target: string, messageId?: string) => {
		setLive((prev) => {
			if (!prev[target] || (messageId && prev[target].id !== messageId))
				return prev;
			const next = { ...prev };
			delete next[target];
			return next;
		});
	}, []);
	function select(promptId: string, messageId: string) {
		setSelection((prev) => ({ ...prev, [promptId]: messageId }));
	}
	useEffect(() => {
		if (active && history?.some((m) => m.id === active.id))
			clear(id, active.id);
	}, [active, history, id, clear]);

	useEffect(() => {
		if (temporary) return;
		clear("temporary");
	}, [temporary, clear]);

	const persisted = history ?? [];
	const turns =
		active && !persisted.some((m) => m.id === active.id)
			? [...persisted, active]
			: persisted;
	const all = turns.map((m) =>
		pendingState[m.id] ? { ...m, replyState: pendingState[m.id] } : m,
	);
	const messages = history && versionedHistory(all, selection);

	async function persist(
		messageId: string,
		revision: number,
		state: ReplyState,
		target = id,
	) {
		if (temporary) {
			setLocal((prev) =>
				prev.map((m) => (m.id === messageId ? { ...m, replyState: state } : m)),
			);
			return;
		}
		const ok = await mutate({
			kind: "setReplyState",
			id: target,
			messageId,
			revision,
			state,
		});
		if (!ok && latest.current[messageId] === state) {
			delete latest.current[messageId];
			setPendingState((prev) => {
				const next = { ...prev };
				delete next[messageId];
				return next;
			});
			refresh();
		}
	}

	function change(message: Message, state: ReplyState) {
		const record = message.reply;
		if (!record || !messages?.some((m) => m.id === message.id)) return;
		latest.current[message.id] = state;
		setPendingState((prev) => ({ ...prev, [message.id]: state }));
		if (record.status !== "streaming")
			void persist(message.id, record.revision, state);
	}
	async function flush(action: Send) {
		const state = latest.current[action.messageId];
		if (state && action.reply)
			await persist(action.messageId, action.reply.revision, state, action.id);
	}
	const byPrompt = new Map<string, string[]>();
	for (const turn of all) {
		if (!turn.reply) continue;
		const key = turn.reply.promptId;
		const group = byPrompt.get(key);
		if (group) group.push(turn.id);
		else byPrompt.set(key, [turn.id]);
	}
	function versions(message: Message) {
		return byPrompt.get(message.reply?.promptId ?? "") ?? [];
	}
	return { messages, change, select, versions, flush, show, clear };
}
