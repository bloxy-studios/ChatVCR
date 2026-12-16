import { useRef, useState } from "react";
import { Tool, Icon } from "../ui/Icon";
import { Home, Modes, Composer } from "../features/chat/Home";
import { History, type Positions } from "../features/chat/History";
import { TasksButton } from "../features/workspace/Tasks";
import { Menu } from "../ui/Float";
import type { useChat } from "../features/chat/useChat";
import type { useWorkspace } from "./useWorkspace";
import type { Workspace } from "../data/model";
import type { Repository } from "../data/repository";

interface Props {
	store: ReturnType<typeof useWorkspace> & {
		data: Workspace;
		client: Repository;
	};
	conversation: ReturnType<typeof useChat>;
	hidden: boolean;
	toggle: () => void;
	split: boolean;
	open: () => void;
}
export function ReadingPane({
	store,
	conversation,
	hidden,
	toggle,
	split,
	open,
}: Props) {
	const { temporary, setTemporary, data } = store;
	const { id, thread, chat, messages, failed, retry, composer } = conversation;
	const positions = useRef<Positions>(new Map());
	const { work, toggle: toggleMode } = composer;
	const [projectMenu, setProjectMenu] = useState<HTMLElement>();
	const notify = (text: string) => store.notify({ text });
	const homeProps = {
		...composer,
		work,
		projects: (anchor: HTMLElement) => setProjectMenu(anchor),
	};
	return (
		<main>
			<header className={thread ? "thread" : ""} data-tauri-drag-region="">
				{hidden && (
					<Tool
						className="reopen"
						icon="PanelLeft"
						label="Show sidebar"
						onClick={toggle}
					/>
				)}
				{thread ? (
					<button
						type="button"
						className="title"
						title={chat?.title}
						onClick={() => notify("Not available in this preview")}
					>
						<span className="truncate">
							{temporary ? "Temporary chat" : chat?.title}
						</span>
						<Icon name="ChevronDown" size={12} />
					</button>
				) : (
					<Modes work={work} toggle={toggleMode} />
				)}
				<div className="spacer" data-tauri-drag-region="" />
				{thread ? (
					<>
						<Tool icon="Upload" label="Share" />
						<TasksButton
							key={id}
							chat={chat}
							comparison={messages?.find((m) => m.comparison)?.comparison}
							notify={notify}
						/>
					</>
				) : (
					<Tool
						icon="HatGlasses"
						label="Temporary chat"
						aria-pressed={temporary}
						onClick={() => setTemporary(!temporary)}
					/>
				)}
				{!split && (
					<Tool icon="PanelRight" label="Open workspace" onClick={open} />
				)}
			</header>
			{temporary && !thread && <div className="private">Temporary chat</div>}
			{thread ? (
				<>
					{failed ? (
						<div className="loading">
							<button type="button" onClick={retry}>
								Retry loading chat
							</button>
						</div>
					) : messages ? (
						<History
							key={id}
							id={id}
							messages={messages}
							pending={composer.pending}
							positions={positions.current}
							notify={notify}
						/>
					) : (
						<div className="loading">Loading…</div>
					)}
					<div className="thread-input">
						<Composer {...composer} work={work} thread />
					</div>
				</>
			) : (
				<Home {...homeProps} />
			)}
			{projectMenu && (
				<Menu
					anchor={projectMenu}
					dock="below"
					width={185}
					close={() => setProjectMenu(undefined)}
					items={[
						{
							icon: "Folder",
							label: "No project",
							select: () => composer.choose(undefined),
						},
						...data.projects.map((p) => ({
							label: p.name,
							icon: "Folder" as const,
							checked: composer.project === p.name,
							select: () => composer.choose(p.id),
						})),
					]}
				/>
			)}
		</main>
	);
}
