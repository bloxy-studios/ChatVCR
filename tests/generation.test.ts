import { expect, test } from "bun:test";
import fixture from "../fixtures/assistant/response.json";
import refs from "../fixtures/assistant/references.json";
import { demo } from "../src/data/preview";
import type { Message } from "../src/data/model";
import {
	answer,
	resolveSelection,
	demoService,
	unconfiguredService,
	type ChatService,
} from "../src/features/chat/assistant";
import {
	generate,
	relatedSelection,
	requestContext,
	versionedHistory,
} from "../src/features/chat/generation";
import { fixtureReferences } from "../src/features/chat/demoReplies";
import { visibleBlocks } from "../src/data/reply/contract";

const prompt: Message = {
	id: "u1",
	role: "user",
	text: refs.userMessage,
	mode: "work",
};
const threadId = "t1";
const selection = resolveSelection(
	demo,
	fixtureReferences(demo, refs.userMessage, []),
);
const request = requestContext(
	{ mode: "work", text: refs.userMessage, threadId, ...selection },
	[],
);
const start = {
	data: demo,
	request,
	promptId: "u1",
	revision: 1,
	signal: new AbortController().signal,
	update: () => {},
};
const fast = { ...demoService, delay: 0 };
test("file results arrive in batches, omit missing bytes and use safe local names before persistence", async () => {
	const service: ChatService = {
		...unconfiguredService,
		async *stream(_context, _signal, register) {
			register([
				{
					id: "one",
					name: "../One.pdf",
					mime: "text/markdown",
					content: "First",
				},
			]);
			yield {
				kind: "block",
				block: { type: "file", id: "first", assetId: "one" },
			};
			register([
				{
					id: "two",
					name: "second.txt",
					mime: "text/plain",
					content: "Second",
				},
				{ id: "absent", name: "missing.txt", mime: "text/plain", content: "" },
			]);
			yield {
				kind: "block",
				block: { type: "file", id: "second", assetId: "two" },
			};
			yield {
				kind: "block",
				block: { type: "file", id: "third", assetId: "absent" },
			};
		},
	};
	const answer = await generate({ ...start, service });
	expect(answer.reply.files.map((f) => f.name)).toEqual([
		"One.md",
		"second.txt",
	]);
	expect(answer.text).toBe("One.md\n\nsecond.txt\n\nFile unavailable");
});
test("actual demo adapter remaps the fixture, persists exact app files and carries only the visible choice into the next request", async () => {
	const result = await generate({ ...start, service: fast });
	expect(result.reply?.response.blocks).toEqual<unknown>(fixture.blocks);
	expect(result.reply?.response.id).toBe(result.id);
	expect(result.reply?.files[0].content).toBe(
		refs.fileRegistry["md-footprint"].content,
	);
	expect(result.text).toContain("Footprint_opening.md");
	const selected = { ...result, replyState: { choices: { hook: "wave" } } };
	const context = relatedSelection([prompt, selected]);
	expect(context?.label).toBe("The wave");
	expect(context?.plan?.shots[0].visual).toContain("horizon");
	const next = requestContext(
		{ ...request, text: "Write the next 35 seconds" },
		[prompt, selected],
	);
	const answer = await generate({ ...start, request: next, service: fast });
	expect(answer.text).toContain("The wave");
	expect(answer.text).toContain("10–");
	expect(answer.text).toContain("45s");
	expect(answer.text).not.toContain("The footprint");
	const offline = await generate({ ...start, service: unconfiguredService });
	expect(offline.text).toContain("No creator assistant");
	expect(offline.reply?.files).toHaveLength(0);
});
test("a new Work request after the sample creates the requested storyboard", async () => {
	const first = await generate({ ...start, service: fast });
	const context = requestContext(
		{
			...request,
			text: "Continue with a 60-second storyboard about fireflies.",
		},
		[prompt, first],
	);
	const result = await generate({ ...start, service: fast, request: context });
	expect(result.brief?.topic).toBe("fireflies");
	expect(result.outputs?.map((out) => out.kind)).toEqual(["Storyboard"]);
	expect(result.outputs?.[0].shots?.[4].end).toBe(60);
	expect(relatedSelection([prompt, first, result])).toBeUndefined();
});

