import { useState } from "react";
import { useResources } from "../library/Creator";
import { fromOutput } from "../workspace/document";
import { Menu } from "../../ui/Float";
import { clock } from "./production";
import { available, type Output, type Message } from "../../data/model";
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
		m.storyboard
			?.map(({ time, image, camera, sound }) =>
				[time, image, camera, sound].join("\t"),
			)
			.join("\n"),
		m.intro,
		m.table &&
			[m.table.headers, ...m.table.rows]
				.map((row) => row.join("\t"))
				.join("\n"),
		...(m.paragraphs ?? []),
		...(m.notes ?? []),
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
function OutputMenu({ items }: { items: Output[] }) {
	const { data, chat, temporary, save } = useResources();
	const [anchor, setAnchor] = useState<HTMLElement>();
	if (!chat || !items.length || temporary)
		return <Tool icon="MoreHorizontal" label="Response options" />;
	const choices = items.map((item) => ({
		label: item.name,
		icon: "FileText" as const,
		select: () => void save(fromOutput(data, chat, item)),
	}));
	return (
		<>
			<Tool
				icon="MoreHorizontal"
				label="Response options"
				aria-expanded={!!anchor}
				onClick={(e) => setAnchor(anchor ? undefined : e.currentTarget)}
			/>
			{anchor && (
				<Menu
					anchor={anchor}
					close={() => setAnchor(undefined)}
					dock="below"
					width={200}
					items={[
						{
							label: "Save to Library",
							icon: "Layers2",
							...(items.length === 1
								? { select: choices[0].select }
								: { items: choices }),
						},
					]}
				/>
			)}
		</>
	);
}
function Assistant({ message: m, notify }: Props) {
	const { data, chat, preview, openOutput } = useResources();
	const citedChannel =
		m.citation &&
		data.channels.find(
			(channel) =>
				channel.id === (m.channelId ?? chat?.channelId) &&
				channel.title === m.citation,
		);
	const outputs = (m.outputIds ?? []).flatMap(
		(id) => chat?.outputs.find((o) => o.id === id) ?? [],
	);
	const cards =
		m.cards ??
		(m.activity
			? []
			: outputs.map((o) => ({
					id: o.id,
					name: o.name,
					caption: o.kind ?? o.type,
				})));
	function openFile(id?: string) {
		const file = outputs.find((o) => o.id === id);
		if (file) openOutput(file);
		else notify("No local content for this file.");
	}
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
							{m.storyboard
								? "Planned five timed shots"
								: m.linkLabel
									? "Prepared narrator cues"
									: m.cards
										? "Prepared two documents"
										: m.table
											? "Compared five names"
											: "Reviewed typography"}
						</p>
					)}
				</>
			)}
			{m.text && <p className="plain">{m.text}</p>}
			{m.citations?.length ? (
				<div className="citations">
					{m.citations.map((c) => {
						const asset = data.assets.find(
							(a) => a.id === c.id && a.version === c.version,
						);
						const ok = asset && available(data, asset);
						return (
							<button
								type="button"
								className="citation"
								key={c.id}
								disabled={!ok}
								onClick={() => preview(c.id, c.startSeconds)}
							>
								<Icon name="SquarePlay" size={14} />
								{asset?.title} {clock(c.startSeconds)}
								{!ok && " · Unavailable"}
							</button>
						);
					})}
				</div>
			) : null}
			{m.comparison && <Comparison items={m.comparison} />}
			{m.storyboard && (
				<div className="art">
					<div className="comparison">
						{m.storyboard.map((panel) => (
							<div key={panel.time}>
								<b>
									{panel.time}
									<Icon name="Clapperboard" />
								</b>
								<div>
									<Icon name="Image" />
									{panel.image}
								</div>
								<div>
									<Icon name="SquarePlay" />
									{panel.camera}
								</div>
								<div>
									<Icon name="Volume" />
									{panel.sound}
								</div>
							</div>
						))}
					</div>
				</div>
			)}
			{m.intro && (
				<p>
					{emphasis(m.intro)}
					{m.citation && (
						<button
							type="button"
							className="citation"
							disabled={!citedChannel || !citedChannel.linked}
							onClick={() => citedChannel && preview(citedChannel.id)}
						>
							<Icon name="Globe" size={10} />
							{m.citation}
							{(!citedChannel || !citedChannel.linked) && " · Unavailable"}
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
			{m.notes?.map((note, i) => (
				<p key={note}>{i === 1 ? <strong>{note}</strong> : note}</p>
			))}
			{cards.map((card) => (
				<button
					type="button"
					className="attachment"
					key={card.name}
					onClick={() =>
						card.id
							? openFile(card.id)
							: notify(`Example file · ${card.caption}`)
					}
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
				<button
					className="link"
					type="button"
					onClick={() =>
						outputs.length ? openFile(outputs[0].id) : unavailable()
					}
				>
					{m.linkLabel}
				</button>
			)}
			<div className="bar responses">
				<Tool icon="Copy" label="Copy answer" onClick={copy} />
				<Tool icon="Upload" label="Share answer" />
				<Tool icon="Volume" label="Read aloud" />
				<Tool icon="ThumbsDown" label="Dislike" />
				<OutputMenu items={outputs} />
			</div>
		</article>
	);
}
export function Entry({ message: m, notify }: Props) {
	const [more, setMore] = useState(false);
	return (
		<section
			data-message={m.id}
			data-mode={m.mode}
			aria-label={`${m.mode === "work" ? "Work" : "Chat"} · ${m.role}`}
		>
			{m.mode && !m.time && !m.activity && !m.id.startsWith("chat-") && (
				<span className="mode-note">{m.mode === "work" ? "Work" : "Chat"}</span>
			)}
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
		</section>
	);
}
