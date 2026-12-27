import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { z } from "zod";
import schema from "../fixtures/assistant/response.schema.json";
import rawFixture from "../fixtures/assistant/response.json";
import {
	contract,
	maxResponseBytes,
	timingWarning,
	validateResponse,
	visibleBlocks,
} from "../src/data/reply/contract";
import {
	beginRun,
	interrupt,
	readEvents,
	reduceMessage,
	normalizeProviderEvent,
	runStream,
	type ProviderPart,
} from "../src/data/reply/stream";

const fixture = contract.parse(rawFixture);
test("a later status does not turn an unfinished streaming URL into an active link", async () => {
	async function* parts(): AsyncGenerator<ProviderPart> {
		yield "More at https://exam";
		yield { kind: "status", stage: "writing" };
		yield "ple.org/section";
	}
	let current = beginRun(ids);
	for await (const event of normalizeProviderEvent(ids, parts())) {
		current = reduceMessage(current, event);
		if (current.response.blocks.length && current.next === 4)
			expect(current.active).toBe("text-1");
	}
	expect(current.response.blocks).toEqual([
		{
			type: "markdown",
			id: "text-1",
			text: "More at https://example.org/section",
		},
	]);
});
test("stale and duplicate events are ignored even if their body is outdated", () => {
	const run = reduceMessage(beginRun(ids), events[0]);
	const oldStatus = {
		...ids,
		version: 1,
		type: "status",
		stage: "obsolete",
		seq: 0,
	};
	expect(reduceMessage(run, oldStatus)).toBe(run);
	expect(reduceMessage(run, { ...oldStatus, runId: "previous", seq: 1 })).toBe(
		run,
	);
});
test("one-character deltas preserve whitespace, split Unicode and unfinished fences on Stop", async () => {
	const text = "a 🐋\n~~~ts\n\tconst name = 'blue'\n";
	const control = new AbortController();
	async function* chars() {
		for (const character of text.split("")) yield character;
		control.abort();
		yield "late";
	}
	const run = await runStream(
		ids,
		normalizeProviderEvent(ids, chars()),
		control.signal,
		() => {},
	);
	expect(run.status).toBe("interrupted");
	expect(run.response.blocks[0]).toMatchObject({ text });
	expect(run.active).toBe("text-1");
	const fresh = { ...ids, runId: "second" };
	expect(reduceMessage(beginRun(fresh), events[0]).next).toBe(0);
});
test("a short burst of text is displayed while the provider waits for more data", async () => {
	const controller = new AbortController();
	async function* burst() {
		yield "First";
		yield " words";
		await new Promise(() => {});
	}
	const visible: string[] = [];
	const result = await runStream(
		ids,
		normalizeProviderEvent(ids, burst()),
		controller.signal,
		(run) => {
			const block = run.response.blocks[0];
			if (block?.type === "markdown" && block.text) {
				visible.push(block.text);
				if (block.text === "First words") controller.abort();
			}
		},
		500,
	);
	expect(visible[visible.length - 1]).toBe("First words");
	expect(result.status).toBe("interrupted");
	expect(result.response.blocks[0]).toMatchObject({ text: "First words" });
});

test("duplicates beyond a sequence gap cannot keep a stalled answer alive", async () => {
	async function* missing() {
		yield* events.slice(0, 5);
		for (let i = 0; i < 16; i++) {
			yield events[6];
			await new Promise((resolve) => setTimeout(resolve, 6));
		}
		yield* events.slice(5);
	}
	const result = await runStream(
		ids,
		missing(),
		new AbortController().signal,
		() => {},
		50,
	);
	expect(result.status).toBe("interrupted");
	expect(result.response).toEqual(replay(events.slice(0, 5)).response);
	expect(result.waiting.size).toBe(0);
});

