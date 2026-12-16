import { type MouseEvent, type ReactNode, useState, useRef } from "react";
import {
	type Chat,
	type Workspace,
	type View,
	sectionError,
	visibleChats,
} from "../../data/model";
import type { Change } from "../../data/repository";
import { Icon, Tool } from "../../ui/Icon";
import { Dialog } from "../../ui/Dialog";
import { Menu } from "../../ui/Float";
import { account, actions, preferences } from "./menus";
import "./sidebar.css";

interface Props {
	data: Workspace;
	active: string;
	view?: View;
	browse: (view: View) => void;
	go: (id: string) => void;
	mutate: (change: Change) => Promise<boolean>;
	toggle: () => void;
	back?: () => void;
	forward?: () => void;
	unavailable: () => void;
	move: (chat: Chat, to: string) => void;
	expanded: Record<string, boolean>;
	expand: (id: string, value: boolean) => void;
}
interface Popup {
	anchor: HTMLElement;
	kind: "account" | "preferences" | "row";
	trigger?: string;
	chat?: Chat;
	resume?: boolean;
}
function SectionForm({
	data,
	save,
	close,
}: {
	data: Workspace;
	save: (name: string) => Promise<boolean>;
	close: () => void;
}) {
	const [name, setName] = useState("");
	const [busy, setBusy] = useState(false);
	const [failed, setFailed] = useState(false);
	const input = useRef<HTMLInputElement>(null);
	const error = sectionError(name, data.sections);
	return (
		<Dialog title="New section" close={close}>
			<form
				onSubmit={async (e) => {
					e.preventDefault();
					if (busy || error) return;
					setBusy(true);
					setFailed(!(await save(name.trim())));
					setBusy(false);
				}}
			>
				<input
					ref={input}
					placeholder="Section name"
					aria-label="Section name"
					value={name}
					onChange={(e) => setName(e.target.value)}
					onKeyDown={(e) => {
						if (e.key === "Enter" && e.nativeEvent.isComposing)
							e.preventDefault();
					}}
				/>
				{error && name.trim() ? (
					<p role="alert">{error}</p>
				) : (
					failed && <p role="alert">Couldn’t save section. Please try again.</p>
				)}
				<div className="chips bar">
					{["Video ideas", "Research", "Drafts"].map((n) => (
						<button
							type="button"
							key={n}
							onClick={() => {
								setName(n);
								input.current?.focus();
							}}
						>
							{n}
						</button>
					))}
				</div>
				<div className="buttons bar">
					<button type="button" onClick={close}>
						Cancel
					</button>
					<button type="submit" disabled={!!error || busy}>
						Create
					</button>
				</div>
			</form>
		</Dialog>
	);
}
export function Sidebar(props: Props) {
	const {
		data,
		go,
		active,
		mutate,
		toggle,
		expanded,
		expand,
		unavailable,
		move,
	} = props;
	const [menu, setMenu] = useState<Popup>();
	const [dialog, setDialog] = useState<"search" | "new" | Popup>();
	const [query, setQuery] = useState("");
	const searchTerm = query.trim().toLowerCase();
	const [project, setProject] = useState("");
	const close = () => setMenu(undefined);
	const open = (next: Popup) =>
		setMenu(menu?.anchor === next.anchor ? undefined : next);
	const hidden = data.preferences.hidden;
	const preferenceTrigger = (trigger: string) => ({
		"aria-haspopup": "menu" as const,
		"aria-expanded": menu?.kind === "preferences" && menu.trigger === trigger,
		onClick: (e: MouseEvent<HTMLButtonElement>) =>
			open({ anchor: e.currentTarget, kind: "preferences", trigger }),
	});
	const search = (id = "") => {
		setProject(id);
		setQuery("");
		setDialog("search");
	};
	function group(id: string, title: string, content: ReactNode) {
		const show = expanded[id] ?? id !== "recents";
		const recents = id === "recents";
		const projects = id === "projects";
		return (
			<section
				key={id}
				className={
					id.startsWith("s-")
						? "group custom"
						: recents
							? "group"
							: "group fixed"
				}
			>
				<div className="row group-head">
					<button
						type="button"
						aria-expanded={show}
						onClick={() => expand(id, !show)}
					>
						<span className="truncate">{title}</span>
						<Icon name={show ? "ChevronDown" : "ChevronRight"} size={14} />
					</button>
					{(recents || projects) && (
						<div className="quick">
							<Tool
								label={`${title} preferences`}
								icon="Sliders2Horizontal"
								{...preferenceTrigger(id)}
							/>
							<Tool
								label={recents ? "Compose" : "Add project"}
								icon={recents ? "SquarePen" : "Plus"}
								onClick={recents ? () => go("") : unavailable}
							/>
						</div>
					)}
				</div>
				{show && content}
			</section>
		);
	}
	function rows(chats: Chat[]) {
		if (!chats.length) return <p className="empty">No chats yet</p>;
		return chats.map((chat, index) => {
			const pinned = chat.placement === "pinned";
			const manual = data.preferences.sort === "Manual order";
			const reorder = (other?: Chat) => {
				if (other) void mutate({ kind: "swap", id: chat.id, other: other.id });
			};
			return (
				<div
					key={chat.id}
					className={`row chat-row${active === chat.id || menu?.chat?.id === chat.id ? " active" : ""}`}
					data-chat={chat.id}
				>
					<button
						type="button"
						className="chat-title"
						title={chat.title}
						aria-current={active === chat.id}
						onClick={() => go(chat.id)}
						onKeyDown={(e) => {
							if (
								manual &&
								e.altKey &&
								["ArrowDown", "ArrowUp"].includes(e.key)
							) {
								e.preventDefault();
								reorder(chats[index + (e.key === "ArrowDown" ? 1 : -1)]);
							}
						}}
					>
						<span className="truncate">{chat.title}</span>
					</button>
					<div className="quick">
						{manual && (
							<>
								<Tool
									label="Move up"
									icon="ChevronDown"
									className="up"
									disabled={!index}
									onClick={() => reorder(chats[index - 1])}
								/>
								<Tool
									label="Move down"
									icon="ChevronDown"
									disabled={index === chats.length - 1}
									onClick={() => reorder(chats[index + 1])}
								/>
							</>
						)}
						<Tool
							label={pinned ? "Unpin" : "Pin"}
							icon={pinned ? "PinOff" : "Pin"}
							onClick={() => move(chat, pinned ? "recents" : "pinned")}
						/>
						<Tool
							label="Archive"
							icon="Archive"
							onClick={() => move(chat, "archived")}
						/>
						<Tool
							label="More options"
							icon="MoreHorizontal"
							aria-haspopup="menu"
							aria-expanded={menu?.chat?.id === chat.id}
							onClick={(e) =>
								open({ kind: "row", anchor: e.currentTarget, chat })
							}
						/>
					</div>
				</div>
			);
		});
	}
	const recent = visibleChats(data, "recents");
	const by = data.preferences.group;
	const groupLabel = (c: Chat) =>
		by === "By channel"
			? (data.channels.find(
					(channel) => channel.linked && channel.id === c.channelId,
				)?.title ?? "No channel")
			: by === "By project"
				? data.projects.find((p) => p.id === c.project)?.name
				: undefined;
	const extra = Array.from(new Set(recent.map(groupLabel))).filter(Boolean);
	const chat = menu?.chat;
	return (
		<aside>
			<div className="window bar" data-tauri-drag-region="">
				<Tool icon="PanelLeft" label="Hide sidebar" onClick={toggle} />
				<div className="spacer" data-tauri-drag-region="" />
				<Tool
					icon="ChevronLeft"
					label="Back"
					disabled={!props.back}
					onClick={props.back}
				/>
				<Tool
					icon="ChevronRight"
					label="Forward"
					disabled={!props.forward}
					onClick={props.forward}
				/>
			</div>
			<div className="bar brand">
				<button type="button" {...preferenceTrigger("brand")}>
					<b>ChatVCR</b>
					<Icon name="ChevronDown" size={14} />
				</button>
				<div className="spacer" />
				<Tool
					icon="ListFilter"
					label="Filter"
					{...preferenceTrigger("filter")}
				/>
				<Tool icon="Search" label="Search" onClick={() => search()} />
			</div>
			<nav>
				{(
					[
						"SquarePen",
						"SquarePlay",
						"Layers2",
						"PlugCircle",
						"GridSquares",
					] as const
				).map((icon, i) => {
					const name = (
						["New chat", "Channels", "Library", "Plugins", "More"] as const
					)[i];
					const selected = props.view ? name === props.view : !i && !active;
					return (
						<button
							type="button"
							key={icon}
							className={selected ? "row active" : "row"}
							aria-current={selected ? "page" : undefined}
							onClick={() => {
								if (name === "New chat") go("");
								else if (name === "Channels" || name === "Library")
									props.browse(name);
								else unavailable();
							}}
						>
							<Icon name={icon} />
							{name}
						</button>
					);
				})}
				{!hidden.includes("Pinned") &&
					group("pinned", "Pinned", rows(visibleChats(data, "pinned")))}
				{!hidden.includes("Projects") &&
					group(
						"projects",
						"Projects",
						data.projects.length ? (
							data.projects.map((p, i) => (
								<button
									type="button"
									key={p.id}
									className="row"
									onClick={() => search(p.id)}
								>
									{i === 0 ? (
										<span className="project-mark">
											<Icon name="Notebook" />
										</span>
									) : (
										<Icon
											name={p.name === "Locked chats" ? "Lock" : "Folder"}
										/>
									)}
									{p.name}
								</button>
							))
						) : (
							<p className="empty">No projects yet</p>
						),
					)}
				{data.sections.map((s) =>
					group(s.id, s.name, rows(visibleChats(data, s.id))),
				)}
				{group(
					"recents",
					"Recents",
					<>
						{(!extra.length || recent.some((c) => !groupLabel(c))) &&
							rows(recent.filter((c) => !groupLabel(c)))}
						{extra.map((label) => (
							<section key={label}>
								<p className="empty">{label}</p>
								{rows(recent.filter((c) => groupLabel(c) === label))}
							</section>
						))}
					</>,
				)}
			</nav>
			<div className="account">
				<div className="bar">
					<button
						type="button"
						className="account-name"
						aria-haspopup="menu"
						aria-expanded={menu?.kind === "account"}
						onClick={(e) => open({ kind: "account", anchor: e.currentTarget })}
					>
						<span className="initial" aria-hidden="true">
							{data.name[0]}
						</span>
						{data.name}
					</button>
					<div className="status" title="Workspace status">
						<Icon name="CircleDashed" size={26} />
						<Icon name="Diamond" size={10} />
					</div>
				</div>
				<button type="button" className="invite" onClick={unavailable}>
					<Icon name="UsersPlus" />
					Invite team members
				</button>
			</div>
			{menu?.kind === "account" && (
				<Menu
					anchor={menu.anchor}
					dock="up"
					width={246}
					className="account-menu"
					close={close}
					heading={
						<div className="bar">
							<span className="business">
								<Icon name="Gem" />
							</span>
							<div>
								{data.name}
								<p>{data.tier}</p>
							</div>
						</div>
					}
					items={account.map((item) => ({ ...item, select: unavailable }))}
				/>
			)}
			{menu?.kind === "preferences" && (
				<Menu
					anchor={menu.anchor}
					dock="below"
					width={182}
					className="preferences"
					close={close}
					items={preferences(
						data.preferences,
						(value) => void mutate({ kind: "preferences", value }),
						() => setDialog("new"),
					)}
				/>
			)}
			{chat && menu && (
				<Menu
					anchor={menu.anchor}
					dock="right"
					width={208}
					close={close}
					className="actions"
					heading={chat.title}
					initial={menu.resume ? "Move to section" : undefined}
					items={actions(
						chat,
						data.sections,
						(to) => move(chat, to),
						() => setDialog(menu),
					)}
				/>
			)}
			{dialog && dialog !== "search" && (
				<SectionForm
					data={data}
					close={() => setDialog(undefined)}
					save={async (name) => {
						const id = `s-${crypto.randomUUID()}`;
						if (!(await mutate({ kind: "section", name, id }))) return false;
						expand(id, true);
						setDialog(undefined);
						if (dialog !== "new") setMenu({ ...dialog, resume: true });
						else
							requestAnimationFrame(() =>
								document
									.querySelectorAll<HTMLElement>(".group-head > button")
									.forEach((el) => {
										if (el.textContent === name)
											el.scrollIntoView({ block: "nearest" });
									}),
							);
						return true;
					}}
				/>
			)}
			{dialog === "search" && (
				<Dialog
					title={
						data.projects.find((p) => p.id === project)?.name ?? "Search chats"
					}
					close={() => setDialog(undefined)}
				>
					<input
						type="search"
						placeholder="Search chats"
						value={query}
						onChange={(e) => setQuery(e.target.value)}
					/>
					<div className="results">
						{data.chats
							.filter(
								(c) =>
									(c.placement !== "archived" || searchTerm !== "") &&
									(!project || c.project === project) &&
									c.title.toLowerCase().includes(searchTerm),
							)
							.map((c) => (
								<div className="bar" key={c.id}>
									<button
										type="button"
										className="row"
										onClick={() => {
											setDialog(undefined);
											go(c.id);
										}}
									>
										<span className="truncate">{c.title}</span>
										{c.placement === "archived" && <small>Archived</small>}
									</button>
									{c.placement === "archived" && (
										<Tool
											label={`Restore ${c.title} to Recents`}
											icon="History"
											onClick={() => {
												setDialog(undefined);
												move(c, "recents");
											}}
										/>
									)}
								</div>
							))}
					</div>
				</Dialog>
			)}
		</aside>
	);
}
