import { useState } from "react";
import type { Message } from "../../data/model";
import { Icon, Tool } from "../../ui/Icon";
import "./messages.css";

export function Comparison({
	items,
}: {
	items: NonNullable<Message["comparison"]>;
}) {
	return (
		<div className="art">
			<div className="comparison">
				{items.map((item) => (
					<div key={item.name}>
						<b>
							{item.name}
							<Icon name="PanelLeft" />
						</b>
						{item.tools.map((tool, i) => (
							<div key={tool}>
								<Icon
									name={i === 0 ? "SquarePen" : i === 1 ? "Search" : "Layers2"}
								/>
								{tool}
							</div>
						))}
					</div>
				))}
			</div>
		</div>
	);
}
function emphasis(text: string) {
	return text
		.split(
			/(local-first research studio|Tauri 2|Chat with three uppercase letters|ChatVCR|ChatVCA|OpenAI Sans|Inter)/g,
		)
		.map((word, i) => (i % 2 ? <strong key={word}>{word}</strong> : word));
}
function textOf(m: Message) {
	return [
		m.text,
		m.comparison?.map((i) => i.name).join(", "),
		m.intro,
		m.table &&
			[m.table.headers, ...m.table.rows]
				.map((row) => row.join("\t"))
				.join("\n"),
		...(m.paragraphs ?? []),
		m.description,
		m.list?.join("\n"),
		m.linkLabel,
		m.cards?.map((c) => c.name).join("\n"),
	]
		.filter(Boolean)
		.join("\n\n");
}
interface Props {
	message: Message;
	notify: (message: string) => void;
}
function Assistant({ message: m, notify }: Props) {
	const [open, setOpen] = useState(false);
	const unavailable = () => notify("Not available in this preview");
	async function copy() {
		try {
			await navigator.clipboard.writeText(textOf(m));
			notify("Copied");
		} catch {
			notify("Copy unavailable. Select the text to copy it.");
		}
	}
	return (
		<article className="answer">
			{m.activity && (
				<>
					<button
						type="button"
						className="activity"
						aria-expanded={open}
						onClick={() => setOpen(!open)}
					>
						{m.activity}
						<Icon name={open ? "ChevronDown" : "ChevronRight"} size={12} />
					</button>
					{open && (
						<p className="detail">
							Example activity ·{" "}
							{m.cards
								? "Prepared two documents"
								: m.table
									? "Compared five names"
									: "Reviewed typography"}
						</p>
					)}
				</>
			)}
			{m.text && <p className="plain">{m.text}</p>}
			{m.comparison && <Comparison items={m.comparison} />}
			{m.intro && (
				<p>
					{emphasis(m.intro)}
					{m.citation && (
						<button type="button" className="citation" onClick={unavailable}>
							<Icon name="Globe" size={10} />
							{m.citation}
						</button>
					)}
				</p>
			)}
			{m.table && (
				<div className="table-wrap">
					<table>
						<thead>
							<tr>
								{m.table.headers.map((h) => (
									<th key={h}>{h}</th>
								))}
							</tr>
						</thead>
						<tbody>
							{m.table.rows.map((row) => (
								<tr key={row[0]}>
									{row.map((value) => (
										<td key={value}>{value}</td>
									))}
								</tr>
							))}
						</tbody>
					</table>
				</div>
			)}
			{m.paragraphs?.map((p) => (
				<p key={p}>{emphasis(p)}</p>
			))}
			{m.cards?.map((card) => (
				<button
					type="button"
					className="attachment"
					key={card.name}
					onClick={() => notify(`Example file · ${card.caption}`)}
				>
					<Icon name="FileText" size={22} />
					<span className="truncate">
						{card.name}
						<small>{card.caption}</small>
					</span>
					<span className="spacer" />
					<Icon name="ArrowUpRight" />
				</button>
			))}
			{m.description && <p>{emphasis(m.description)}</p>}
			{m.list && (
				<ul>
					{m.list.map((item) => {
						const [label, value] = item.split("  ");
						return (
							<li key={label}>
								<strong>{label}</strong>  {value}
							</li>
						);
					})}
				</ul>
			)}
			{m.linkLabel && (
				<button className="link" type="button" onClick={unavailable}>
					{m.linkLabel}
				</button>
			)}
			<div className="bar responses">
				<Tool icon="Copy" label="Copy answer" onClick={copy} />
				<Tool icon="Upload" label="Share answer" />
				<Tool icon="Volume" label="Read aloud" />
				<Tool icon="ThumbsDown" label="Dislike" />
				<Tool icon="MoreHorizontal" label="Response options" />
			</div>
		</article>
	);
}
export function Entry({ message: m, notify }: Props) {
	const [more, setMore] = useState(false);
	return (
		<div data-message={m.id}>
			{m.time && <div className="timestamp">{m.time}</div>}
			{m.role === "user" ? (
				<div className="bubble">
					{m.text}
					{more && `\n\n${m.more}`}
					{m.more && (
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
			) : (
				<Assistant message={m} notify={notify} />
			)}
		</div>
	);
}
