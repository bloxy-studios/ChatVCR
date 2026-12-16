import { expect, test } from "bun:test";
import fixture from "../fixtures/assistant/response.json";
import refs from "../fixtures/assistant/references.json";
import { demo } from "../src/data/preview";
import type { Message } from "../src/data/model";
import {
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
	const alternate = await generate({
		...start,
		request: { ...request, text: "What’s a cold open?" },
		service: fast,
	});
	expect(alternate.reply?.response.blocks).toHaveLength(1);
	expect(alternate.text).toContain("cold open");
	const offline = await generate({ ...start, service: unconfiguredService });
	expect(offline.text).toContain("No creator assistant");
	expect(offline.reply?.files).toHaveLength(0);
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
