import { useState, useRef, useLayoutEffect } from "react";
import type { Message } from "../../../data/model";
import { copyText } from "../../../data/reply/platform";
import { Icon, Tool } from "../../../ui/Icon";
import { useResources } from "../../library/Creator";

export function Question({ message }: { message: Message }) {
	const { composer, replies, notify } = useResources();
	const [more, setMore] = useState(false);
	const [draft, edit] = useState<string>();
	const [busy, setBusy] = useState(false);
	const field = useRef<HTMLTextAreaElement>(null);
	const trigger = useRef<HTMLButtonElement>(null);
	const full = [message.text, message.more].filter(Boolean).join("\n\n");
	const editing = draft !== undefined;
	useLayoutEffect(() => {
		if (editing) field.current?.focus({ preventScroll: true });
	}, [editing]);
	function cancel() {
		edit(undefined);
		requestAnimationFrame(() =>
			trigger.current?.focus({ preventScroll: true }),
		);
	}
	async function submit() {
		if (!draft?.trim() || busy) return;
		setBusy(true);
		const ok = await replies.editQuestion(message, draft);
		setBusy(false);
		if (ok) edit(undefined);
	}
	async function copy() {
		try {
			await copyText(full);
			notify({ text: "Copied" });
		} catch {
			notify({ text: "Copy unavailable. Select the question to copy it." });
		}
	}
	if (editing)
		return (
			<div className="question-edit">
				<textarea
					ref={field}
					aria-label="Edit question"
					disabled={busy}
					value={draft}
					rows={4}
					maxLength={32000}
					onChange={(event) => edit(event.currentTarget.value)}
					onKeyDown={(event) => {
						if (event.nativeEvent.isComposing) return;
						if (event.key === "Escape") {
							event.stopPropagation();
							cancel();
						}
						if (event.key === "Enter" && (event.metaKey || event.ctrlKey))
							void submit();
					}}
				/>
				<div className="bar buttons">
					<button type="button" disabled={busy} onClick={cancel}>
						Cancel
					</button>
					<button
						type="button"
						disabled={composer.pending || busy || !draft.trim()}
						onClick={submit}
					>
						Send
					</button>
				</div>
			</div>
		);
	return (
		<>
			<div className="bubble">
				{message.text}
				{more && `\n\n${message.more}`}
				{message.more && (
					<button
						type="button"
						aria-expanded={more}
						onClick={() => setMore(!more)}
					>
						{more ? "Show less" : "Show more"}
						<Icon name="ChevronDown" size={12} />
					</button>
				)}
			</div>
			<div className="question-actions bar">
				<Tool icon="Copy" label="Copy question" onClick={copy} />
				<Tool
					ref={trigger}
					icon="SquarePen"
					label="Edit question"
					onClick={() => edit(full)}
				/>
			</div>
		</>
	);
}
