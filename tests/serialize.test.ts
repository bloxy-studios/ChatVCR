import { test, expect } from "bun:test";
import { demo } from "../src/data/preview";
import raw from "../fixtures/assistant/response.json";
import refs from "../fixtures/assistant/references.json";
import { contract, type Block } from "../src/data/reply/contract";
import {
	resolveCitation,
	resolveFile,
	registerFiles,
	type Snapshot,
	safeName,
} from "../src/data/reply/resources";
import {
	serializeMessage,
	separated,
	planRows,
} from "../src/data/reply/serialize";
import {
	parseMarkdown,
	markdownPart,
	externalURL,
	plainText,
} from "../src/data/reply/markdown";

const files = registerFiles(refs.fileRegistry);
test("GFM tables share the table export path, quotes and reference links stay readable", () => {
	const source = "|Name|Text|\n|---|---|\n|A|**Blue**|\n|B|\n";
	const table = markdownPart(parseMarkdown(source), 0);
	expect(table).toMatchObject({
		type: "table",
		columns: ["Name", "Text"],
		rows: [
			["A", "Blue"],
			["B", ""],
		],
	});
	const value = plainText(
		parseMarkdown(
			"> *Blue*  \n> sea\n\n---\n\n1. [See][a]\n2. ~~No~~\n\n[a]: https://example.org",
		),
	);
	expect(value).toBe(
		"> Blue\n> sea\n\n———\n\n1. See (https://example.org)\n2. No",
	);
	expect(
		markdownPart(parseMarkdown(" ".repeat(4) + "echo hello"), 0),
	).toMatchObject({ type: "code", code: "echo hello" });
	expect(plainText(parseMarkdown(">".repeat(50) + " quote"))).toBe(
		">".repeat(50) + " quote",
	);
});
const snapshot: Snapshot = {
	data: demo,
	threadId: "chat-1",
	messageId: raw.id,
	choices: { hook: "wave" },
	references: [{ id: "asset-5", version: 1 }],
	record: {
		response: contract.parse(raw),
		files,
		runId: "r1",
		promptId: "m0",
		revision: 1,
		status: "done",
	},
};
function only(...blocks: Block[]): Snapshot {
	return {
		...snapshot,
		record: {
			...snapshot.record,
			response: { ...snapshot.record.response, blocks },
		},
	};
}
test("every export uses the visible branch and only verified labels", () => {
	const formats: ("markdown" | "plain")[] = ["markdown", "plain"];
	for (const format of formats) {
		const answer = serializeMessage(snapshot, format);
		expect(answer).toContain("Tide Notes, After dark on the reef, 0:03");
		expect(answer).toContain("The wave");
		expect(answer).toContain("(selected)");
		expect(answer).toContain("Wave_opening.md");
		expect(answer).toContain("Follow the breaking wave");
		expect(answer).not.toMatch(
			/Low angle|Footprint_opening|Push in on the blue|Give Maya|demo-run-01|md-wave/,
		);
		expect(answer.startsWith("**Start")).toBe(format === "markdown");
	}
	const initial = serializeMessage({ ...snapshot, choices: {} }, "markdown");
	expect(initial).toContain("Footprint_opening.md");
	expect(initial).not.toContain("Wave_opening.md");
	const plan = snapshot.record.response.blocks[6];
	if (plan.type !== "shotPlan") throw Error("Missing plan");
	expect(planRows(plan)[1]).toEqual([
		"00–03s",
		"Frame the dark horizon.",
		"The sea just switched on the lights.",
	]);
});
test("CSV quotes, TSV, Unicode, formula neutralization, numeric values and multiline cells", () => {
	const rows = [
		["Voice", "Text", "Seconds"],
		['"Blue", 水', "safe\nline", "-2.5"],
		[" =1+2", "+CMD", "@link"],
		["-not a number", "3", "one\ttwo"],
	];
	expect(separated(rows, "csv")).toBe(
		'"Voice","Text","Seconds"\r\n"""Blue"", 水","safe\nline",-2.5\r\n"\' =1+2","\'+CMD","\'@link"\r\n"\'-not a number",3,"one\ttwo"\r\n',
	);
	expect(separated(rows, "tsv")).toBe(
		'Voice\tText\tSeconds\n"""Blue"", 水"\t"safe\nline"\t-2.5\n\' =1+2\t\'+CMD\t\'@link\n\'-not a number\t3\t"one\ttwo"',
	);
});
test("Markdown and plain answer payloads preserve exact fences, escaped pipes and structure", () => {
	const code = `a${String.fromCharCode(96).repeat(3)}b\n\té\n`;
	const view = only(
		{
			type: "markdown",
			id: "a",
			text: "# Test\n\n**Start** [here](https://example.org)",
		},
		{ type: "table", id: "b", columns: ["C"], rows: [["x|y"]] },
		{ type: "code", id: "c", language: "test", code },
	);
	const fence = String.fromCharCode(96).repeat(4);
	expect(serializeMessage(view, "markdown")).toBe(
		"# Test\n\n**Start** [here](https://example.org)\n\n| C |\n| --- |\n| x\\|y |\n\n" +
			fence +
			"test\n" +
			code +
			fence +
			"\n",
	);
	expect(serializeMessage(view, "plain")).toBe(
		`Test\n\nStart here (https://example.org)\n\nC\nx|y\n\n${code}`,
	);
});
test("fenced code keeps the original final newline, a JSON string stays code", () => {
	const snippet = '\t{"id":"hello","type":"choice"}  \r\n';
	const markdown = `~~~json\r\n${snippet}~~~`;
	expect(markdownPart(parseMarkdown(markdown), 0)).toMatchObject({
		type: "code",
		language: "json",
		code: snippet,
	});
	expect(plainText(parseMarkdown("**A**\n\n- [ ] read\n- [x] write"))).toBe(
		"A\n\n- [ ] read\n- [x] write",
	);
});
test("stale references, missing bytes and unsafe destinations remain inert", () => {
	const citation: Block = {
		id: "c",
		type: "citation",
		sourceId: "asset-5",
		startMs: 3000,
	};
	expect(resolveCitation(snapshot, citation)?.title).toBe(
		"After dark on the reef",
	);
	expect(
		resolveCitation({ ...snapshot, references: [] }, citation),
	).toBeUndefined();
	expect(
		resolveCitation(snapshot, { ...citation, startMs: 38000 }),
	).toBeUndefined();
	expect(
		resolveCitation({ ...snapshot, data: { ...demo, channels: [] } }, citation),
	).toBeUndefined();
	expect(resolveFile(snapshot, "md-wave")?.content).toBe(
		refs.fileRegistry["md-wave"].content,
	);
	expect(resolveFile(snapshot, "fake")).toBeUndefined();
	expect(resolveFile(snapshot, "asset-1")).toBeUndefined();
	expect(
		registerFiles({
			bad: { name: "report.pdf", mime: "text/markdown", content: "" },
		}),
	).toEqual([]);
	for (const url of [
		"https://user:password@example.org",
		"file:///tmp/a",
		"data:,bad",
		"blob:x",
		"javascript:alert(1)",
		"chatvcr:invoke",
		"//example.com",
		"https://example.org\nbad",
	])
		expect(externalURL(url)).toBeUndefined();
	expect(externalURL("https://example.org/a")).toBe("https://example.org/a");
	expect(safeName("../folder\\a.pdf", "md")).toBe("a.md");
	expect(safeName("  ...  ", "txt")).toBe("ChatVCR.txt");
	const unsafe = only({
		id: "a",
		type: "markdown",
		text: "[click](file:///private/secret) ![pixel](https://example.org/path?token=private) <script>bad</script>",
	});
	const formats: ("markdown" | "plain")[] = ["markdown", "plain"];
	for (const format of formats)
		expect(serializeMessage(unsafe, format)).not.toMatch(/private|<script>/);
});
