import { useEffect, useRef, useState } from "react";
import type { Chat, Workspace, Message } from "../data/model";
import { connect, type Repository, type Change } from "../data/repository";

export interface Notice {
	text: string;
	action?: string;
	run?: () => void;
}
export function useWorkspace() {
	const [data, setData] = useState<Workspace>();
	const repo = useRef<Repository | undefined>(undefined);
	const [notice, notify] = useState<Notice>();
	const [failed, setFailed] = useState(false);
	const [attempt, retry] = useState(0);
	const request = useRef(0);
	const queue = useRef(Promise.resolve());
	const [expanded, setExpanded] = useState<Record<string, boolean>>({
		recents: false,
	});
	const [history, setHistory] = useState({ entries: [""], index: 0 });
	const active = history.entries[history.index];
	const [temporary, temporaryMode] = useState(false);
	const [local, setLocal] = useState<Message[]>([]);
	function setTemporary(value: boolean) {
		temporaryMode(value);
		if (!value) setLocal([]);
	}
	function expand(id: string, value: boolean) {
		setExpanded((prev) => ({ ...prev, [id]: value }));
	}
	function go(id: string) {
		setTemporary(false);
		setHistory((h) =>
			h.entries[h.index] === id
				? h
				: {
						entries: [...h.entries.slice(0, h.index + 1), id],
						index: h.index + 1,
					},
		);
	}
	function step(delta: number) {
		setTemporary(false);
		setHistory((h) => ({ ...h, index: h.index + delta }));
	}
	useEffect(() => {
		request.current = attempt;
		let alive = true;
		async function load() {
			const client = await connect();
			const workspace = await client.load();
			if (alive && request.current === attempt) {
				repo.current = client;
				setData(workspace);
			}
		}
		load().catch(() => {
			if (alive) setFailed(true);
		});
		return () => {
			alive = false;
		};
	}, [attempt]);
	useEffect(() => {
		if (!notice || notice.action) return;
		const timeout = setTimeout(() => notify(undefined), 3500);
		return () => clearTimeout(timeout);
	}, [notice]);
	async function mutate(change: Change): Promise<boolean> {
		const client = repo.current;
		if (!client || !data) return false;
		const task = queue.current.then(async () => {
			const next = await client.change(data.id, change);
			setData(next);
		});
		queue.current = task.catch(() => undefined);
		try {
			await task;
			return true;
		} catch {
			notify({ text: "Couldn’t save changes. Please try again." });
			return false;
		}
	}
	async function move(chat: Chat, to: string) {
		if (!(await mutate({ kind: "move", id: chat.id, to }))) return;
		if (to === "archived") {
			setHistory((h) => {
				const entries = h.entries.map((id) => (id === chat.id ? "" : id));
				return { ...h, entries };
			});
			notify({
				text: "Chat archived",
				action: "Undo",
				run: () => void move(chat, "recents"),
			});
		} else expand(to, true);
		requestAnimationFrame(() => {
			const el = Array.from(
				document.querySelectorAll<HTMLElement>("[data-chat]"),
			).find((row) => row.dataset.chat === chat.id);
			const target =
				el?.querySelector("button") ??
				document.querySelector<HTMLElement>(".brand button");
			target?.focus({ preventScroll: true });
			target?.scrollIntoView({ block: "nearest" });
		});
	}
	return {
		local,
		setLocal,
		data,
		client: repo.current,
		notice,
		notify,
		failed,
		reload: () => {
			setFailed(false);
			retry((n) => n + 1);
		},
		mutate,
		move,
		expanded,
		expand,
		go,
		active,
		temporary,
		setTemporary,
		back: history.index ? () => step(-1) : undefined,
		forward:
			history.index + 1 < history.entries.length ? () => step(1) : undefined,
	};
}
