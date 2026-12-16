import { isTauri } from "@tauri-apps/api/core";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Choices } from "../../../data/reply/contract";
import type { Message } from "../../../data/model";
import {
	dispatchMessageAction,
	followChoice,
	identity,
	type Action,
	type Capabilities,
} from "../../../data/reply/actions";
import {
	copyText,
	downloadText,
	openWebLink,
} from "../../../data/reply/platform";
import type { Snapshot, ReplyRecord } from "../../../data/reply/resources";
import { Dialog } from "../../../ui/Dialog";
import { focusDraft, useResources } from "../../library/Creator";

export function useReplyActions(message: Message, record: ReplyRecord) {
	const {
		data,
		chat,
		composer,
		replies,
		preview,
		openDocument,
		followPreview,
		save,
		notify,
		speech,
	} = useResources();
	const [fallback, setFallback] = useState<string>();
	const [pending, setPending] = useState("");
	const [announcement, announce] = useState("");
	const writing = useRef(false);
	const last = useRef({ key: "", time: 0 });
	const pendingPreviews = useRef(new Map<string, Choices>());
	const snapshot = useMemo<Snapshot>(
		() => ({
			data,
			threadId: chat?.id ?? "",
			messageId: message.id,
			record,
			references: message.references ?? [],
			choices: message.replyState?.choices ?? {},
		}),
		[
			data,
			chat?.id,
			message.id,
			record,
			message.references,
			message.replyState?.choices,
		],
	);
	// A choice can precede the corresponding file block or its bytes. Only
	// follow explicit switches made during this mounted reply's stream.
	useEffect(() => {
		for (const [id, previous] of pendingPreviews.current) {
			const ready = followChoice(snapshot, id, previous, followPreview);
			if (ready || snapshot.record.status !== "streaming")
				pendingPreviews.current.delete(id);
		}
	}, [snapshot, followPreview]);
	const capabilities: Capabilities = {
		async copy(text) {
			try {
				await copyText(text);
			} catch (error) {
				setFallback(text);
				throw error;
			}
		},
		download: downloadText,
		save: async (doc) => !!(await save(doc)),
		preview: openDocument,
		followPreview,
		deferPreview(id, previous) {
			if (!pendingPreviews.current.has(id))
				pendingPreviews.current.set(id, previous);
		},
		source: preview,
		link: openWebLink,
		suggest(text) {
			const draft = [composer.draft, text].filter(Boolean).join("\n");
			if (draft.length > 32000)
				notify({ text: "Shorten the draft before adding this suggestion." });
			else composer.edit(draft);
			focusDraft();
		},
		change(state) {
			if (speech.owner === message.id) speech.stop();
			replies.change(message, state);
		},
		retry() {
			if (speech.owner === message.id) speech.stop();
			replies.retryAnswer(message);
		},
		speak: (text) =>
			speech.read(message.id, text, () =>
				notify({ text: "A local reading voice is unavailable." }),
			),
	};
	async function dispatch(action: Action): Promise<string | undefined> {
		const writes = action.name === "download" || action.name === "save";
		const key = JSON.stringify([action, snapshot.choices]);
		if (writes) {
			if (
				writing.current ||
				(last.current.key === key &&
					performance.now() - last.current.time < 500)
			)
				return;
			writing.current = true;
			setPending("Saving…");
		}
		try {
			const result = await dispatchMessageAction(
				{ ...snapshot, feedback: message.replyState?.feedback },
				identity(snapshot),
				action,
				capabilities,
			);
			if (writes && result !== "Canceled")
				last.current = { key, time: performance.now() };
			if (result === "Saved")
				notify({ text: isTauri() ? result : "Download requested" });
			if (result === "Copied") notify({ text: result });
			if (action.name === "choose")
				announce(
					`Selection updated. ${action.optionId === snapshot.choices[action.blockId] ? "" : "Showing the selected alternative."}`,
				);
			return result;
		} catch {
			if (action.name !== "copy" && action.name !== "plain") {
				notify({
					text: writes
						? "Couldn’t save. Check the destination and try again."
						: "Action unavailable. Please try again.",
				});
			}
		} finally {
			if (writes) {
				writing.current = false;
				setPending("");
			}
		}
	}
	const feedback = (
		<>
			<span
				className="reply-announcement"
				aria-live="polite"
				aria-atomic="true"
			>
				{pending || announcement}
			</span>
			{fallback !== undefined && (
				<Dialog
					title="Select text to copy"
					close={() => setFallback(undefined)}
				>
					<textarea
						className="manual-copy"
						aria-label="Text to copy"
						value={fallback}
						readOnly
						onFocus={(event) => event.currentTarget.select()}
					/>
				</Dialog>
			)}
		</>
	);
	return { dispatch, feedback, snapshot, pending };
}