test("cold open definitions stream as prose without creating a Work brief or script", async () => {
	for (const text of [
		"What does cold open mean?",
		"What does a cold-open mean?",
		"What does “cold open” mean?",
		"What’s a cold open?",
		"Define the cold open.",
	]) {
		const result = await generate({
			...start,
			request: { ...request, text },
			service: fast,
		});
		expect(result.reply.response.blocks.map((b) => b.type)).toEqual([
			"markdown",
		]);
		expect(result.text).toContain("before the title or introduction");
		expect(result.brief).toBeUndefined();
		expect(result.outputs).toBeUndefined();
	}
});
test("a full script follows the drafted opening unless the creator changes its length or topic", () => {
	const text =
		"Write a 6-second cold open for 45 seconds of footage about fossils.";
	const first = answer({ ...request, text });
	const history: Message[] = [
		{ ...prompt, text },
		{ id: "opening", role: "assistant", ...first },
	];
	function follow(text: string) {
		return answer(
			requestContext({ ...request, text, brief: first.brief }, history),
		);
	}
	const full = follow(
		"Write a full 30-second script and storyboard around that cold open.",
	);
	expect(full.brief?.topic).toBe("fossils");
	expect(full.outputs?.[0].content).toContain("00:00 – 00:06 · Hook");
	const shots = full.outputs?.[1].shots ?? [];
	expect(shots[0].end).toBe(6);
	for (const [index, shot] of shots.entries())
		expect(shot.start).toBe(shots[index - 1]?.end ?? 0);
	expect(shots[shots.length - 1].end).toBe(30);
	const revised = answer(
		requestContext(
			{
				...request,
				text: "Revise that script and keep the cuts.",
				brief: full.brief,
			},
			[
				...history,
				{
					...prompt,
					id: "u2",
					text: "Write a full 30-second script and storyboard around that cold open.",
				},
				{ id: "full", role: "assistant", ...full },
			],
		),
	);
	expect(revised.outputs?.[0].content).toContain("00:00 – 00:06 · Hook");
	expect(
		follow("Write a 30-second script with a 4-second cold open.").text,
	).toContain("00:00 – 00:04 · Hook");
	expect(follow("Write a 30-second script about fireflies.").text).toContain(
		"00:00 – 00:02 · Hook",
	);
});
test("a converted storyboard replaces an older opening on the same topic", () => {
	const board = demo.assets[3];
	const refs = [{ id: board.id, version: board.version }];
	const input = { ...request, ...resolveSelection(demo, refs) };
	const text =
		"Write a 45-second script with a 6-second cold open about Why the ocean glows.";
	const original = answer({ ...input, text });
	const history: Message[] = [
		{ ...prompt, text },
		{ id: "original", role: "assistant", ...original },
	];
	const conversion = "Convert this storyboard into 30-second video prompts.";
	const converted = answer(
		requestContext(
			{ ...input, text: conversion, brief: original.brief },
			history,
		),
	);
	expect(converted.brief?.topic).toBe(original.brief?.topic);
	expect(converted.text).toContain("00:00 – 00:02");
	const next = answer(
		requestContext(
			{
				...input,
				text: "Write a script and keep the converted cuts.",
				brief: converted.brief,
				previousStoryboard: refs[0],
			},
			[
				...history,
				{ ...prompt, id: "u2", text: conversion },
				{ id: "converted", role: "assistant", ...converted, references: refs },
			],
		),
	);
	expect(next.text).toContain("00:00 – 00:02 · Hook");
	expect(next.text).toContain("00:25 – 00:30 · Loop");
	const custom = answer({
		...input,
		previousStoryboard: refs[0],
		brief: converted.brief,
		sources: [
			{
				...board,
				content:
					"00:00 – 00:08 · S1\nThe tide rises.\n\n00:08 – 00:30 · S2\nThe tide falls.",
			},
		],
		text: "Write a script and keep the cuts.",
	});
	expect(custom.text).toContain("00:00 – 00:08");
	expect(custom.text).toContain("00:08 – 00:30");
});
test("writing a cold open produces an editable script", async () => {
	const result = await generate({
		...start,
		service: fast,
		request: {
			...request,
			text: "Write a cold open for a video about fireflies.",
		},
	});
	expect(result.outputs?.map((out) => out.kind)).toEqual(["Script"]);
	expect(result.outputs?.[0].content).toContain("fireflies");
	expect(result.outputs?.[0].content).toContain("00:00 – 00:10 · Cold open");
	expect(result.text).not.toContain("Payoff");
	expect(result.text).not.toContain("close the loop");
	expect(result.text).not.toContain("before the title");
	const standalone = await demoService.reply(
		{ ...request, text: "Write me a cold open." },
		start.signal,
	);
	expect(standalone.outputs?.map((out) => out.kind)).toEqual(["Script"]);
});

