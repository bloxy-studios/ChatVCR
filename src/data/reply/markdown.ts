import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import type { Root, Nodes, Code } from "mdast";
import type { Part } from "./contract";

const parser = unified().use(remarkParse).use(remarkGfm).freeze();
export function externalURL(value: string): string | undefined {
	if (
		value.length > 4096 ||
		!/^(?:https?):\/\/[^/]/i.test(value) ||
		/[\s\\\p{Cc}\p{Cf}]/u.test(value)
	)
		return;
	try {
		const url = new URL(value);
		if (
			url.username ||
			url.password ||
			!["https:", "http:"].includes(url.protocol)
		)
			return;
		return value;
	} catch {
		return;
	}
}

function sourceCode(node: Code, raw: string): string {
	const fence = /^(\x60{3,}|~{3,})[^\r\n]*(?:\r\n|\r|\n)/.exec(raw);
	if (!fence) return node.value;
	// mdast strips the final line ending of a fenced block. Recover it from
	// the source slice, retaining indentation rules for nested containers.
	const end = /(?:^|\n|\r)[ \t]*(\x60{3,}|~{3,})[ \t]*$/.exec(raw);
	const body = raw.slice(
		fence[0].length,
		end?.[1].startsWith(fence[1])
			? end.index + end[0].length - end[0].trimStart().length
			: undefined,
	);
	if (body.replace(/(?:\r\n|\r|\n)$/, "") === node.value) return body;
	const finalLine = raw.match(
		/(\r\n|\r|\n)[\s>]*(?:\x60{3,}|~{3,})[ \t]*$/,
	)?.[1];
	return node.value + (node.value && finalLine ? finalLine : "");
}

function literal(text: string): Root {
	return {
		type: "root",
		children: [
			{ type: "paragraph", children: [{ type: "text", value: text }] },
		],
	};
}

export function parseMarkdown(text: string): Root {
	// Bound pathological nesting before calling the parser and before rendering.
	if (text.length > 131072 || /(?:^|\n)(?: *>){48}/.test(text))
		return literal(text);
	try {
		const tree = parser.parse(text);
		let count = 0;
		const visit = (node: Nodes, depth: number): void => {
			if (depth > 42 || ++count > 24000) throw Error("Markdown too complex");
			if (node.type === "code" && node.position) {
				node.value = sourceCode(
					node,
					text.slice(node.position.start.offset, node.position.end.offset),
				);
			}
			if ("children" in node)
				for (const child of node.children) visit(child, depth + 1);
		};
		visit(tree, 0);
		return tree;
	} catch {
		return literal(text);
	}
}

export function plainText(node: Nodes, root?: Root): string {
	const document = node.type === "root" ? node : root;
	const children =
		"children" in node
			? node.children.map((child) => plainText(child, document))
			: [];
	switch (node.type) {
		case "root":
			return children.filter(Boolean).join("\n\n");
		case "thematicBreak":
			return "———";
		case "break":
			return "\n";
		case "image":
		case "imageReference":
			return node.alt ?? "";
		case "html":
			return node.value.replace(/</g, "&lt;").replace(/>/g, "&gt;");
		case "link":
		case "linkReference": {
			const url = linkTarget(node, document);
			const label = children.join("");
			return url && label !== url ? `${label} (${url})` : label;
		}
		case "blockquote":
			return children.join("\n\n").replace(/^/gm, "> ");
		case "list":
			return children
				.map((item, index) => {
					const prefix = node.ordered
						? `${String((node.start ?? 1) + index)}. `
						: "- ";
					return prefix + item.replace(/\n/g, "\n  ");
				})
				.join("\n");
		case "listItem": {
			const mark = node.checked == null ? "" : node.checked ? "[x] " : "[ ] ";
			return mark + children.join("\n");
		}
		case "table":
			return children.join("\n");
		case "tableRow":
			return children.join("\t");
		case "definition":
			return "";
		case "footnoteReference":
			return `[${node.identifier}]`;
		default:
			return "value" in node ? node.value : children.join("");
	}
}
export function linkTarget(
	node: Extract<Nodes, { type: "link" | "linkReference" }>,
	root?: Root,
): string | undefined {
	if (node.type === "link") return externalURL(node.url);
	const ref = root?.children.find(
		(n) => n.type === "definition" && n.identifier === node.identifier,
	);
	return ref?.type === "definition" ? externalURL(ref.url) : undefined;
}

// Keep user-facing Markdown spelling and line breaks. Inert HTML, images,
// unsupported link destinations and reference definitions cannot become active on export.
export function safeMarkdown(text: string): string {
	const tree = parseMarkdown(text);
	if (!tree.position) return escapeLiteral(text);
	const edits: { start: number; end: number; value: string }[] = [];
	function visit(node: Nodes): void {
		const start = node.position?.start.offset;
		const end = node.position?.end.offset;
		if (start === undefined || end === undefined) return;
		if (
			node.type === "image" ||
			node.type === "imageReference" ||
			node.type === "html" ||
			(node.type === "link" && !externalURL(node.url)) ||
			(node.type === "definition" && !externalURL(node.url))
		) {
			edits.push({ start, end, value: escapeLiteral(plainText(node, tree)) });
			return;
		}
		if ("children" in node) for (const child of node.children) visit(child);
	}
	visit(tree);
	let output = "",
		offset = 0;
	for (const edit of edits) {
		output += text.slice(offset, edit.start) + edit.value;
		offset = edit.end;
	}
	return output + text.slice(offset);
}

export function escapeLiteral(text: string): string {
	return text.replace(/[\\\x60*_[\]<>|~]/g, "\\$&");
}

export function asPart(
	node: Nodes,
	root: Root,
): Part<"code"> | Part<"table"> | undefined {
	const id = `md-${node.position?.start.offset ?? 0}`;
	if (node.type === "code") {
		const language =
			node.lang && /^[a-zA-Z0-9_.+#-]{1,28}$/.test(node.lang)
				? node.lang
				: "text";
		return { id, type: "code", language, code: node.value };
	}
	if (node.type === "table") {
		const matrix = node.children.map((row) =>
			row.children.map((cell) => plainText(cell, root)),
		);
		const [columns, ...rows] = matrix;
		return {
			id,
			type: "table",
			columns,
			rows: rows.map((row) => columns.map((_, i) => row[i] ?? "")),
		};
	}
}
export function markdownPart(
	root: Root,
	offset: number,
): ReturnType<typeof asPart> {
	function find(node: Nodes): ReturnType<typeof asPart> {
		if (node.position?.start.offset === offset) {
			const part = asPart(node, root);
			if (part) return part;
		}
		if ("children" in node)
			for (const child of node.children) {
				const part = find(child);
				if (part) return part;
			}
	}
	return find(root);
}
