import { useState, type ReactNode } from "react";
import type { Message, Output } from "../../../data/model";
import { visibleBlocks, type Part } from "../../../data/reply/contract";
import {
	resolveCitation,
	type ReplyRecord,
	type Snapshot,
} from "../../../data/reply/resources";
import type { Stage } from "../../../data/reply/stream";
import { Icon } from "../../../ui/Icon";
import { useResources } from "../../library/Creator";
import { AnswerTools } from "./AnswerTools";
import { Blocks } from "./Blocks";
import { Markdown } from "./Markdown";
import { useReplyActions } from "./useReplyActions";
import "./reply.css";

const progress: Record<Stage, string> = {
	reading_sources: "Reviewing transcripts…",
	writing_shots: "Writing the shot list…",
	preparing_files: "Preparing files…",
	writing: "Writing…",
};

function Sources({ snapshot }: { snapshot: Snapshot }) {
	const [open, setOpen] = useState(false);
	const sources = new Map<string, string>();
	for (const block of visibleBlocks(
		snapshot.record.response,
		snapshot.choices,
	)) {
		if (block.type !== "citation") continue;
		const source = resolveCitation(snapshot, block);
		if (source) sources.set(source.id, source.title);
	}
	if (!sources.size) return null;
	return (
		<div>
			<button
				className="activity"
				type="button"
				aria-expanded={open}
				onClick={() => setOpen(!open)}
			>
				Reviewed {sources.size}{" "}
				{sources.size === 1 ? "transcript" : "transcripts"}
				<Icon name={open ? "ChevronDown" : "ChevronRight"} size={12} />
			</button>
			{open && (
				<p className="detail">{Array.from(sources.values()).join(" · ")}</p>
			)}
		</div>
	);
}

interface Props {
	message: Message;
	record: ReplyRecord;
	outputs: Output[];
	children: ReactNode;
}
export function AssistantMessage({
	message,
	record,
	outputs,
	children,
}: Props) {
	const { composer } = useResources();
	const { dispatch, feedback, snapshot, pending } = useReplyActions(
		message,
		record,
	);
	const running = record.status === "streaming";
	const legacyCitations = !!message.citations?.length;
	const tools = (
		<>
			{children}
			{record.status === "interrupted" && (
				<div className="bar reply-status">
					<Icon name="History" />
					<span role="status">Reply interrupted</span>
					<div className="spacer" />
					<button
						type="button"
						className="reply-command"
						disabled={composer.pending}
						onClick={() => dispatch({ name: "retry" })}
					>
						Try again
					</button>
				</div>
			)}
			<AnswerTools message={message} outputs={outputs} dispatch={dispatch} />
		</>
	);
	return (
		<article
			className="answer rich"
			aria-label="Assistant response"
			data-state={record.status}
		>
			{!running && !legacyCitations && <Sources snapshot={snapshot} />}
			<Blocks
				snapshot={snapshot}
				dispatch={dispatch}
				actions={tools}
				legacyCitations={legacyCitations}
			/>
			{running && (
				<div className="bar reply-status">
					<Icon name="AudioLines" />
					<span role="status">
						{message.stage ? progress[message.stage] : "Preparing response…"}
					</span>
					<div className="spacer" />
					<button
						type="button"
						className="reply-command"
						aria-label="Stop generating"
						onClick={composer.cancel}
					>
						Stop
					</button>
				</div>
			)}
			{pending && <span className="detail">{pending}</span>}
			{feedback}
		</article>
	);
}

// Pre-protocol history keeps its original actions, attachments and citations.
// Markdown panels use the same block-scoped copy and download capabilities.
export function PreviousText({
	message,
	text,
}: {
	message: Message;
	text: string;
}) {
	const block: Part<"markdown"> = { id: "body", type: "markdown", text };
	const { dispatch, feedback } = useReplyActions(message, {
		response: {
			version: 1,
			id: message.id,
			role: "assistant",
			blocks: [block],
		},
		promptId: "",
		runId: "",
		status: "done",
		revision: 1,
		files: [],
	});
	return (
		<div className="legacy-text">
			<Markdown block={block} dispatch={dispatch} />
			{feedback}
		</div>
	);
}