test("offline table and voice follow-ups use the last displayed plan", async () => {
	const first = await generate({ ...start, service: fast });
	const next = (text: string) =>
		generate({
			...start,
			request: requestContext({ ...request, text }, [prompt, first]),
			service: fast,
		});
	const table = await next("/table");
	expect(table.reply.response.blocks[1]).toMatchObject({
		type: "table",
		columns: ["Picture", "Voiceover", "Seconds"],
	});
	expect(table.text).toContain("Push in on the blue footprint");
	expect(table.text).not.toContain("Frame the dark horizon.");
	const direction = await next("Give Maya a quieter voice");
	expect(direction.text).toContain("The footprint");
	expect(direction.text).toContain("microphone");
	const continuation = await next("Write the next 35 seconds");
	expect(continuation.text).toContain("Tilt from the footprint");
});

test("the demo only issues media blocks for available assets and carries the accessible title", async () => {
	const mediaRequest = { ...request, text: "/media" };
	const none = await generate({
		...start,
		request: mediaRequest,
		service: fast,
	});
	expect(none.text).toBe("No media is attached.");
	const data = {
		...demo,
		assets: demo.assets.map((asset) => {
			if (asset.id !== "asset-5") return asset;
			const media: typeof asset.media = {
				mime: "audio/wav",
				base64: "AQIDBA==",
			};
			return { ...asset, media };
		}),
	};
	const withAudio = await generate({
		...start,
		data,
		request: { ...mediaRequest, ...resolveSelection(data, request.references) },
		service: fast,
	});
	expect(withAudio.reply.response.blocks[0]).toMatchObject({
		type: "media",
		assetId: "asset-5",
		alt: "After dark on the reef",
	});
	expect(withAudio.text).toContain("After dark on the reef");
	expect(withAudio.text).not.toContain("AQIDBA==");
});

test("stopping a delayed demo before the first content interrupts the wait and leaves no files", async () => {
	const controller = new AbortController();
	const pending = generate({
		...start,
		service: { ...demoService, delay: 10000 },
		signal: controller.signal,
		update: () => setTimeout(() => controller.abort(), 0),
	});
	const result = await pending;
	expect(result.reply.status).toBe("interrupted");
	expect(result.reply.files).toEqual([]);
	expect(result.text).toBe("No text received.");
});

