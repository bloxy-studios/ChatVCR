import { test, expect } from "bun:test";
import { contract } from "../src/data/reply/contract";
import { registerFiles, type Snapshot } from "../src/data/reply/resources";
import {
	dispatchMessageAction,
	identity,
	type Action,
	type Capabilities,
} from "../src/data/reply/actions";
import { demo } from "../src/data/preview";
import raw from "../fixtures/assistant/response.json";
import refs from "../fixtures/assistant/references.json";

const snapshot: Snapshot = {
	data: demo,
	threadId: "chat-1",
	messageId: raw.id,
	choices: { hook: "wave" },
	record: {
		response: contract.parse(raw),
		promptId: "prompt",
		runId: "attempt",
		revision: 2,
		status: "done",
		files: registerFiles(refs.fileRegistry),
	},
	references: [{ id: "asset-5", version: 1 }],
};
function capture(source = snapshot) {
	const calls: unknown[] = [];
	const capabilities: Capabilities = {
		copy: async (text) => {
			calls.push(text);
		},
		download: async (name, content) => {
			calls.push({ name, content });
			return true;
		},
		save: async (doc) => {
			calls.push(doc);
			return true;
		},
		preview: (doc) => calls.push(doc),
		source: (id, seconds) => calls.push({ id, seconds }),
		link: async (url) => {
			calls.push(url);
		},
		suggest: (text) => calls.push(text),
		change: (state) => calls.push(state),
		retry: () => calls.push("retry"),
		speak: (text) => calls.push(text),
	};
	const run = (action: Action) =>
		dispatchMessageAction(source, identity(source), action, capabilities);
	return { run, calls, capabilities };
}
test("dispatch resolves only visible resources and takes a scoped, immutable snapshot", async () => {
	const { run, calls, capabilities } = capture();
	const file = { blockId: "file-wave" };
	for (const wrong of [
		{ workspaceId: "elsewhere" },
		{ threadId: "other" },
		{ messageId: "old" },
		{ revision: 1 },
	]) {
		await expect(
			dispatchMessageAction(
				snapshot,
				{ ...identity(snapshot), ...wrong },
				{ name: "download", ...file },
				capabilities,
			),
		).rejects.toThrow();
	}
	await expect(
		run({ name: "download", blockId: "file-footprint" }),
	).rejects.toThrow();
	await expect(run({ name: "save", blockId: "missing" })).rejects.toThrow();
	await expect(
		run({ name: "choose", blockId: "hook", optionId: "missing" }),
	).rejects.toThrow();
	expect(calls).toHaveLength(0);
	await run({ name: "download", ...file });
	await run({ name: "copy", ...file });
	await run({ name: "save", ...file });
	await run({ name: "preview", ...file });
	const wave = refs.fileRegistry["md-wave"];
	expect(calls[0]).toEqual({ name: wave.name, content: wave.content });
	expect(calls[1]).toBe(wave.content);
	expect(calls[2]).toMatchObject({
		title: wave.name,
		content: wave.content,
		messageId: raw.id,
		chatId: "chat-1",
	});
	expect(calls[3]).toEqual(calls[2]);
	await run({ name: "source", blockId: "evidence" });
	expect(calls[4]).toEqual({ id: "asset-5", seconds: 3 });
	await run({ name: "copy" });
	expect(calls[5]).toContain("Wave_opening.md");
	expect(calls[5]).not.toContain("Footprint_opening.md");
	await run({ name: "choose", blockId: "hook", optionId: "footprint" });
	expect(calls[6]).toEqual({ choices: { hook: "footprint" } });
});
test("Markdown sub-actions require an exact complete source node", async () => {
	const code = "one\ntwo\n";
	const text = "~~~ts\n" + code + "~~~\n\n[Read](https://example.org)";
	const response = contract.parse({
		...raw,
		blocks: [{ type: "markdown", id: "m", text }],
	});
	const { run, calls } = capture({
		...snapshot,
		record: { ...snapshot.record, response },
	});
	await run({ name: "copy", blockId: "m", offset: 0 });
	await run({ name: "download", blockId: "m", offset: 0 });
	expect(calls).toEqual([code, { name: "Code.ts", content: code }]);
	await expect(
		run({ name: "copy", blockId: "m", offset: 2 }),
	).rejects.toThrow();
	await expect(
		run({ name: "link", blockId: "m", url: "https://elsewhere.test" }),
	).rejects.toThrow();
	await run({ name: "link", blockId: "m", url: "https://example.org" });
	const partial = capture({
		...snapshot,
		record: {
			...snapshot.record,
			response,
			unfinished: "m",
			status: "interrupted",
		},
	});
	await expect(
		partial.run({ name: "link", blockId: "m", url: "https://example.org" }),
	).rejects.toThrow();
	await expect(
		partial.run({ name: "download", blockId: "m", offset: 0 }),
	).rejects.toThrow();
});
test("actions respect stale references and temporary ownership", async () => {
	const stale = capture({ ...snapshot, references: [] });
	await expect(
		stale.run({ name: "source", blockId: "evidence" }),
	).rejects.toThrow();
	const privateChat = capture({ ...snapshot, threadId: "temporary" });
	await expect(privateChat.run({ name: "save" })).rejects.toThrow();
	await privateChat.run({ name: "preview", blockId: "file-wave" });
	expect(privateChat.calls[0]).toMatchObject({ temporary: true });
});

