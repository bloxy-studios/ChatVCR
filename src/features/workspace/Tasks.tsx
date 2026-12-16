import { useState } from "react";
import { Icon, Tool } from "../../ui/Icon";
import { Float } from "../../ui/Float";
import { Dialog } from "../../ui/Dialog";
import { Comparison } from "../chat/Message";
import type { Chat, Output, Source, Message } from "../../data/model";
import "./tasks.css";

export function FileRow({
	output,
	preview,
}: {
	output: Output;
	preview: (output: Output) => void;
}) {
	return (
		<button
			type="button"
			className={`file ${output.type.toLowerCase()}`}
			title={output.name}
			onClick={() => preview(output)}
		>
			<Icon
				name={
					output.type === "Image"
						? "Image"
						: output.type === "File"
							? "FileZip"
							: "FileText"
				}
			/>
			<span className="truncate">{output.name}</span>
			<span className="type">{output.type}</span>
		</button>
	);
}
function SourceGroup({
	source,
	preview,
}: {
	source: Source;
	preview: (name: string) => void;
}) {
	const [open, setOpen] = useState(false);
	const { name, entries } = source;
	return (
		<>
			<button
				type="button"
				className="file"
				aria-expanded={open}
				onClick={() => setOpen(!open)}
			>
				<Icon
					name={
						name === "Web search"
							? "Globe"
							: name === "Library"
								? "Copy"
								: "Paperclip"
					}
				/>
				{name}
				{!!entries.length && (
					<Icon name={open ? "ChevronDown" : "ChevronRight"} size={12} />
				)}
			</button>
			{open && (
				<div className="entries">
					{entries.length
						? entries.map((value) => (
								<button
									type="button"
									key={value}
									onClick={() => preview(value)}
								>
									{value}
								</button>
							))
						: "No sources yet"}
				</div>
			)}
		</>
	);
}
type TaskProps = {
	anchor: HTMLElement;
	close: () => void;
	chat?: Chat;
	preview: (file: Output) => void;
	notify: (text: string) => void;
};
interface ButtonProps {
	chat?: Chat;
	comparison: Message["comparison"];
	notify: (message: string) => void;
}
export function TasksButton({ chat, comparison, notify }: ButtonProps) {
	const [anchor, setAnchor] = useState<HTMLElement>();
	const [art, setArt] = useState(false);
	function preview(output: Output) {
		if (comparison && output.preview === "comparison") setArt(true);
		else notify(`Example file · ${output.name}`);
	}
	return (
		<>
			<Tool
				icon="ListTodo"
				label="Tasks"
				aria-expanded={!!anchor}
				onClick={(e) => setAnchor(anchor ? undefined : e.currentTarget)}
			/>
			{anchor && (
				<Tasks
					anchor={anchor}
					chat={chat}
					close={() => setAnchor(undefined)}
					notify={notify}
					preview={preview}
				/>
			)}
			{art && comparison && (
				<Dialog title="Comparison" close={() => setArt(false)}>
					<Comparison items={comparison} />
				</Dialog>
			)}
		</>
	);
}
function Tasks({ anchor, close, chat, preview, notify }: TaskProps) {
	const [all, setAll] = useState(false);
	const outputs = chat?.outputs ?? [];
	return (
		<Float
			anchor={anchor}
			dock="tasks"
			width={302}
			close={close}
			className="tasks"
		>
			<div className="bar">
				Outputs
				<span className="spacer" />
				<Tool icon="Plus" label="Add output" />
			</div>
			{outputs.slice(0, all ? undefined : 6).map((output) => (
				<FileRow output={output} key={output.id} preview={preview} />
			))}
			{!outputs.length && <p className="empty">No outputs yet</p>}
			{outputs.length > 6 && (
				<button
					className="more"
					type="button"
					aria-expanded={all}
					onClick={() => setAll(!all)}
				>
					{all ? "Show less" : `Show ${outputs.length - 6} more`}
				</button>
			)}
			<hr />
			<div className="bar">
				Sources
				<span className="spacer" />
				<Tool icon="Plus" label="Add source" />
			</div>
			{chat?.sources.length ? (
				chat.sources.map((source) => (
					<SourceGroup
						source={source}
						key={source.id}
						preview={(name) => notify(`Example source · ${name}`)}
					/>
				))
			) : (
				<p className="empty">No sources yet</p>
			)}
		</Float>
	);
}
