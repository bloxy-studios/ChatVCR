import { useState } from "react";
import { useResources } from "../library/Creator";
import { interval, readStoryboard } from "../../data/storyboard";
import { answer, resolveSelection } from "../chat/assistant";
import type { DocumentDraft } from "./document";
import { Icon } from "../../ui/Icon";

interface EditorProps {
	doc: DocumentDraft;
	change: (next: DocumentDraft) => void;
}
export function Editor({ doc, change }: EditorProps) {
	const { save, temporary } = useResources();
	const [busy, setBusy] = useState(false);
	const { shots, error } =
		doc.kind === "Storyboard" ? readStoryboard(doc.content, doc.shots) : {};
	async function persist() {
		setBusy(true);
		const id = await save({ ...doc, shots });
		if (id) change({ ...doc, shots, parentId: id });
		setBusy(false);
	}
	return (
		<div className="editor">
			<div className="bar">
				<span className="truncate">
					{doc.kind}
					{doc.preview ? " · Fixture preview" : ""}
				</span>
				<div className="spacer" />
				{!temporary && !doc.temporary && (
					<button
						className="primary"
						type="button"
						onClick={() => void persist()}
						disabled={
							!doc.title.trim() || !doc.content.trim() || !!error || busy
						}
					>
						<Icon name="Layers2" />
						Save to Library
					</button>
				)}
			</div>
			<input
				aria-label="Draft title"
				value={doc.title}
				maxLength={180}
				disabled={busy}
				onChange={(e) => change({ ...doc, title: e.target.value })}
			/>
			{error && <p role="alert">{error}</p>}
			{shots?.length ? (
				<table>
					<thead>
						<tr>
							<th>Time</th>
							<th>Shot direction</th>
						</tr>
					</thead>
					<tbody>
						{shots.map((shot) => (
							<tr key={shot.id}>
								<td>{interval(shot)}</td>
								<td>{shot.action}</td>
							</tr>
						))}
					</tbody>
				</table>
			) : null}
			<textarea
				aria-label="Edit draft"
				placeholder="Start writing…"
				disabled={busy}
				maxLength={64000}
				value={doc.content}
				onChange={(e) => change({ ...doc, content: e.target.value })}
			/>
		</div>
	);
}
export interface SideThread {
	draft: string;
	chatId?: string;
	turns: { id: string; prompt: string; reply: string }[];
}
export function SideChat({
	thread,
	change,
}: {
	thread: SideThread;
	change: (next: SideThread) => void;
}) {
	const { data, chat: current } = useResources();
	const chat =
		current?.id === thread.chatId
			? current
			: data.chats.find((c) => c.id === thread.chatId);
	function send() {
		const prompt = thread.draft.trim();
		if (!prompt) return;
		const selection = resolveSelection(data, chat?.references ?? []);
		const result =
			data.id === "demo"
				? answer({
						mode: "chat",
						text: prompt,
						threadId: thread.chatId ?? "side",
						...selection,
					})
				: undefined;
		change({
			...thread,
			draft: "",
			turns: [
				...thread.turns,
				{
					id: crypto.randomUUID(),
					prompt,
					reply: result
						? `Demo response · ${result.text}`
						: "No creator assistant is connected.",
				},
			],
		});
	}
	return (
		<section className="editor side-chat">
			<h2>Side chat</h2>
			{thread.turns.map((t) => (
				<div key={t.id}>
					<div className="bubble">{t.prompt}</div>
					<p className="plain">{t.reply}</p>
				</div>
			))}
			<div className="spacer" />
			<textarea
				aria-label="Side chat message"
				placeholder="Ask a side question"
				value={thread.draft}
				maxLength={32000}
				onChange={(e) => change({ ...thread, draft: e.target.value })}
				onKeyDown={(e) => {
					if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
						e.preventDefault();
						send();
					}
				}}
			/>
			<button
				type="button"
				className="primary"
				disabled={!thread.draft.trim()}
				onClick={send}
			>
				Send side message
			</button>
		</section>
	);
}
