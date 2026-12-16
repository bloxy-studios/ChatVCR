import { type ReactNode, useLayoutEffect, useRef } from "react";
import { Tool, Icon } from "./Icon";
import type { IconName } from "./icons";
export function Dialog({
	title,
	icon,
	close,
	children,
}: {
	title: string;
	icon?: IconName;
	close: () => void;
	children: ReactNode;
}) {
	const ref = useRef<HTMLDialogElement>(null);
	useLayoutEffect(() => {
		const el = ref.current;
		el?.showModal();
		el?.querySelector<HTMLElement>("input, textarea")?.focus();
		return () => el?.close();
	}, []);
	return (
		<dialog
			ref={ref}
			aria-label={title}
			onCancel={(e) => {
				e.preventDefault();
				close();
			}}
			onPointerDown={(e) => {
				if (e.target === e.currentTarget) close();
			}}
		>
			<div className="dialog-body">
				<div className="bar">
					{icon ? (
						<span className="asset-type">
							<Icon name={icon} />
							{title}
						</span>
					) : (
						<h2>{title}</h2>
					)}
					<div className="spacer" />
					<Tool icon="X" label="Close" onClick={close} />
				</div>
				{children}
			</div>
		</dialog>
	);
}
