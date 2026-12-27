import { type ReactNode, useState, useEffect } from "react";
import type { Part } from "../../../data/reply/contract";
import type { BlockRef } from "../../../data/reply/actions";
import { tableRows } from "../../../data/reply/serialize";
import { Dialog } from "../../../ui/Dialog";
import { Icon, Tool } from "../../../ui/Icon";
import { type Dispatch, Copy, More } from "./controls";

interface PanelProps {
	target: BlockRef;
	dispatch: Dispatch;
}

function Source({ block }: { block: Part<"code"> }) {
	const { code, language } = block;
	const [painted, setPainted] = useState<{
		code: string;
		language: string;
		nodes: ReactNode;
	}>();
	useEffect(() => {
		if (code.length > 16384 || language === "text") return;
		let current = true;
		import("./highlight")
			.then(({ highlight }) => {
				if (current)
					setPainted({
						code,
						language,
						nodes: highlight(language.toLowerCase(), code),
					});
			})
			.catch(() => {
				/* Plain code is already on screen. */
			});
		return () => {
			current = false;
		};
	}, [code, language]);
	return (
		<code>
			{painted?.code === code && painted.language === language
				? painted.nodes
				: code}
		</code>
	);
}

export function CodePanel({
	block,
	target,
	dispatch,
}: PanelProps & { block: Part<"code"> }) {
	const [open, setOpen] = useState(!block.title);
	const [wrap, setWrap] = useState(false);
	const label = block.language.toUpperCase();
	return (
		<div className="reply-card code-panel">
			<div className="bar">
				<button
					type="button"
					className="code-title"
					aria-expanded={open}
					onClick={() => setOpen(!open)}
				>
					<Icon name="Terminal" />
					{block.title && <strong className="truncate">{block.title}</strong>}
					<span className="truncate">{label}</span>
					<Icon name={open ? "ChevronDown" : "ChevronRight"} size={14} />
				</button>
				<div className="spacer" />
				{open && (
					<button
						type="button"
						className="reply-command"
						aria-pressed={wrap}
						title="Wrap lines"
						onClick={() => setWrap(!wrap)}
					>
						Wrap
					</button>
				)}
				<Copy
					key={target.blockId}
					label="Copy code"
					showText
					dispatch={dispatch}
					target={target}
				/>
				<Tool
					label="Download code"
					className="reply-secondary"
					icon="ArrowDown"
					onClick={() => dispatch({ name: "download", ...target })}
				/>
				<More
					label="Code options"
					className="reply-overflow"
					items={[
						{
							label: "Download code",
							icon: "ArrowDown",
							select: () => dispatch({ name: "download", ...target }),
						},
					]}
				/>
			</div>
			{open && (
				<section
					tabIndex={wrap ? undefined : 0}
					aria-label={`${label} code`}
					className="code-region"
				>
					<pre className={wrap ? "wrapped" : ""}>
						<Source block={block} />
					</pre>
				</section>
			)}
		</div>
	);
}

interface GridProps extends PanelProps {
	block: Part<"shotPlan"> | Part<"table">;
	cells?: ReactNode[][];
	warning?: string;
}

function DataTable({ block, cells }: Pick<GridProps, "block" | "cells">) {
	const plan = block.type === "shotPlan";
	const label = plan ? block.title : "Table";
	const [header, ...rows] = cells ?? tableRows(block);
	const wide = header.length > 3;
	return (
		<section
			aria-label={`${label} data`}
			tabIndex={wide ? 0 : undefined}
			className="reply-grid"
		>
			<table
				className={plan ? "shot-list" : ""}
				aria-label={label}
				style={
					wide ? { minWidth: Math.min(header.length, 100) * 110 } : undefined
				}
			>
				<thead>
					<tr>
						{Array.from(header.entries(), ([index, title]) => (
							<th key={index} scope="col">
								{title}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{Array.from(rows.entries(), ([index, row]) => (
						<tr key={index}>
							{Array.from(row.entries(), ([column, cell]) => (
								<td key={column}>{cell}</td>
							))}
						</tr>
					))}
				</tbody>
			</table>
		</section>
	);
}

export function GridPanel({
	block,
	target,
	dispatch,
	warning,
	cells,
}: GridProps) {
	const [expanded, setExpanded] = useState(false);
	const plan = block.type === "shotPlan" ? block : undefined;
	const label = plan?.title ?? "Table";
	const csv = () => dispatch({ name: "download", ...target });
	const controls = (
		<>
			<Copy
				dispatch={dispatch}
				target={target}
				label={plan ? "Copy shot list" : "Copy table"}
			/>
			{plan ? (
				<button
					className="reply-command"
					type="button"
					aria-label="Download shot list as CSV"
					title="Download shot list as CSV"
					onClick={csv}
				>
					<Icon name="Table" />
					Shot list
				</button>
			) : (
				<Tool icon="ArrowDown" label="Download table as CSV" onClick={csv} />
			)}
		</>
	);
	return (
		<div className="reply-table">
			<div className="bar">
				{plan && <h2>{label}</h2>}
				<div className="spacer" />
				{controls}
				{!plan && (
					<Tool
						icon="Maximize2"
						label="Expand table"
						onClick={() => setExpanded(true)}
					/>
				)}
			</div>
			{plan && (
				<div className="durations" aria-hidden="true">
					{plan.shots.map((s) => (
						<span key={s.startMs} style={{ flexGrow: s.endMs - s.startMs }} />
					))}
				</div>
			)}
			{warning && <p className="detail">{warning}</p>}
			<DataTable block={block} cells={cells} />
			{expanded && (
				<Dialog title="Expanded table" close={() => setExpanded(false)}>
					<div className="expanded-grid">
						<div className="bar">
							<div className="spacer" />
							{controls}
						</div>
						<DataTable block={block} cells={cells} />
					</div>
				</Dialog>
			)}
		</div>
	);
}
