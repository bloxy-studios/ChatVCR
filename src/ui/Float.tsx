import {
	useLayoutEffect,
	useRef,
	useState,
	type ReactNode,
	type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import type { IconName } from "./icons";
import { Icon } from "./Icon";
import "./float.css";
type Dock = "up" | "right" | "below" | "tasks" | "child";
interface LayerProps {
	anchor: HTMLElement;
	dock: Dock;
	close: () => void;
	children: ReactNode;
	className?: string;
	width: number;
}
export function Float({
	anchor,
	dock,
	close,
	children,
	className = "",
	width,
}: LayerProps) {
	const ref = useRef<HTMLDivElement>(null);
	const latest = useRef(close);
	latest.current = close;
	useLayoutEffect(() => {
		const box = ref.current;
		if (!box) return;
		function reposition() {
			if (!box || !anchor.isConnected || !anchor.getClientRects().length) {
				latest.current();
				return;
			}
			// Align chat menus to the row while keeping focus and dismissal on More.
			const origin =
				dock === "right" ? (anchor.closest(".row") ?? anchor) : anchor;
			const rect = origin.getBoundingClientRect();
			const list = anchor.closest("nav");
			if (list) {
				const bounds = list.getBoundingClientRect();
				if (rect.bottom <= bounds.top || rect.top >= bounds.bottom) {
					latest.current();
					return;
				}
			}
			const right = dock === "right" || dock === "child";
			const { offsetWidth: w, offsetHeight: h } = box;
			let x = rect.left;
			let y = rect.bottom + 4;
			if (right) {
				x = rect.right + (dock === "child" ? 4 : 3);
				y = rect.top - (dock === "child" ? 6 : 1);
				if (x + w > innerWidth - 6) x = rect.left - w;
				if (dock === "child" && x < 6) x = innerWidth - w - 6;
			} else if (dock === "up") y = rect.top - h - 4;
			else if (dock === "tasks") {
				const panel = anchor.closest("main")?.getBoundingClientRect();
				if (panel) x = panel.right - w - 10;
				y = rect.bottom + 12;
			} else if (y + h > innerHeight - 6) y = rect.top - h - 4;
			box.style.left = `${Math.max(6, Math.min(x, innerWidth - w - 6))}px`;
			box.style.top = `${Math.max(6, Math.min(y, innerHeight - h - 6))}px`;
		}
		reposition();
		if (dock === "tasks")
			box
				.querySelector<HTMLElement>("button:enabled")
				?.focus({ preventScroll: true });
		const observer = new ResizeObserver(reposition);
		observer.observe(box);
		const dismiss = (event: Event) => {
			if (document.querySelector("dialog[open]")) return;
			if (
				event.target instanceof Node &&
				(box.contains(event.target) || anchor.contains(event.target))
			)
				return;
			latest.current();
		};
		const key = (e: globalThis.KeyboardEvent) => {
			if (e.key === "Escape" && !document.querySelector("dialog[open]")) {
				e.preventDefault();
				latest.current();
				anchor.focus({ preventScroll: true });
			}
		};
		if (dock !== "child") {
			document.addEventListener("pointerdown", dismiss, true);
			document.addEventListener("keydown", key);
		}
		window.addEventListener("resize", reposition);
		document.addEventListener("scroll", reposition, true);
		return () => {
			observer.disconnect();
			document.removeEventListener("pointerdown", dismiss, true);
			document.removeEventListener("keydown", key);
			window.removeEventListener("resize", reposition);
			document.removeEventListener("scroll", reposition, true);
		};
	}, [anchor, dock]);
	const layer = (
		<div ref={ref} className={`float ${className}`} style={{ width }}>
			{children}
		</div>
	);
	return dock === "child" ? layer : createPortal(layer, document.body);
}
export interface Item {
	id?: string;
	label: string;
	icon: IconName;
	checked?: boolean;
	select?: () => void;
	items?: Item[];
	divider?: boolean;
	hint?: string;
}
interface MenuProps extends Omit<LayerProps, "children"> {
	items: Item[];
	heading?: ReactNode;
	initial?: string;
	focus?: boolean;
}
export function Menu({
	items,
	heading,
	initial,
	focus = true,
	...props
}: MenuProps) {
	const ref = useRef<HTMLDivElement>(null);
	const [sub, setSub] = useState<{
		anchor: HTMLElement;
		label: string;
		focus: boolean;
	}>();
	const selected = items.find((item) => item.label === sub?.label);
	useLayoutEffect(() => {
		const first = ref.current?.querySelector<HTMLElement>("button");
		if (focus) first?.focus({ preventScroll: true });
		if (initial) {
			const anchor = Array.from(
				ref.current?.querySelectorAll("button") ?? [],
			).find((b) => b.textContent === initial);
			if (anchor) setSub({ anchor, label: initial, focus: true });
		}
	}, [focus, initial]);
	function key(e: KeyboardEvent<HTMLDivElement>) {
		const buttons = Array.from(
			e.currentTarget.querySelectorAll<HTMLButtonElement>(":scope > button"),
		);
		const index =
			e.target instanceof HTMLButtonElement ? buttons.indexOf(e.target) : -1;
		if (e.key === "ArrowDown" || e.key === "ArrowUp") {
			e.preventDefault();
			e.stopPropagation();
			buttons[
				(index + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) %
					buttons.length
			]?.focus();
			setSub(undefined);
		} else if (e.key === "ArrowRight" && items[index]?.items) {
			e.stopPropagation();
			e.preventDefault();
			setSub({
				anchor: buttons[index],
				label: items[index].label,
				focus: true,
			});
		} else if (
			(e.key === "ArrowLeft" || e.key === "Escape") &&
			props.dock === "child"
		) {
			e.stopPropagation();
			e.preventDefault();
			props.close();
			props.anchor.focus();
		} else if (e.key === "Tab") props.close();
	}
	return (
		<Float {...props}>
			<div role="menu" ref={ref} onKeyDown={key}>
				{heading && (
					<>
						<div className="menu-heading">{heading}</div>
						<hr />
					</>
				)}
				{items.map((item) => (
					<button
						type="button"
						key={item.id ?? item.label}
						className={`menu-row${item.divider ? " divider" : ""}`}
						{...(item.checked === undefined
							? { role: "menuitem" }
							: { role: "menuitemcheckbox", "aria-checked": item.checked })}
						aria-expanded={item.items ? selected === item : undefined}
						onMouseEnter={(e) =>
							setSub(
								item.items
									? { label: item.label, anchor: e.currentTarget, focus: false }
									: undefined,
							)
						}
						onClick={(e) => {
							if (item.items) {
								setSub({
									label: item.label,
									anchor: e.currentTarget,
									focus: true,
								});
								return;
							}
							props.close();
							props.anchor.focus({ preventScroll: true });
							item.select?.();
						}}
					>
						<Icon name={item.icon} />
						<span className="truncate">{item.label}</span>
						{item.hint && <span className="hint">{item.hint}</span>}
						{item.items ? (
							<Icon name="ChevronRight" size={14} />
						) : item.checked ? (
							<Icon name="Check" size={15} />
						) : null}
					</button>
				))}
				{sub && selected?.items && (
					<Menu
						key={sub.label}
						anchor={sub.anchor}
						dock="child"
						width={
							sub.label === "Move to section"
								? 232
								: sub.label === "Filter by"
									? 202
									: 182
						}
						close={() => {
							setSub(undefined);
							sub.anchor.focus({ preventScroll: true });
						}}
						items={selected.items.map((item) => ({
							...item,
							select: () => {
								props.close();
								props.anchor.focus({ preventScroll: true });
								item.select?.();
							},
						}))}
						focus={sub.focus}
						className={props.className}
					/>
				)}
			</div>
		</Float>
	);
}
