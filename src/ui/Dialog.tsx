import { type ReactNode, useLayoutEffect, useRef } from "react";
import { Tool } from "./Icon";
export function Dialog({
	title,
	close,
	children,
}: {
	title: string;
	close: () => void;
	children: ReactNode;
}) {
	const ref = useRef<HTMLDialogElement>(null);
	useLayoutEffect(() => {
		const el = ref.current;
		el?.showModal();
		el?.querySelector("input")?.focus();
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
					<h2>{title}</h2>
					<div className="spacer" />
					<Tool icon="X" label="Close" onClick={close} />
				</div>
				{children}
			</div>
		</dialog>
	);
}