test("a stalled transport has bounded recovery, even with no iterator return", async () => {
	async function* stalled() {
		yield* events.slice(0, 5);
		await new Promise(() => {});
	}
	const result = await runStream(
		ids,
		stalled(),
		new AbortController().signal,
		() => {},
		20,
	);
	expect(result.status).toBe("interrupted");
	expect(result.response).toEqual(replay(events.slice(0, 5)).response);
});
const wire = readFileSync("fixtures/assistant/stream.ndjson", "utf8");
const events = wire
	.trim()
	.split("\n")
	.map((line) => JSON.parse(line));
const ids = { runId: events[0].runId, messageId: fixture.id };
function replay(input: unknown[]) {
	return input.reduce<ReturnType<typeof beginRun>>(
		reduceMessage,
		beginRun(ids),
	);
}
function comparable(value: unknown) {
	return JSON.parse(
		JSON.stringify(value, (key, entry) => {
			if (key === "title" && typeof entry === "string") return undefined;
			if (entry && typeof entry === "object" && "const" in entry)
				return { const: entry.const };
			return entry;
		}),
	);
}
test("runtime block types match the canonical v1 contract", () => {
	expect(comparable(z.toJSONSchema(contract))).toEqual(comparable(schema));
	expect<unknown>(fixture).toEqual(rawFixture);
});
test("byte-at-a-time Unicode and reordered events reproduce the supplied message", async () => {
	async function* bytes() {
		for (const byte of new TextEncoder().encode(wire))
			yield Uint8Array.of(byte);
	}
	const parsed: unknown[] = [];
	for await (const event of readEvents(bytes())) parsed.push(event);
	expect(parsed).toHaveLength(18);
	const result = replay([
		parsed[0],
		parsed[2],
		parsed[0],
		parsed[1],
		...parsed.slice(2),
	]);
	expect(result.status).toBe("done");
	expect(result.response).toEqual(fixture);
	expect(visibleBlocks(result.response, {}).map((b) => b.id)).toEqual([
		"intro",
		"evidence",
		"hook",
		"plan-footprint",
		"file-footprint",
		"json-footprint",
		"follow",
	]);
	expect(
		visibleBlocks(result.response, { hook: "wave" }).map((b) => b.id),
	).toContain("plan-wave");
	expect(visibleBlocks(result.response, { hook: "bad" })).toEqual(
		visibleBlocks(result.response, {}),
	);
});
test("a final event with multi-byte characters obeys the same byte budget without a newline", async () => {
	const oversized = JSON.stringify(
		"波".repeat(Math.ceil(maxResponseBytes / 3)),
	);
	async function* chunks() {
		yield new TextEncoder().encode(
			JSON.stringify(events[0]) + "\n" + oversized,
		);
	}
	const stream = readEvents(chunks());
	expect((await stream.next()).value).toEqual(events[0]);
	const readLast = async () => (await stream.next()).done;
	await expect(readLast()).rejects.toThrow("Event too large");
});

