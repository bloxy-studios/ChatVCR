import { isTauri } from "@tauri-apps/api/core";
import { Panel } from "./features/workspace/Panel";
import { useMedia } from "./app/useMedia";
import { useState } from "react";
import { Tool, Icon } from "./ui/Icon";
import { ReadingPane } from "./app/ReadingPane";
import { Sidebar } from "./features/sidebar/Sidebar";
import { useWorkspace } from "./app/useWorkspace";

export default function App() {
	const store = useWorkspace();
	const { data, notice, notify, client } = store;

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
	return (
		<div
			className={`shell${hidden ? " hidden-rail" : ""}${split ? " split" : ""}${full ? " maximized" : ""}`}
		>
			{import.meta.env.DEV && !isTauri() && (
				<span className="lights" aria-hidden="true" />
			)}
			<Sidebar
				{...store}
				data={data}
				go={(id) => {
					store.go(id);
					show(false);
					if (narrow) close();
				}}
				toggle={toggle}
				unavailable={unavailable}
			/>
			<ReadingPane
				store={{ ...store, data, client }}
				hidden={hidden}
				toggle={toggle}
				split={split}
				open={() => setSplit(true)}
			/>
			<Panel
				open={split}
				close={close}
				maximized={maximized}
				maximize={() => maximize(!maximized)}
				chat={!!store.active || store.local.length > 0}
				toggle={hidden && full ? toggle : undefined}
				outputs={split ? data.chats.flatMap((c) => c.outputs) : []}
				notify={(text) => notify({ text })}
				overlay={overlay}
			/>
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
	);
}
