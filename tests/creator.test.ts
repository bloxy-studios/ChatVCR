import { expect, test } from "bun:test";
import {
	demo,
	reducePreview,
	upgrade,
	type Preview,
} from "../src/data/preview";
import { available, visibleChats } from "../src/data/model";
import {
	editableStoryboard,
	readStoryboard,
	storyboardText,
} from "../src/data/storyboard";
const initial: Preview = { data: demo, threads: {} };
test("v1 preview preserves old chats and never seeds the normal workspace", () => {
	const legacy = {
		...demo,
		channels: undefined,
		assets: undefined,
		chats: [{ ...demo.chats[0], id: "old", title: "Personal" }],
		preferences: {
			...demo.preferences,
			group: "By connection",
			hidden: ["Pages", "Projects"],
		},
	};
	const updated = upgrade({
		data: legacy,
		threads: { old: [{ id: "one", text: "old text", role: "user" }] },
	});
	expect(updated.threads.old[0].text).toBe("old text");
	expect(updated.data.preferences.hidden).toEqual(["Projects"]);
	expect(updated.data.preferences.group).toBe("By channel");
	expect(updated.data.chats[0].title).toBe("Personal");
	expect(upgrade(updated)).toEqual(updated);
	expect(
		upgrade({ data: { ...legacy, id: "local" }, threads: {} }).data.assets,
	).toHaveLength(0);
});
test("sync state ignores stale completions, unlink keeps authored work and independent copies", () => {
	const id = "channel-4";
	const linked = reducePreview(initial, { kind: "link", id, token: "first" });
	expect(() =>
		reducePreview(linked, { kind: "link", id, token: "duplicate" }),
	).toThrow();
	const tick = { kind: "advance", id, token: "first", cursor: 0 } as const;
	const syncing = reducePreview(linked, tick);
	const removed = reducePreview(syncing, { kind: "unlink", id });
	expect(() => reducePreview(removed, tick)).toThrow();
	const saved = reducePreview(removed, { kind: "keep", id: "asset-5" });
	const archived = reducePreview(saved, { kind: "unlink", id: "channel-1" });
	expect(available(archived.data, demo.assets[4])).toBe(true);
	expect(available(archived.data, demo.assets[7])).toBe(false);
	expect(archived.data.chats).toEqual(demo.chats);
});
test("save immutable revisions and keep the correct origin in filters", () => {
	const revision = {
		kind: "saveAsset",
		id: "voice-two",
		assetKind: "Voice",
		title: "Narrator revised",
		content: "Slower",
		parentId: "asset-3",
	} as const;
	const second = reducePreview(initial, revision);
	const third = reducePreview(second, { ...revision, id: "voice-three" });
	expect(third.data.assets[0]).toMatchObject({
		version: 3,
		chatId: "chat-5",
		content: "Slower",
	});
	expect(third.data.assets[4].content).toStartWith("Warm");
	expect(() => reducePreview(third, revision)).toThrow();
	const filtered = reducePreview(third, {
		kind: "preferences",
		value: { ...demo.preferences, hidden: ["Saved drafts"] },
	});
	expect(
		visibleChats(filtered.data, "recents").some((c) => c.id === "chat-5"),
	).toBe(false);
});
test("saving a storyboard preview preserves its five structured shots", () => {
	const saved = reducePreview(initial, {
		kind: "saveAsset",
		id: "edited-board",
		chatId: "chat-1",
		outputId: "output-4",
		assetKind: "Storyboard",
		title: "Revised storyboard",
		content: "Updated storyboard notes",
	});
	expect(saved.data.assets[0].shots).toHaveLength(5);
	expect(saved.data.assets[0].shots).toEqual(demo.assets[3].shots);
});
test("synopsis boards expose editable timed directions and reject malformed cuts", () => {
	const { content, shots } = demo.assets[3];
	const editable = editableStoryboard(content, shots);
	expect(editable).toStartWith(content);
	expect(readStoryboard(content, shots).error).toContain("timed");
	expect(readStoryboard(editable, shots).shots).toEqual(shots);
	const edited = editable.replace("Boot lands.", "A gull lands.");
	expect(readStoryboard(edited, shots).shots?.[0].action).toStartWith(
		"A gull lands.",
	);
	expect(readStoryboard(edited.replace("S1", "S2"), shots).error).toBeDefined();
	expect(
		readStoryboard(edited.replace("00:03", "00:99"), shots).error,
	).toBeDefined();
});
test("aspect ratios at the start of a shot direction stay in the action", () => {
	const { content, shots } = demo.assets[3];
	const original = editableStoryboard(content, shots);
	for (const action of [
		"16:9 close-up",
		"9:16 portrait framing",
		"4:5 – begin wide",
		"1:1 square crop",
		"— 00:10: pan left",
		"- 00:10 pan down",
		"00:00 to 00:03 hold on the footprint",
		"00:00 – 00:03 pan left",
		"00:00 00:03 focus on Maya",
	]) {
		const edited = original.replace("Boot lands.", action);
		const parsed = readStoryboard(edited, shots);
		expect(parsed.error).toBeUndefined();
		expect(parsed.shots).toHaveLength(5);
		expect(parsed.shots?.[0].action).toBe(`${action} Sand flashes blue.`);
		expect(parsed.shots?.slice(1)).toEqual(shots?.slice(1));
	}
});
test("a damaged final range cannot merge the last shot into its predecessor", () => {
	for (const header of [
		"00:37 – 45",
		"00:37 – 45 · B",
		"00:37 –",
		"37 – 45 · B",
	]) {
		const edited = "00:00 – 00:37 · A\nWave.\n\n" + header + "\nSand.";
		expect(readStoryboard(edited).error).toContain("time range");
	}
	const { content, shots } = demo.assets[3];
	const original = editableStoryboard(content, shots);
	for (const range of [
		"00:37 00:45",
		"00:37 to 00:45",
		"– 00:45",
		"00:37 –",
		"00:37",
	]) {
		const edited = original.replace("00:37 – 00:45", range);
		expect(readStoryboard(edited, shots).error).toContain("time range");
	}
	const shorter = original.slice(0, original.indexOf("00:37 – 00:45"));
	expect(readStoryboard(shorter, shots).shots).toEqual(shots?.slice(0, 4));
});
test("cue edits keep each direction in its own field and reject ambiguous separators", () => {
	const shot = {
		id: "S1",
		start: 0,
		end: 5,
		action: "The door opens. Rain falls.",
		framing: "Wide",
		motion: "Tilt up",
		sound: "Chime",
		transition: "Fade",
	};
	const original = storyboardText([shot]);
	for (const edit of [
		original.replace("Chime · ", ""),
		original
			.replace("Chime · ", "")
			.replace("Rain falls.", "Rain falls. Cut to the window."),
		original.replace("Tilt up", "Tilt · up"),
		original.replace("Wide · Tilt up · ", ""),
	]) {
		expect(readStoryboard(edit, [shot]).error).toContain("S1");
	}
	const silent = original.replace("Chime", "");
	expect(readStoryboard(silent, [shot]).shots).toEqual([
		{ ...shot, sound: undefined },
	]);
	const withDot = { ...shot, action: "Read the sign ‘Exit · West’." };
	expect(readStoryboard(storyboardText([withDot]), [withDot]).shots).toEqual([
		withDot,
	]);
	const legacy = original.replace(" · Wide", " Wide");
	expect(
		readStoryboard(editableStoryboard(legacy, [shot]), [shot]).shots,
	).toEqual([shot]);
});
test("a storyboard revision stores its own shot timings and leaves its parent intact", () => {
	const parent = demo.assets[3];
	const shots = [
		{ id: "S1", start: 0, end: 4, action: "Light a candle" },
		{ id: "S2", start: 4, end: 12, action: "Blow it out", sound: "Wind" },
	];
	const edit = {
		kind: "saveAsset",
		id: "short-board",
		title: "Candlelight",
		content: "Revised directions",
		assetKind: "Storyboard",
		parentId: parent.id,
		shots,
	} as const;
	const revised = reducePreview(initial, edit);
	expect(revised.data.assets[0].shots).toEqual(shots);
	expect(revised.data.assets[4].shots).toHaveLength(5);
	expect(() =>
		reducePreview(initial, { ...edit, shots: [shots[1]] }),
	).toThrow();
});
test("stored turn retains its versions, exact moment and output links", () => {
	const references = [{ id: "asset-5", version: 1 }];
	const send = {
		kind: "send",
		id: "draft",
		messageId: "one",
		mode: "chat",
		role: "user",
		text: "Show me",
		references,
		channelId: "channel-1",
	} as const;
	const sent = reducePreview(initial, send);
	expect(() =>
		reducePreview(initial, {
			...send,
			references: [{ id: "asset-5", version: 2 }],
		}),
	).toThrow();
	const answer = {
		...send,
		messageId: "answer",
		role: "assistant",
		text: "Here",
		citations: [{ ...references[0], startSeconds: 3 }],
	} as const;
	const result = reducePreview(sent, answer);
	expect(result.threads.draft[1].citations).toEqual([...answer.citations]);
	expect(result.data.chats[12].sources.map((s) => s.name)).toEqual([
		"Channels",
		"Transcripts",
	]);
	expect(() =>
		reducePreview(sent, {
			...answer,
			citations: [{ ...references[0], startSeconds: 1 }],
		}),
	).toThrow();
});