test("choice changes redirect the matching preview and retain the revision's feedback", async () => {
	const { capabilities, calls } = capture();
	const follow: NonNullable<Capabilities["followPreview"]> = (key, doc) =>
		calls.push({ key, doc });
	await dispatchMessageAction(
		{ ...snapshot, feedback: "helpful" },
		identity(snapshot),
		{ name: "choose", blockId: "hook", optionId: "footprint" },
		{ ...capabilities, followPreview: follow },
	);
	expect(calls).toEqual([
		{ choices: { hook: "footprint" }, feedback: "helpful" },
		{
			key: "chat-1/" + raw.id + "/file-wave",
			doc: {
				key: "chat-1/" + raw.id + "/file-footprint",
				title: "Footprint_opening.md",
				kind: "Script",
				content: refs.fileRegistry["md-footprint"].content,
				messageId: raw.id,
				chatId: "chat-1",
				temporary: false,
			},
		},
	]);
});

test("read aloud, feedback, suggestions and retry stay scoped to the displayed answer", async () => {
	const { calls, run } = capture();
	await run({ name: "plain" });
	await run({ name: "speak" });
	expect(calls[0]).toContain("Wave_opening.md");
	expect(calls[0]).not.toContain("Footprint_opening.md");
	expect(calls[1]).toBe(calls[0]);
	await run({ name: "feedback", value: "revise" });
	await run({ name: "suggest", blockId: "follow", index: 1 });
	await run({ name: "retry" });
	await expect(
		run({ name: "suggest", blockId: "follow", index: 2 }),
	).rejects.toThrow();
	expect(calls.slice(2)).toEqual([
		{ choices: { hook: "wave" }, feedback: "revise" },
		"Give Maya a quieter voice",
		"retry",
	]);
	const live = capture({
		...snapshot,
		record: { ...snapshot.record, status: "streaming" },
	});
	await expect(live.run({ name: "retry" })).rejects.toThrow();
	await expect(live.run({ name: "feedback" })).rejects.toThrow();
	await expect(live.run({ name: "speak" })).rejects.toThrow();
	await expect(live.run({ name: "save" })).rejects.toThrow();
	expect(live.calls).toHaveLength(0);
});

test("shot exports distinguish TSV copy, canceled CSV download and a failed Library write", async () => {
	const { calls, run, capabilities } = capture();
	const blockId = "plan-wave";
	await run({ name: "copy", blockId });
	expect(calls[0]).toContain("00–03s\tFrame the dark horizon.");
	const status = await dispatchMessageAction(
		snapshot,
		identity(snapshot),
		{ name: "download", blockId },
		{
			...capabilities,
			download: async (name, content) => {
				calls.push({ name, content });
				return false;
			},
		},
	);
	expect(status).toBe("Canceled");
	expect(calls[1]).toMatchObject({
		name: expect.stringMatching(/\.csv$/),
		content: expect.stringContaining("Frame the dark horizon."),
	});
	await expect(
		dispatchMessageAction(
			snapshot,
			identity(snapshot),
			{ name: "save" },
			{ ...capabilities, save: async () => false },
		),
	).rejects.toThrow("Save failed");
});
