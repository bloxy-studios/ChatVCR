import { useEffect, useRef, useState } from "react";
import { Icon, Tool } from "../../ui/Icon";
import type { IconName } from "../../ui/icons";
import {
	available,
	type Asset,
	type Reference,
	type Mode,
	type Channel,
	type Video,
} from "../../data/model";
import { clock } from "../chat/production";
import { useResources } from "./Creator";
import { Menu } from "../../ui/Float";
import "./collection.css";

export function ModeActions({ reference }: { reference?: Reference }) {
	const { attachReference } = useResources();
	const attachInMode = (mode: Mode) => {
		if (reference) attachReference(reference, mode);
	};
	return (
		<div className="buttons bar">
			<button
				type="button"
				disabled={!reference}
				onClick={() => attachInMode("chat")}
			>
				<Icon name="MessagePlus" />
				Ask in Chat
			</button>
			<button
				type="button"
				disabled={!reference}
				onClick={() => attachInMode("work")}
			>
				<Icon name="Clapperboard" />
				Use in Work
			</button>
		</div>
	);
}
export function Avatar({ channel }: { channel: Channel }) {
	return (
		<span
			className="channel-avatar"
			aria-hidden="true"
			style={{ backgroundColor: channel.color }}
		>
			{channel.initial}
		</span>
	);
}
export function duration(video: Video) {
	return clock(video.durationSeconds).replace(/^0/, "");
}
function ChannelDetails({ channel }: { channel: Channel }) {
	const { data, mutate, temporary } = useResources();
	const [selected, select] = useState<Video>();
	const ready = data.assets.filter(
		(a) => a.channelId === channel.id && available(data, a),
	);
	const asset = ready.find((a) => a.videoId === selected?.id);
	const reference = selected ? asset : { id: channel.id, version: 1 };
	return (
		<div className="channel-details">
			<div className="bar">
				<strong>Recent videos</strong>
				<div className="spacer" />
				<span>{channel.readyTranscriptCount} transcripts ready</span>
			</div>
			{channel.recentVideos.map((v) => (
				<button
					key={v.id}
					type="button"
					className="video"
					aria-pressed={selected?.id === v.id}
					onClick={() => select(selected?.id === v.id ? undefined : v)}
				>
					<Icon name={selected?.id === v.id ? "Check" : "SquarePlay"} />
					<span className="truncate">{v.title}</span>
					<small>{duration(v)}</small>
				</button>
			))}
			{channel.error && (
				<div className="bar coverage" role="status">
					{channel.error}
					{channel.failedIds?.length && !temporary && !channel.job ? (
						<button
							type="button"
							onClick={() =>
								void mutate({
									kind: "sync",
									id: channel.id,
									token: crypto.randomUUID(),
									retry: true,
								})
							}
						>
							Retry
						</button>
					) : null}
				</div>
			)}
			{selected && !asset ? (
				<p role="status">
					Transcript unavailable. Select another video or clear the selection.
				</p>
			) : (
				!ready.length &&
				!channel.error && (
					<p role="status">No transcript excerpts are available locally.</p>
				)
			)}
			<ModeActions
				reference={
					reference && ready.length
						? { id: reference.id, version: reference.version }
						: undefined
				}
			/>
		</div>
	);
}
function ChannelRow({ channel: c }: { channel: Channel }) {
	const { expanded, setExpanded, setModal, mutate, temporary } = useResources();
	const [anchor, setAnchor] = useState<HTMLElement>();
	const open = expanded === c.id;
	const progress = c.status === "syncing" || c.status === "partial";
	const state =
		c.status[0].toUpperCase() +
		c.status.slice(1) +
		(progress ? ` ${c.readyTranscriptCount}/${c.videoCount}` : "");
	return (
		<section className="channel-row">
			<button
				type="button"
				className="grid channel-head"
				aria-expanded={open}
				onClick={() => setExpanded(open ? undefined : c.id)}
			>
				<Avatar channel={c} />
				<span className="metadata">
					<strong className="truncate">{c.title}</strong>
					<small className="truncate">
						{c.handle}　·　{c.topic}
					</small>
				</span>
				<span className="videos">{c.videoCount}</span>
				<span className={`channel-state ${c.status}`}>{state}</span>
				<Icon name={open ? "ChevronDown" : "ChevronRight"} size={13} />
			</button>
			{!temporary && (
				<Tool
					className="channel-menu"
					icon="MoreHorizontal"
					label={`Manage ${c.title}`}
					aria-expanded={!!anchor}
					onClick={(e) => setAnchor(anchor ? undefined : e.currentTarget)}
				/>
			)}
			{anchor && (
				<Menu
					anchor={anchor}
					width={160}
					dock="below"
					close={() => setAnchor(undefined)}
					items={[
						...(!c.job
							? [
									{
										label: "Resync",
										icon: "History" as const,
										select: () =>
											void mutate({
												kind: "sync",
												id: c.id,
												token: crypto.randomUUID(),
											}),
									},
								]
							: []),
						{
							label: "Unlink channel",
							icon: "X",
							select: () => setModal({ type: "unlink", channel: c }),
						},
					]}
				/>
			)}
			{open && <ChannelDetails channel={c} />}
		</section>
	);
}
function Channels() {
	const { data, browse } = useResources();
	const channels = data.channels.filter((c) => c.linked);
	return (
		<>
			<div className="grid channel-columns">
				<span>Channel</span>
				<span>Videos</span>
				<span>Status</span>
			</div>
			{channels.length ? (
				channels.map((channel) => (
					<ChannelRow key={channel.id} channel={channel} />
				))
			) : (
				<p className="empty">
					No channels yet. Link a YouTube channel to get started.
				</p>
			)}
			<div className="bar library-shortcut">
				<Icon name="FileText" size={14} />
				Transcripts appear in Library as they’re ready.
				<div className="spacer" />
				<button type="button" onClick={() => browse("Library")}>
					<Icon name="Layers2" />
					Open Library
				</button>
			</div>
		</>
	);
}
const filters = ["All", "Scripts", "Visuals", "Voice", "Transcripts"];
function category(kind: Asset["kind"]) {
	if (kind === "Script" || kind === "Hooks") return "Script";
	if (kind === "Voice" || kind === "Transcript") return kind;
	return "Visual";
}
export function assetIcon(kind: Asset["kind"]): IconName {
	switch (kind) {
		case "Voice":
			return "AudioLines";
		case "Transcript":
			return "SquarePlay";
		case "Character":
			return "CircleUser";
		case "Storyboard":
			return "Clapperboard";
		case "Script":
		case "Hooks":
			return "FileText";
		default:
			return "Image";
	}
}
function Library() {
	const { data, browse, preview } = useResources();
	const [filter, setFilter] = useState("All");
	const list = data.assets.filter(
		(a) =>
			filter === "All" ||
			filter === category(a.kind) ||
			filter === `${category(a.kind)}s`,
	);
	return (
		<>
			<div className="bar filters">
				{filters.map((item) => (
					<button
						type="button"
						key={item}
						aria-pressed={filter === item}
						onClick={() => setFilter(item)}
					>
						{item}
					</button>
				))}
				<div className="spacer" />
				<button
					type="button"
					className="channels-shortcut"
					onClick={() => browse("Channels")}
				>
					<Icon name="SquarePlay" />
					Channels
				</button>
			</div>
			{list.length ? (
				list.map((a) => (
					<button
						type="button"
						className="library-row"
						key={a.id}
						title={a.title}
						onClick={() => preview(a.id)}
					>
						<span className={`asset-icon ${category(a.kind)}`}>
							<Icon name={assetIcon(a.kind)} size={18} />
						</span>
						<span className="metadata">
							<strong className="truncate">{a.title}</strong>
							<small className="truncate">
								{a.source}
								{a.version > 1 ? ` · v${a.version}` : ""}
							</small>
						</span>
						<small>
							{available(data, a) ? category(a.kind) : "Unavailable"}
						</small>
						<Icon name="ChevronRight" size={13} />
					</button>
				))
			) : (
				<p className="empty">No matching assets yet.</p>
			)}
		</>
	);
}
export function Collection({ toggle }: { toggle?: () => void }) {
	const { view, close, setModal, temporary } = useResources();
	const channels = view === "Channels";
	const label = channels ? "Link channel" : "Add video";
	const closeButton = useRef<HTMLDivElement>(null);
	useEffect(() => {
		closeButton.current
			?.querySelector("button")
			?.focus({ preventScroll: true });
		const key = (e: KeyboardEvent) => {
			if (
				e.key === "Escape" &&
				!e.defaultPrevented &&
				!document.querySelector("dialog[open],.float")
			)
				close();
		};
		window.addEventListener("keydown", key);
		return () => window.removeEventListener("keydown", key);
	}, [close]);
	return (
		<main className="collection">
			<header data-tauri-drag-region="">
				{toggle && (
					<Tool
						className="reopen"
						icon="PanelLeft"
						label="Show sidebar"
						onClick={toggle}
					/>
				)}
				<div className="spacer" data-tauri-drag-region="" />
				<div ref={closeButton}>
					<Tool icon="X" label={`Close ${view}`} onClick={close} />
				</div>
			</header>
			<div className="collection-scroll">
				<div className={channels ? "catalog channels" : "catalog library"}>
					<div className="bar">
						<h1>{view}</h1>
						<span className="spacer" />
						<button
							type="button"
							className="primary"
							disabled={temporary && channels}
							title={
								temporary && channels
									? "Leave temporary chat to link a channel"
									: undefined
							}
							onClick={() =>
								setModal({
									type: channels ? "channel" : "video",
									mode: channels ? undefined : "chat",
								})
							}
						>
							<Icon name="Plus" />
							{label}
						</button>
					</div>
					<p>
						{channels
							? "Use videos and transcripts from these channels as references in Chat or Work."
							: "Find a transcript, reuse a character or pick up where a script left off."}
					</p>
					{channels ? <Channels /> : <Library />}
				</div>
			</div>
		</main>
	);
}
