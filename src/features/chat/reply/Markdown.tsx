import { Fragment, useMemo, type ReactNode } from "react";
import type { Nodes } from "mdast";
import {
	asPart,
	linkTarget,
	parseMarkdown,
} from "../../../data/reply/markdown";
import type { Part } from "../../../data/reply/contract";
import { CodePanel, GridPanel } from "./Panels";
import type { Dispatch } from "./controls";

interface Props {
	block: Part<"markdown">;
	dispatch: Dispatch;
	partial?: boolean;
	trailing?: ReactNode;
}

// No HTML interpreter or automatic resource loading. Completed GFM panels
// use the same controls and resolve exports against the original AST offset.
export function Markdown({ block, dispatch, partial, trailing }: Props) {
	const root = useMemo(() => parseMarkdown(block.text), [block.text]);
	const last = root.children[root.children.length - 1];
	const blockId = block.id;
	function render(node: Nodes): ReactNode {
		const children = () =>
			"children" in node
				? node.children.map((child, index) => (
						<Fragment key={child.position?.start.offset ?? index}>
							{render(child)}
						</Fragment>
					))
				: null;
		switch (node.type) {
			case "root":
				return children();
			case "paragraph":
				return (
					<p>
						{children()}
						{node === last && trailing}
					</p>
				);
			case "text":
			case "html":
				return node.value;
			case "strong":
				return <strong>{children()}</strong>;
			case "emphasis":
				return <em>{children()}</em>;
			case "delete":
				return <del>{children()}</del>;
			case "break":
				return <br />;
			case "thematicBreak":
				return <hr />;
			case "blockquote":
				return <blockquote>{children()}</blockquote>;
			case "heading": {
				const Heading = headingLevels[Math.max(0, node.depth - 1)];
				return <Heading>{children()}</Heading>;
			}
			case "list":
				return node.ordered ? (
					<ol start={node.start ?? 1}>{children()}</ol>
				) : (
					<ul>{children()}</ul>
				);
			case "listItem":
				return (
					<li className={node.checked == null ? undefined : "task-item"}>
						{node.checked != null && (
							<input
								type="checkbox"
								aria-label="Task"
								checked={node.checked}
								disabled
								readOnly
							/>
						)}
						{children()}
					</li>
				);
			case "inlineCode":
				return <code>{node.value}</code>;
			case "image":
			case "imageReference":
				return node.alt;
			case "link":
			case "linkReference": {
				const url = partial ? undefined : linkTarget(node, root);
				if (!url) return children();
				return (
					<a
						href={url}
						title={url}
						rel="noopener noreferrer"
						referrerPolicy="no-referrer"
						onAuxClick={(event) => event.preventDefault()}
						onClick={(event) => {
							event.preventDefault();
							dispatch({ name: "link", url, blockId });
						}}
					>
						{children()}
					</a>
				);
			}
			case "code":
			case "table": {
				const offset = node.position?.start.offset;
				const part = asPart(node, root);
				if (!part || offset === undefined) return null;
				if (partial)
					return (
						<pre className="wrapped">
							{node.type === "code"
								? node.value
								: block.text.slice(offset, node.position?.end.offset)}
						</pre>
					);
				const props = { dispatch, target: { blockId, offset } };
				if (part.type === "code") return <CodePanel block={part} {...props} />;
				const cells =
					node.type === "table"
						? node.children.map((row) =>
								part.columns.map((_, i) =>
									row.children[i] ? render(row.children[i]) : "",
								),
							)
						: undefined;
				return <GridPanel block={part} cells={cells} {...props} />;
			}
			case "tableCell":
				return children();
			case "footnoteReference":
				return <sup>{node.label ?? node.identifier}</sup>;
			case "footnoteDefinition":
				return (
					<div>
						{node.label ?? node.identifier} · {children()}
					</div>
				);
			default:
				return null;
		}
	}
	return (
		<div className="reply-prose">
			{render(root)}
			{last?.type !== "paragraph" && trailing}
		</div>
	);
}
const headingLevels: readonly ("h2" | "h3" | "h4" | "h5" | "h6")[] = [
	"h2",
	"h2",
	"h3",
	"h4",
	"h5",
	"h6",
];
