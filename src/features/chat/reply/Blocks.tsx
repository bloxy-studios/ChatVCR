import { Fragment, useId, type ReactNode } from "react";
import { Icon } from "../../../ui/Icon";
import {
	selectedOption,
	visibleBlocks,
	timingWarning,
	type Block,
	type Part,
} from "../../../data/reply/contract";
import {
	resolveCitation,
	timestamp,
	type Snapshot,
} from "../../../data/reply/resources";
import { clock } from "../production";
import { Markdown } from "./Markdown";
import { CodePanel, GridPanel } from "./Panels";
import { FileCard, Media } from "./Assets";
import type { Dispatch } from "./controls";

interface Context {
	snapshot: Snapshot;
	dispatch: Dispatch;
	visible: Block[];
	legacyCitations?: boolean;
	trailing?: ReactNode;
}

function Citation({
	block,
	snapshot,
	dispatch,
	legacyCitations,
}: { block: Part<"citation"> } & Context) {
	const source = resolveCitation(snapshot, block);
	const seconds = (block.startMs ?? 0) / 1000;
	const label = legacyCitations
		? snapshot.data.assets.find((a) => a.id === block.sourceId)?.title
		: source?.source;
	const title = legacyCitations
		? [label, clock(seconds)].filter(Boolean).join(" ")
		: [
				label,
				block.startMs !== undefined ? timestamp(block.startMs) : undefined,
			]
				.filter(Boolean)
				.join(" · ");
	const text = source
		? title
		: legacyCitations
			? title + " · Unavailable"
			: "Source unavailable";
	return (
		<span className={legacyCitations ? "citations" : "inline-source"}>
			<button
				type="button"
				className="citation"
				disabled={!source}
				title={source?.title}
				onClick={() => dispatch({ name: "source", blockId: block.id })}
			>
				<Icon name="SquarePlay" size={legacyCitations ? 14 : 12} />
				{text}
			</button>
		</span>
	);
}

function Choice({
	block,
	snapshot,
	dispatch,
}: { block: Part<"choice"> } & Context) {
	const name = useId();
	const selected = selectedOption(block, snapshot.choices);
	return (
		<fieldset className="reply-choice">
			<legend>{block.label}</legend>
			<div>
				{block.options.map((option, index) => {
					const active = option.id === selected.id;
					const choose = () =>
						dispatch({
							name: "choose",
							blockId: block.id,
							optionId: option.id,
						});
					return (
						<label key={option.id} className="reply-card">
							<input
								type="radio"
								name={name}
								value={option.id}
								aria-label={option.label}
								checked={active}
								onChange={choose}
								onKeyDown={(event) => {
									if (event.key === "Enter") {
										event.preventDefault();
										choose();
									}
								}}
							/>
							<span className="bar">
								<Icon name={index % 2 ? "Clapperboard" : "SquarePlay"} />
								<strong>{option.label}</strong>
								{active && (
									<span className="selected-option">
										<Icon name="Check" size={14} />
										Selected
									</span>
								)}
							</span>
							{option.description && <span>“{option.description}”</span>}
						</label>
					);
				})}
			</div>
		</fieldset>
	);
}

type Parts = { [K in Block["type"]]: Part<K> };
type Registry = {
	[K in keyof Parts]: (block: Parts[K], context: Context) => ReactNode;
};
const registry: Registry = {
	markdown: (block, { snapshot, dispatch, trailing }) => (
		<Markdown
			block={block}
			trailing={trailing}
			dispatch={dispatch}
			partial={snapshot.record.unfinished === block.id}
		/>
	),
	citation: (block, context) => <Citation block={block} {...context} />,
	choice: (block, context) => <Choice block={block} {...context} />,
	shotPlan: (block, { snapshot, dispatch }) => (
		<GridPanel
			block={block}
			target={{ blockId: block.id }}
			dispatch={dispatch}
			warning={timingWarning(
				block,
				snapshot.record.durationMs,
				snapshot.record.durationMs === undefined ? block.shots[0].startMs : 0,
			)}
		/>
	),
	table: (block, { dispatch }) => (
		<GridPanel
			block={block}
			target={{ blockId: block.id }}
			dispatch={dispatch}
		/>
	),
	code: (block, { dispatch }) => (
		<CodePanel
			block={block}
			target={{ blockId: block.id }}
			dispatch={dispatch}
		/>
	),
	file: (block, context) => {
		const plan = context.visible.find(
			(b): b is Part<"shotPlan"> =>
				b.type === "shotPlan" &&
				!!b.when &&
				b.when.choiceId === block.when?.choiceId &&
				b.when.optionId === block.when.optionId,
		);
		return <FileCard block={block} plan={plan} {...context} />;
	},
	media: (block, context) => <Media block={block} {...context} />,
	suggestions: (block, { dispatch }) => (
		<div className="reply-suggestions">
			{Array.from(block.items.entries(), ([index, item]) => (
				<button
					key={`${block.id}-suggestion-${index}`}
					type="button"
					onClick={() =>
						dispatch({ name: "suggest", blockId: block.id, index })
					}
				>
					{item}
					<Icon name="ArrowUpRight" size={14} />
				</button>
			))}
		</div>
	),
};
function render<K extends keyof Parts>(
	type: K,
	block: Parts[K],
	context: Context,
) {
	return registry[type](block, context);
}
interface Props extends Omit<Context, "visible"> {
	actions: ReactNode;
}
export function Blocks({ actions, ...props }: Props) {
	const { record, choices } = props.snapshot;
	const visible = visibleBlocks(record.response, choices);
	const context = { ...props, visible };
	// Leave the answer toolbar above trailing follow-ups, preserving block order.
	let end = visible.length;
	while (end > 0 && visible[end - 1].type === "suggestions") end--;
	return (
		<>
			{visible.map((block, index) => {
				const next = visible[index + 1];
				if (
					!props.legacyCitations &&
					block.type === "citation" &&
					visible[index - 1]?.type === "markdown"
				)
					return null;
				const trailing =
					!props.legacyCitations &&
					block.type === "markdown" &&
					next?.type === "citation"
						? render("citation", next, context)
						: null;
				// Alternatives share the disclosure state of the corresponding code panel.
				const key =
					block.type === "code" && block.when
						? `code:${block.when.choiceId}:${visible.slice(0, index).filter((b) => b.type === "code" && b.when?.choiceId === block.when?.choiceId).length}`
						: block.id;
				return (
					<Fragment key={key}>
						{index === end && actions}
						{render(block.type, block, { ...context, trailing })}
					</Fragment>
				);
			})}
			{end === visible.length && actions}
		</>
	);
}
