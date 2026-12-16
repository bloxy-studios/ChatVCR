/// <reference types="bun" />
import { reducePreview } from "../src/data/preview";
import { demo } from "../src/data/preview";
import { test, expect } from "bun:test";
import { visibleChats, sectionError } from "../src/data/model";
test("demo ordering and default filters", () => {
	const data = demo;
	expect(visibleChats(data, "recents").map((c) => c.title)).toHaveLength(10);
	expect(visibleChats(data, "recents")[0].title).toBe("Why the ocean glows");
	expect(visibleChats(data, "pinned")).toHaveLength(2);
});
test("section validation", () => {
	for (const invalid of ["   ", " ViDeO ideas ", "a".repeat(25)])
		expect(
			sectionError(invalid, [{ id: "s", name: "Video ideas" }]),
		).toBeTruthy();
	expect(sectionError("研究", [])).toBe("");
});
const seed = { data: demo, threads: {} };
test("moving only changes placement and visibility", () => {
	const section = reducePreview(seed, {
		kind: "section",
		id: "s-1",
		name: " Video ideas ",
	});
	const moved = reducePreview(section, {
		kind: "move",
		id: "chat-1",
		to: "s-1",
	});
	expect(visibleChats(moved.data, "recents")).toHaveLength(9);
	expect(visibleChats(moved.data, "s-1")[0].id).toBe("chat-1");
	expect(() =>
		reducePreview(section, { kind: "move", id: "chat-1", to: "missing" }),
	).toThrow();
	expect(() =>
		reducePreview(section, { kind: "section", id: "s-2", name: "VIDEO IDEAS" }),
	).toThrow();
	const pinned = reducePreview(moved, {
		kind: "move",
		id: "chat-1",
		to: "pinned",
	});
	const archived = reducePreview(pinned, {
		kind: "move",
		id: "chat-1",
		to: "archived",
	});
	expect(visibleChats(archived.data, "pinned")).toHaveLength(2);
	expect(
		reducePreview(archived, { kind: "move", id: "chat-1", to: "recents" }),
	).toEqual({ ...seed, data: { ...demo, sections: section.data.sections } });
});
test("manual sort and filters are independent", () => {
	const prefs = {
		...demo.preferences,
		sort: "Manual order",
		hidden: ["Project chats"],
	};
	const state = reducePreview(seed, { kind: "preferences", value: prefs });
	const swapped = reducePreview(state, {
		kind: "swap",
		id: "chat-2",
		other: "chat-3",
	});
	expect(visibleChats(swapped.data, "recents")[0].id).toBe("chat-3");
	expect(swapped.data.chats.length).toBe(12);
});
test("first send is idempotent and rejects empty input", () => {
	const send = {
		kind: "send",
		id: "abc",
		role: "user",
		messageId: "m1",
		text: "short title\nline two",
	} as const;
	const first = reducePreview(seed, send);
	expect(first.data.chats[12].title).toBe("short title");
	expect(reducePreview(first, send)).toEqual(first);
	expect(() =>
		reducePreview(first, { ...send, id: "bad", text: "  " }),
	).toThrow();
});