test("never splice foreign or canceled runs and report gaps, errors and incomplete input", async () => {
	const first = replay(events.slice(0, 5));
	for (const bad of [{ runId: "stale" }, { messageId: "other" }])
		expect(reduceMessage(first, { ...events[5], ...bad })).toBe(first);
	const canceled = interrupt(first);
	expect(reduceMessage(canceled, events[5])).toBe(canceled);
	expect(canceled.response.blocks[0]).toMatchObject({
		text: "**Start with the footprin",
	});
	expect(replay([events[0], { ...events[1], seq: 1000 }]).status).toBe(
		"interrupted",
	);
	expect(replay([events[0], { ...events[3], seq: 1 }]).status).toBe(
		"interrupted",
	);
	async function* gap() {
		yield* events.filter((e) => e.seq !== 5);
	}
	const missing = await runStream(
		ids,
		gap(),
		new AbortController().signal,
		() => {},
	);
	expect(missing.status).toBe("interrupted");
	expect(missing.response).toEqual(first.response);
	async function* offline() {
		yield* events.slice(0, 5);
		throw Error("offline");
	}
	expect(
		(await runStream(ids, offline(), new AbortController().signal, () => {}))
			.response,
	).toEqual(first.response);
});
test("tools are buffered as typed data and prose JSON stays Markdown", async () => {
	const choice = fixture.blocks[2];
	const args = JSON.stringify(choice);
	async function* input(): AsyncGenerator<ProviderPart> {
		yield args;
		yield { kind: "tool.delta", id: "one", delta: args.slice(0, 38) };
		yield { kind: "tool.delta", id: "one", delta: args.slice(38) };
		yield { kind: "tool.end", id: "one" };
	}
	const run = await runStream(
		ids,
		normalizeProviderEvent(ids, input()),
		new AbortController().signal,
		() => {},
	);
	expect(run.status).toBe("done");
	expect(run.response.blocks).toEqual([
		{ type: "markdown", id: "text-1", text: args },
		choice,
	]);
	async function* partial(): AsyncGenerator<ProviderPart> {
		yield { kind: "tool.delta", id: "one", delta: args.slice(0, 38) };
	}
	const broken = await runStream(
		ids,
		normalizeProviderEvent(ids, partial()),
		new AbortController().signal,
		() => {},
	);
	expect(broken.status).toBe("interrupted");
	expect(broken.response.blocks).toEqual([]);
});
test("untrusted blocks fail in isolation and unknown versions use readable fallback", () => {
	const bad = [
		{ type: "html", id: "unsafe", html: "no" },
		{ type: "file", id: "file", assetId: "a", path: "private" },
		{ type: "table", id: "table", columns: ["A", "B"], rows: [["A"]] },
		{ type: "markdown", id: "long", text: "s".repeat(65537) },
		{ type: "markdown", id: "intro", text: "duplicate" },
		{ ...fixture.blocks[2], initial: "missing" },
		{
			...fixture.blocks[2],
			options: [
				{ id: "a", label: "A" },
				{ id: "a", label: "B" },
			],
			initial: "a",
		},
		fixture.blocks[3],
		{
			...fixture.blocks[3],
			when: undefined,
			shots: [{ startMs: 0, endMs: 0, visual: "x", narration: "" }],
		},
		{
			...fixture.blocks[3],
			when: undefined,
			shots: [
				{ startMs: 0, endMs: 4, visual: "x", narration: "" },
				{ startMs: 2, endMs: 10, visual: "y", narration: "" },
			],
		},
		{ type: "citation", id: "invalid", sourceId: "a", startMs: Infinity },
	];
	for (const block of bad) {
		const value = validateResponse(
			{ ...fixture, blocks: [fixture.blocks[0], block, fixture.blocks[1]] },
			"fallback",
		);
		expect(value.blocks).toHaveLength(3);
		expect(value.blocks[0]).toEqual(fixture.blocks[0]);
		const explanation = value.blocks[1];
		expect(
			explanation.type === "markdown" &&
				explanation.text.includes("unavailable"),
		).toBe(true);
		expect(value.blocks[2]).toEqual(fixture.blocks[1]);
		expect(contract.safeParse(value).success).toBe(true);
	}
	for (const value of [
		{ ...fixture, version: 2 },
		{ ...fixture, blocks: [] },
		{ ...fixture, blocks: Array(65).fill(fixture.blocks[0]) },
	]) {
		expect(validateResponse(value, "Earlier message").blocks[0]).toMatchObject({
			text: "Earlier message",
		});
	}
	const plan = contract.parse(fixture).blocks[3];
	if (plan.type !== "shotPlan") throw Error("Expected plan");
	expect(timingWarning(plan, 10000)).toBeUndefined();
	expect(timingWarning(plan, 11000)).toContain("duration");
	expect(timingWarning({ ...plan, shots: plan.shots.slice(1) })).toContain(
		"gap",
	);
});
