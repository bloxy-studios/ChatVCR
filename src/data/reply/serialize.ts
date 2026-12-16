import {
	selectedOption,
	visibleBlocks,
	type Block,
	type Part,
} from "./contract";
import {
	escapeLiteral,
	parseMarkdown,
	plainText,
	safeMarkdown,
} from "./markdown";
import { resolveFile, sourceLabel, type Snapshot } from "./resources";

type Format = "markdown" | "plain";
export function separated(rows: string[][], format: "csv" | "tsv"): string {
	function cell(value: string): string {
		if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)) return value;
		const clean = /^[\s\p{Cf}]*[=+\-@＝＋－＠]|^[\t\r\n]/u.test(value)
			? `'${value}`
			: value;
		if (format === "tsv" && !/["\r\n\t]/.test(clean)) return clean;
		return `"${clean.replace(/"/g, '""')}"`;
	}
	const csv = format === "csv";
	return (
		rows
			.map((row) => row.map(cell).join(csv ? "," : "\t"))
			.join(csv ? "\r\n" : "\n") + (csv ? "\r\n" : "")
	);
}

export function shotRange(startMs: number, endMs: number): string {
	const seconds = (ms: number) => String(ms / 1000).padStart(2, "0");
	return `${seconds(startMs)}–${seconds(endMs)}s`;
}
export function planRows(plan: Part<"shotPlan">): string[][] {
	return [
		["Time", "Picture", "Voiceover"],
		...plan.shots.map((s) => [
			shotRange(s.startMs, s.endMs),
			s.visual,
			s.narration,
		]),
	];
}
export function tableRows(block: Part<"table"> | Part<"shotPlan">): string[][] {
	return block.type === "shotPlan"
		? planRows(block)
		: [block.columns, ...block.rows];
}
function grid(data: string[][], format: Format): string {
	if (format === "plain") return data.map((r) => r.join("\t")).join("\n");
	const [header, ...rest] = data;
	return [header, header.map(() => "---"), ...rest]
		.map(
			(row) =>
				"| " +
				row
					.map((value) => escapeLiteral(value).replace(/\r\n?|\n/g, " "))
					.join(" | ") +
				" |",
		)
		.join("\n");
}
function fenced({ code, language }: Part<"code">): string {
	const mark = String.fromCharCode(96);
	const longest = Array.from(code.matchAll(/\x60+/g)).reduce(
		(n, match) => Math.max(n, match[0].length),
		2,
	);
	const fence = mark.repeat(longest + 1);
	return (
		fence +
		language +
		"\n" +
		code +
		(code.endsWith("\n") ? "" : "\n") +
		fence +
		"\n"
	);
}

function project(snapshot: Snapshot, block: Block, format: Format): string {
	const md = format === "markdown";
	const literal = md ? escapeLiteral : (text: string) => text;
	switch (block.type) {
		case "markdown":
			return md
				? safeMarkdown(block.text)
				: plainText(parseMarkdown(block.text));
		case "citation":
			return literal(sourceLabel(snapshot, block));
		case "choice": {
			const selection = selectedOption(block, snapshot.choices);
			return (
				literal(block.label) +
				"\n\n" +
				block.options
					.map(
						(o) =>
							"- " +
							literal(o.label) +
							(o.id === selection.id ? " (selected)" : ""),
					)
					.join("\n")
			);
		}
		case "shotPlan":
			return (
				(md ? "## " : "") +
				literal(block.title) +
				"\n\n" +
				grid(planRows(block), format)
			);
		case "code":
			return (
				(block.title
					? `${(md ? "### " : "") + literal(block.title)}\n\n`
					: "") + (md ? fenced(block) : block.code)
			);
		case "table":
			return grid(tableRows(block), format);
		case "file":
			return resolveFile(snapshot, block.assetId)?.name ?? "File unavailable";
		case "media":
			return literal([block.alt, block.caption].filter(Boolean).join(" · "));
		case "suggestions":
			return "";
	}
}

export function serializeMessage(snapshot: Snapshot, format: Format): string {
	return visibleBlocks(snapshot.record.response, snapshot.choices)
		.map((block) => project(snapshot, block, format))
		.filter(Boolean)
		.join("\n\n");
}
