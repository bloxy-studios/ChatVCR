import { useState } from "react";
import { Tool, Icon } from "../../ui/Icon";
import type { IconName } from "../../ui/icons";
import { FileRow } from "./Tasks";
import type { Output } from "../../data/model";
import "./panel.css";

const shortcuts: Record<string, IconName> = {
	"Side chat": "MessagePlus",
	Page: "FileText",
	Slides: "GalleryVerticalEnd",
	"OpenAI Dev…": "Terminal",
	Canvas: "GridSquares",
};
interface Props {
	open: boolean;
	close: () => void;
	maximize: () => void;
	maximized: boolean;
	chat: boolean;
	toggle?: () => void;
	outputs: Output[];
	notify: (text: string) => void;
	overlay: boolean;
}
export function Panel({
	open,
	close,
	maximize,
	maximized,
	chat,
	outputs,
	toggle,
	notify,
	overlay,
}: Props) {
	const [tabs, setTabs] = useState([{ id: 0, query: "" }]);
	const [active, setActive] = useState(0);
	if (!open) return null;
	const query = tabs.find((tab) => tab.id === active)?.query ?? "";
	const matches = outputs.filter((file) =>
		file.name.toLowerCase().includes(query.trim().toLowerCase()),
	);
	function add() {
		const id = tabs[tabs.length - 1].id + 1;
		setTabs([...tabs, { id, query: "" }]);
		setActive(id);
		requestAnimationFrame(() =>
			document
				.querySelector<HTMLElement>(".tab.active")
				?.scrollIntoView({ inline: "nearest" }),
		);
	}
	function remove(id: number) {
		const rest = tabs.filter((t) => t.id !== id);
		if (!rest.length) {
			setTabs([{ id: 0, query: "" }]);
			setActive(0);
			close();
			return;
		}
		setTabs(rest);
		if (active === id) setActive(rest[rest.length - 1].id);
	}
	const labels = chat
		? ["Side chat", "Page", "Slides", "Canvas"]
		: ["Page", "Slides", "OpenAI Dev…", "Canvas"];
	const unavailable = () => notify("Not available in this preview");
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
							className={`tab bar${tab.id === active ? " active" : ""}`}
							key={tab.id}
						>
							{tab.id === active && (
								<Tool icon="Plus" label="New tab" onClick={add} />
							)}
							<button
								type="button"
								aria-pressed={tab.id === active}
								onClick={() => setActive(tab.id)}
							>
								<span className="truncate">{tab.query || "New tab"}</span>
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
			<div className="workspace-content">
				<div className="launch">
					<div className="search">
						<Icon name="Search" />
						<input
							type="search"
							aria-label="Search files or enter a URL"
							placeholder="Search files or enter a URL"
							value={query}
							onChange={(e) =>
								setTabs(
									tabs.map((tab) =>
										tab.id === active ? { ...tab, query: e.target.value } : tab,
									),
								)
							}
						/>
					</div>
					{query.trim() ? (
						<div className="results">
							{matches.length ? (
								matches.map((output) => (
									<FileRow
										key={output.id}
										output={output}
										preview={() => notify(`Example file · ${output.name}`)}
									/>
								))
							) : (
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
									<button type="button" key={label} onClick={unavailable}>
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
		</section>
	);
}
