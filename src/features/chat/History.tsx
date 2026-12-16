import { useLayoutEffect, useRef, useState } from "react";
import type { Message } from "../../data/model";
import { Tool } from "../../ui/Icon";
import { Entry } from "./Message";
interface Anchor {
	message?: string;
	offset: number;
	bottom: boolean;
}
export type Positions = Map<string, Anchor>;
interface Props {
	id: string;
	messages: Message[];
	positions: Positions;
	notify: (message: string) => void;
	pending: boolean;
}
export function History({ id, messages, positions, notify, pending }: Props) {
	const ref = useRef<HTMLDivElement>(null);
	const [jump, setJump] = useState(false);
	const count = messages.length;
	useLayoutEffect(() => {
		const view = ref.current;
		if (!view) return;
		// WebKit can scroll a previously hidden pane before its resize callback.
		// Keep the last visible anchor until the pane has been restored.
		let visible = false;
		function remember() {
			if (!view || !visible || !view.clientHeight) return;
			const bottom =
				view.scrollHeight - view.scrollTop - view.clientHeight < 32;
			const top = view.getBoundingClientRect().top;
			const row = Array.from(
				view.querySelectorAll<HTMLElement>("[data-message]"),
			).find((el) => el.getBoundingClientRect().bottom > top);
			positions.set(id, {
				message: row?.dataset.message,
				offset: (row?.getBoundingClientRect().top ?? top) - top,
				bottom,
			});
			setJump(!bottom);
		}
		function restore() {
			if (!view) return;
			visible = view.clientHeight > 0;
			if (!visible) return;
			const anchor = positions.get(id);
			if (!anchor || anchor.bottom) view.scrollTop = view.scrollHeight;
			else {
				const row = Array.from(
					view.querySelectorAll<HTMLElement>("[data-message]"),
				).find((el) => el.dataset.message === anchor.message);
				if (row)
					view.scrollTop +=
						row.getBoundingClientRect().top -
						view.getBoundingClientRect().top -
						anchor.offset;
			}
			remember();
		}
		restore();
		const observer = new ResizeObserver(restore);
		observer.observe(view);
		if (view.firstElementChild) observer.observe(view.firstElementChild);
		view.addEventListener("scroll", remember);
		return () => {
			observer.disconnect();
			view.removeEventListener("scroll", remember);
		};
	}, [id, positions]);
	return (
		<>
			<div className="history" ref={ref}>
				<section className="transcript">
					{messages.map((m) => (
						<Entry message={m} notify={notify} key={m.id} />
					))}
					{!count && <p className="detail">No messages yet</p>}
					{pending &&
						!messages.some(
							(message) => message.reply?.status === "streaming",
						) && (
							<p className="detail" role="status">
								Preparing response…
							</p>
						)}
				</section>
			</div>
			{jump && (
				<div className="jump">
					<Tool
						icon="ArrowDown"
						label="Jump to latest"
						onClick={() => {
							const view = ref.current;
							if (view) view.scrollTop = view.scrollHeight;
						}}
					/>
				</div>
			)}
		</>
	);
}
