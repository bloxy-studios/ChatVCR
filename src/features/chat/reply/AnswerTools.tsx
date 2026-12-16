import type { Message, Output } from "../../../data/model";
import type { Item } from "../../../ui/Float";
import { Tool } from "../../../ui/Icon";
import { useResources } from "../../library/Creator";
import { fromOutput } from "../../workspace/document";
import { Copy, More, type Dispatch } from "./controls";

interface Props {
	message: Message;
	dispatch: Dispatch;
	outputs: Output[];
}
export function AnswerTools({ message, dispatch, outputs }: Props) {
	const { data, composer, replies, speech, chat, save, temporary } =
		useResources();
	const record = message.reply;
	if (!record || record.status === "streaming") return null;
	const versions = replies.versions(message);
	const index = versions.indexOf(message.id);
	const feedback = message.replyState?.feedback;
	const reading = speech.owner === message.id;
	function choose(offset: number) {
		if (reading) speech.stop();
		replies.select(record?.promptId ?? "", versions[index + offset]);
	}
	const items: Item[] = [
		{
			label: "Copy Markdown",
			icon: "FileText",
			select: () => dispatch({ name: "copy" }),
		},
		{
			label: "Copy plain text",
			icon: "Copy",
			select: () => dispatch({ name: "plain" }),
		},
		{
			label: "Download as .md",
			icon: "ArrowDown",
			select: () => dispatch({ name: "download" }),
		},
	];
	if (!temporary) {
		items.push({
			label: "Save to Library",
			icon: "Layers2",
			select: () => dispatch({ name: "save" }),
		});
		if (chat && outputs.length)
			items.push({
				label: "Save output",
				icon: "Folder",
				items: outputs.map((output) => ({
					icon: "FileText",
					id: output.id,
					label: output.name,
					select: () => void save(fromOutput(data, chat, output)),
				})),
			});
	}
	items.push({
		label: feedback ? "Undo feedback" : "Helpful",
		icon: feedback ? "Undo" : "Check",
		select: () =>
			dispatch({ name: "feedback", value: feedback ? undefined : "helpful" }),
	});
	return (
		<div className="bar responses">
			<Copy
				key={JSON.stringify(message.replyState?.choices ?? {})}
				label="Copy Markdown"
				dispatch={dispatch}
			/>
			{speech.supported && (
				<Tool
					icon={reading ? "X" : "Volume"}
					label={reading ? "Stop reading" : "Read aloud"}
					onClick={reading ? speech.stop : () => dispatch({ name: "speak" })}
				/>
			)}
			<Tool
				icon="ThumbsDown"
				label="Needs revision"
				aria-pressed={feedback === "revise"}
				onClick={() =>
					dispatch({
						name: "feedback",
						value: feedback === "revise" ? undefined : "revise",
					})
				}
			/>
			{feedback === "helpful" && (
				<Tool
					icon="Check"
					label="Undo helpful feedback"
					aria-pressed="true"
					onClick={() => dispatch({ name: "feedback" })}
				/>
			)}
			{record.status === "done" && (
				<Tool
					icon="Undo"
					disabled={composer.pending}
					label="Try again"
					onClick={() => dispatch({ name: "retry" })}
				/>
			)}
			<More label="Response options" items={items} />
			{versions.length > 1 && (
				<div className="bar reply-versions">
					<Tool
						icon="ChevronLeft"
						label="Previous version"
						disabled={index <= 0}
						onClick={() => choose(-1)}
					/>
					<span aria-live="polite">
						{index + 1} / {versions.length}
					</span>
					<Tool
						icon="ChevronRight"
						label="Next version"
						disabled={index >= versions.length - 1}
						onClick={() => choose(1)}
					/>
				</div>
			)}
		</div>
	);
}
