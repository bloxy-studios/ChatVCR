import { test, expect } from "bun:test";
import { demo, reducePreview } from "../src/data/preview";
import { hydrateMessage, registerFiles } from "../src/data/reply/resources";
import { contract } from "../src/data/reply/contract";
import type { Send, SetReplyState } from "../src/data/repository";
import raw from "../fixtures/assistant/response.json";
import refs from "../fixtures/assistant/references.json";
const id = "first";
const references = [{ id: "asset-5", version: 1 }];
const prompt: Send = {
	id,
	kind: "send",
	messageId: "prompt",
	role: "user",
	text: "Hooks",
	references,
};
const reply = {
	runId: "run",
	promptId: "prompt",
	status: "done",
	revision: 1,
	files: registerFiles(refs.fileRegistry),
	response: contract.parse(raw),
} satisfies NonNullable<Send["reply"]>;
const assistant: Send = {
	id,
	kind: "send",
	messageId: raw.id,
	role: "assistant",
	text: "A **fallback**",
	reply,
	references,
};
const choose: SetReplyState = {
	id,
	kind: "setReplyState",
	messageId: raw.id,
	revision: 1,
	state: { choices: { hook: "wave" }, feedback: "revise" },
};

test("preview preserves answer versions, state, files and source provenance on reopen", () => {
	const asked = reducePreview({ data: demo, threads: {} }, prompt);
	expect(() =>
		reducePreview(asked, {
			...assistant,
			reply: { ...reply, promptId: "bad" },
		}),
	).toThrow();
	const saved = reducePreview(asked, assistant);
	const selected = reducePreview(saved, choose);
	expect(reducePreview(selected, assistant)).toEqual(selected);
	expect(() => reducePreview(selected, { ...choose, id: "another" })).toThrow();
	expect(() => reducePreview(selected, { ...choose, revision: 2 })).toThrow();
	expect(() =>
		reducePreview(selected, {
			...choose,
			state: { choices: { hook: "made-up" } },
		}),
	).toThrow();
	const second = {
		...assistant,
		messageId: "new",
		reply: {
			...reply,
			runId: "new-run",
			response: { ...reply.response, id: "new" },
		},
	};
	expect(() => reducePreview(selected, second)).toThrow();
	const next = reducePreview(selected, {
		...second,
		reply: { ...second.reply, revision: 2 },
	});
	const loaded = next.threads[id].map(hydrateMessage);
	expect(loaded[1].reply?.files).toEqual(reply.files);
	expect(loaded[1].replyState).toEqual(choose.state);
	expect(loaded[2].replyState?.choices).toEqual({});
	const copy = reducePreview(next, {
		kind: "saveAsset",
		id: "copy",
		chatId: id,
		messageId: raw.id,
		assetKind: "Script",
		title: "Opening",
		content: "The wave",
	});
	expect(copy.data.assets[0].references).toEqual(references);
});
test("hydration handles legacy, incompatible and broken saved messages", () => {
	const original = { id: raw.id, text: "**old**", role: "assistant" };
	expect(hydrateMessage(original)).toEqual(original);
	const newer = JSON.parse(JSON.stringify({ ...original, reply }));
	newer.reply.response.version = 3;
	expect(hydrateMessage(newer).reply?.response.blocks[0]).toMatchObject({
		type: "markdown",
		text: "**old**",
	});
	newer.reply.runId = "invalid id";
	expect(hydrateMessage(newer).reply).toBeUndefined();
});
