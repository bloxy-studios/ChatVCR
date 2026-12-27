import { useState, useEffect } from "react";
import { Menu, type Item } from "../../../ui/Float";
import { Icon, Tool } from "../../../ui/Icon";
import type { Action, BlockRef } from "../../../data/reply/actions";

export type Dispatch = (action: Action) => Promise<string | undefined>;

export function More({
	label,
	items,
	className,
}: {
	label: string;
	items: Item[];
	className?: string;
}) {
	const [anchor, setAnchor] = useState<HTMLElement>();
	return (
		<>
			<Tool
				icon="MoreHorizontal"
				className={className}
				label={label}
				aria-haspopup="menu"
				aria-expanded={!!anchor}
				onClick={(event) => setAnchor(anchor ? undefined : event.currentTarget)}
			/>
			{anchor && (
				<Menu
					dock="below"
					width={203}
					anchor={anchor}
					items={items}
					close={() => setAnchor(undefined)}
				/>
			)}
		</>
	);
}

interface CopyProps {
	dispatch: Dispatch;
	target?: BlockRef;
	label: string;
	showText?: boolean;
}
export function Copy({ dispatch, target, label, showText }: CopyProps) {
	const [copied, setCopied] = useState(false);
	useEffect(() => {
		if (!copied) return;
		const timer = setTimeout(() => setCopied(false), 1700);
		return () => clearTimeout(timer);
	}, [copied]);
	const text = copied ? "Copied" : label;
	async function copy() {
		const result = await dispatch({ name: "copy", ...target });
		setCopied(result === "Copied");
	}
	return (
		<button
			type="button"
			className={showText ? "reply-command" : "tool"}
			title={text}
			aria-label={text}
			onClick={copy}
		>
			<Icon name={copied ? "Check" : "Copy"} />
			{showText && <span>{copied ? "Copied" : "Copy"}</span>}
		</button>
	);
}