test("typed stream, cancellation and retry isolate selection, revision and prompt context", async () => {
	const control = new AbortController();
	const service: ChatService = {
		...unconfiguredService,
		async *stream(context) {
			expect(context.policy).toContain("ChatVCR");
			expect(context.availableBlocks).toContain("table");
			expect(context.references).toEqual([
				{ id: "asset-5", version: 1, startSeconds: undefined },
			]);
			yield "Unfinished [link](https://exam";
			control.abort();
			yield "ple.org)";
		},
	};
	const first = await generate({ ...start, service, signal: control.signal });
	expect(first.reply?.status).toBe("interrupted");
	expect(first.text).toContain("Unfinished");
	expect(first.text).not.toContain("ple.org");
	const retry = await generate({ ...start, revision: 2, service: fast });
	expect(retry.id).not.toBe(first.id);
	const history = [prompt, first, retry];
	expect(versionedHistory(history, {}).map((m) => m.id)).toEqual([
		prompt.id,
		retry.id,
	]);
	expect(versionedHistory(history, { u1: first.id }).map((m) => m.id)).toEqual([
		prompt.id,
		first.id,
	]);
	expect(relatedSelection([prompt])).toBeUndefined();
	expect(
		retry.reply && visibleBlocks(retry.reply.response, {}).map((b) => b.id),
	).toContain("plan-footprint");
});
test("stopped retries retain only the prompt's Work brief and supersede earlier choices", async () => {
	const example = await generate({ ...start, service: fast });
	const question = {
		...prompt,
		id: "u2",
		text: "Write a 60-second storyboard about fossils.",
	};
	const attempt = {
		...start,
		promptId: question.id,
		request: { ...request, text: question.text },
		service: fast,
	};
	const work = await generate(attempt);
	const controller = new AbortController();
	controller.abort();
	const stopped = await generate({
		...attempt,
		revision: 2,
		signal: controller.signal,
	});
	const history = versionedHistory(
		[prompt, example, question, { ...work, outputIds: ["board"] }, stopped],
		{},
	);
	const last = history[history.length - 1];
	expect(last.brief?.topic).toBe("fossils");
	expect(last.reply?.status).toBe("interrupted");
	expect(last.id).toBe(stopped.id);
	expect(last.outputIds).toBeUndefined();
	expect(last.reply?.files).toEqual([]);
	expect(stopped.brief).toBeUndefined();
	expect(relatedSelection(history)).toBeUndefined();
	const recovered = { ...work, reply: { ...work.reply, revision: 3 } };
	const earlier = versionedHistory([question, stopped, recovered], {
		u2: stopped.id,
	});
	expect(earlier[1].id).toBe(stopped.id);
	expect(earlier[1].brief?.topic).toBe("fossils");
});

test("typed plans retain the timed brief for duration and gap checks", async () => {
	const service: ChatService = {
		...unconfiguredService,
		async *stream() {
			yield { kind: "response", response: fixture, fallback: "Plan" };
		},
	};
	const brief = {
		duration: 12,
		topic: "Waves",
		audience: "Kids",
		aspect: "9:16",
		tone: "Calm",
		character: "Maya",
		voice: "Quiet",
		ending: "Loop",
	};
	const timed = { ...start, request: { ...request, brief } };
	const result = await generate({ ...timed, service });
	expect(result.reply.durationMs).toBe(12000);
	const replay = await generate({ ...timed, service: fast });
	expect(replay.reply.durationMs).toBe(10000);
});

test("legacy text and complete typed provider calls use one reducer", async () => {
	const legacy: ChatService = {
		async reply() {
			return { text: "## Test\n\nText" };
		},
	};
	const result = await generate({ ...start, service: legacy });
	expect(result.text).toBe("## Test\n\nText");
	const typed: ChatService = {
		...legacy,
		async *stream() {
			yield {
				kind: "response",
				response: {
					...fixture,
					blocks: [
						{
							id: "id",
							type: "table",
							columns: ["A", "B"],
							rows: [["x", "y"]],
						},
					],
				},
				fallback: "Table",
			};
		},
	};
	const output = await generate({ ...start, service: typed });
	expect(output.text).toContain("| x | y |");
	expect(output.reply?.response.blocks[0].type).toBe("table");
});
