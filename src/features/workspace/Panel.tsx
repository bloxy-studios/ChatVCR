import { useImperativeHandle, useState, type Ref } from "react";
import { available } from "../../data/model";
import { Tool, Icon } from "../../ui/Icon";
import type { IconName } from "../../ui/icons";
import { FileRow } from "./Tasks";
import { useResources } from "../library/Creator";
import { splitLink } from "../library/resolver";
import { type DocumentDraft, fromAsset, fromOutput } from "./document";
import { Editor, SideChat, type SideThread } from "./Editor";
import "./panel.css";

const shortcuts: Record<string, IconName> = {
	"Side chat": "MessagePlus",
	Script: "FileText",
	Storyboard: "Clapperboard",
	Voiceover: "AudioLines",
	Canvas: "GridSquares",
};
export interface PanelHandle {
	open: (doc: DocumentDraft) => void;
	follow: (key: string, doc: DocumentDraft) => void;
}
interface Props {
	ref: Ref<PanelHandle>;
	open: boolean;
	close: () => void;
	maximize: () => void;
	maximized: boolean;
	chat: boolean;
	toggle?: () => void;
	notify: (text: string) => void;
	overlay: boolean;
}
interface Tab {
	id: number;
	query: string;
	doc?: DocumentDraft;
	side?: SideThread;
}
const placeholder = "Search your library or paste a YouTube link";
const blank = { id: 0, query: "" };
export function Panel({
	ref,
	open,
	close,
	maximize,
	maximized,
	chat,
	toggle,
	notify,
	overlay,
}: Props) {
	const [tabs, setTabs] = useState<Tab[]>([blank]);
	const [active, setActive] = useState(0);
	const {
		data,
		setModal,
		chat: current,
		preview,
		temporary,
		composer,
	} = useResources();
	const selected = tabs.find((t) => t.id === active) ?? tabs[0];
	const { query, doc, side } = selected;
	function update(changes: Partial<Tab>) {
		setTabs((previous) =>
			previous.map((t) => (t.id === active ? { ...t, ...changes } : t)),
		);
	}
	function add(doc?: DocumentDraft) {
		const id = tabs[tabs.length - 1].id + 1;
		setTabs([...tabs, { id, query: "", doc }]);
		setActive(id);
		requestAnimationFrame(() =>
			document
				.querySelector<HTMLElement>(".tab.active")
				?.scrollIntoView({ inline: "nearest" }),
		);
	}
	function openDocument(next: DocumentDraft) {
		const existing = tabs.find((t) => t.doc?.key === next.key);
		if (existing) setActive(existing.id);
		else if (!doc && !side && !query) update({ doc: next });
		else add(next);
	}
	useImperativeHandle(ref, () => ({
		open: openDocument,
		follow(key, next) {
			// Preserve an edited branch in its own tab when its preview changes.
			if (doc?.key === key) openDocument(next);
		},
	}));
	if (!open) return null;
	const term = query.trim().toLowerCase();
	const matches = term
		? data.chats.flatMap((c) =>
				c.outputs
					.filter((o) => o.name.toLowerCase().includes(term))
					.map((output) => ({ owner: c, output })),
			)
		: [];
	const assets = term
		? data.assets
				.filter(
					(a) =>
						available(data, a) &&
						[a.title, a.source, a.kind, a.content].some((v) =>
							v.toLowerCase().includes(term),
						),
				)
				.slice(0, 50)
		: [];
	const link = splitLink(query);
	function importVideo() {
		if (!link) return;
		const brief = [composer.draft, link.brief].filter(Boolean).join("\n");
		setModal({ type: "video", url: link.url, brief });
	}
	function remove(id: number) {
		const rest = tabs.filter((t) => t.id !== id);
		if (!rest.length) {
			setTabs([blank]);
			setActive(0);
			close();
			return;
		}
		setTabs(rest);
		if (active === id) setActive(rest[rest.length - 1].id);
	}
	const labels = chat
		? ["Side chat", "Script", "Storyboard", "Canvas"]
		: ["Script", "Storyboard", "Voiceover", "Canvas"];
	const unavailable = () => notify("Not available in this preview");
	function launch(label: string) {
		if (label === "Canvas") {
			unavailable();
			return;
		}
		if (label === "Side chat") {
			update({ side: { draft: "", turns: [], chatId: current?.id } });
			return;
		}
		const kind =
			label === "Voiceover"
				? "Voice"
				: label === "Storyboard"
					? "Storyboard"
					: "Script";
		const output = current?.outputs.find((o) => o.kind === kind);
		const asset = data.assets.find(
			(a) => a.kind === kind && (!current || a.chatId === current.id),
		);
		if (current && output) openDocument(fromOutput(data, current, output));
		else if (asset) openDocument(fromAsset(asset));
		else
			openDocument({
				key: crypto.randomUUID(),
				title: label,
				kind,
				chatId: current?.id,
				content: "",
				temporary,
			});
	}
	return (
		<section className="workspace" aria-label="Side workspace">
			<header data-tauri-drag-region="">
				{toggle && (
					<Tool
						className="reopen"
						icon="PanelLeft"
						label="Show sidebar"
						onClick={toggle}
					/>
				)}
				<div className="tabs">
					{tabs.map((tab) => (
						<div
							className={tab.id === active ? "tab bar active" : "tab bar"}
							key={tab.id}
						>
							{tab.id === active && (
								<Tool icon="Plus" label="New tab" onClick={() => add()} />
							)}
							<button
								type="button"
								aria-pressed={tab.id === active}
								onClick={() => setActive(tab.id)}
							>
								<span className="truncate">
									{tab.side
										? "Side chat"
										: tab.doc?.title || tab.query || "New tab"}
								</span>
							</button>
							<Tool
								icon="X"
								label="Close tab"
								size={12}
								onClick={() => remove(tab.id)}
							/>
						</div>
					))}
				</div>
				<div className="spacer" data-tauri-drag-region="" />
				{!overlay && (
					<Tool
						icon={maximized ? "Minimize2" : "Maximize2"}
						label={maximized ? "Restore workspace" : "Maximize workspace"}
						onClick={maximize}
					/>
				)}
				<Tool
					icon="PanelRight"
					label="Close workspace"
					aria-pressed="true"
					onClick={close}
				/>
			</header>
			{doc ? (
				<Editor key={active} doc={doc} change={(doc) => update({ doc })} />
			) : side ? (
				<SideChat thread={side} change={(side) => update({ side })} />
			) : (
				<div className="workspace-content">
					<div className="launch">
						<div className="search">
							<Icon name="Search" />
							<input
								type="search"
								aria-label={placeholder}
								placeholder={placeholder}
								value={query}
								onChange={(e) => update({ query: e.target.value })}
								onKeyDown={(e) => {
									if (e.key === "Enter" && !e.nativeEvent.isComposing) {
										e.preventDefault();
										importVideo();
									}
								}}
							/>
						</div>
						{term ? (
							<div className="results">
								{link && (
									<button className="file" type="button" onClick={importVideo}>
										<Icon name="SquarePlay" />
										Add video
									</button>
								)}
								{assets.map((asset) => (
									<button
										type="button"
										key={asset.id}
										className="file"
										onClick={() =>
											asset.kind === "Transcript"
												? preview(asset.id)
												: openDocument(fromAsset(asset))
										}
									>
										<Icon name="Layers2" />
										<span className="truncate">{asset.title}</span>
										<span className="type">
											{asset.kind} · v{asset.version}
										</span>
									</button>
								))}
								{matches.map(({ owner, output }) => (
									<FileRow
										key={owner.id + output.id}
										output={output}
										preview={() =>
											openDocument(fromOutput(data, owner, output))
										}
									/>
								))}
								{!link && !assets.length && !matches.length && (
									<p>No matching files</p>
								)}
							</div>
						) : (
							<>
								<div className="bar">
									Open
									<div className="spacer" />
									<Tool
										icon="MoreHorizontal"
										label="More shortcuts"
										onClick={unavailable}
									/>
								</div>
								<div className="tiles">
									{labels.map((label) => (
										<button
											type="button"
											key={label}
											onClick={() => launch(label)}
										>
											<Icon name={shortcuts[label]} />
											{label}
											{label === "Canvas" && <span className="dot" />}
										</button>
									))}
								</div>
							</>
						)}
					</div>
				</div>
			)}
		</section>
	);
}
