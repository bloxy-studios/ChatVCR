import { isTauri } from "@tauri-apps/api/core";
import { Panel } from "./features/workspace/Panel";
import { useMedia } from "./app/useMedia";
import { useRef, useState } from "react";
import { Tool, Icon } from "./ui/Icon";
import { ReadingPane } from "./app/ReadingPane";
import { Sidebar } from "./features/sidebar/Sidebar";
import { useChat, type Store } from "./features/chat/useChat";
import {
	CreatorContext,
	useCreator,
	ImportQueue,
} from "./features/library/Creator";
import { Collection } from "./features/library/Collection";
import { CreatorDialog } from "./features/library/Dialogs";
import type { DocumentDraft } from "./features/workspace/document";
import { useWorkspace } from "./app/useWorkspace";

export default function App() {
	const store = useWorkspace();
	const { data, client } = store;
	if (!data || !client)
		return (
			<div className="loading">
				{store.failed ? (
					<>
						<p>Couldn’t open your workspace.</p>
						<button type="button" onClick={store.reload}>
							Retry
						</button>
					</>
				) : (
					"Opening ChatVCR…"
				)}
			</div>
		);
	return <Desktop store={{ ...store, data, client }} />;
}
function Desktop({ store }: { store: Store }) {
	const { data, notice, notify } = store;
	const conversation = useChat(store);
	const panel = useRef<{ open: (doc: DocumentDraft) => void }>(null);
	const [collapsed, hide] = useState(false);
	const [drawer, show] = useState(false);
	const [split, setSplit] = useState(false);
	const [maximized, maximize] = useState(false);
	const narrow = useMedia("(max-width:740px)");
	const hidden = narrow ? !drawer : collapsed;
	const toggle = () => (narrow ? show(!drawer) : hide(!collapsed));
	const small = useMedia("(max-width:989px)");
	const overlay = narrow || (!hidden && small);
	const full = split && (maximized || overlay);
	function close() {
		setSplit(false);
		maximize(false);
	}
	const unavailable = () => notify({ text: "Not available in this preview" });
	const resources = useCreator(
		store,
		conversation,
		(doc) => {
			panel.current?.open(doc);
			setSplit(true);
			maximize(false);
		},
		() => {
			show(false);
			maximize(false);
			if (overlay) close();
		},
	);
	const { view } = resources;
	function navigate(id: string) {
		if (view) resources.close();
		if (id) store.go(id);
		else conversation.newChat();
		show(false);
		if (narrow) close();
	}
	const panelProps = {
		close,
		maximized,
		maximize: () => maximize(!maximized),
		chat: conversation.thread,
		toggle: hidden && full ? toggle : undefined,
		notify: (text: string) => notify({ text }),
		overlay,
	};
	return (
		<CreatorContext.Provider value={resources}>
			<ImportQueue />

			<div
				className={`shell${hidden ? " hidden-rail" : ""}${split ? " split" : ""}${full ? " maximized" : ""}${view ? " browsing" : ""}`}
				onClickCapture={(event) => {
					// WebKit leaves focus on the body after a pointer click. Give
					// native dialogs and menus a control to return focus to.
					if (
						document.activeElement === document.body &&
						event.target instanceof Element
					)
						event.target.closest("button")?.focus({ preventScroll: true });
				}}
			>
				{import.meta.env.DEV && !isTauri() && (
					<span className="lights" aria-hidden="true" />
				)}
				<Sidebar
					{...store}
					data={data}
					active={view ? "" : store.active}
					view={view}
					browse={(next) => {
						resources.browse(next);
						show(false);
					}}
					go={navigate}
					back={view ? resources.close : store.back}
					forward={view ? undefined : store.forward}
					toggle={toggle}
					unavailable={unavailable}
				/>
				{view && <Collection key={view} toggle={hidden ? toggle : undefined} />}
				<ReadingPane
					conversation={conversation}
					store={store}
					hidden={hidden}
					toggle={toggle}
					split={split}
					open={() => setSplit(true)}
				/>
				{/* Retain ordinary tabs, but discard the entire temporary workspace on exit. */}
				<Panel
					{...panelProps}
					ref={store.temporary ? null : panel}
					open={split && !store.temporary}
				/>
				{store.temporary && <Panel {...panelProps} ref={panel} open={split} />}
				<CreatorDialog />
				{notice && (
					<div className="toast" role="status">
						{notice.action === "Undo" && <Icon name="Archive" />}
						{notice.text}
						<span className="spacer" />
						{notice.action && (
							<button
								type="button"
								onClick={() => {
									notify(undefined);
									notice.run?.();
								}}
							>
								{notice.action}
							</button>
						)}
						<Tool icon="X" label="Dismiss" onClick={() => notify(undefined)} />
					</div>
				)}
			</div>
		</CreatorContext.Provider>
	);
}
