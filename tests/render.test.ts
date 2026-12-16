import { test, expect } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Blocks } from "../src/features/chat/reply/Blocks";
import { highlight } from "../src/features/chat/reply/highlight";
import { validateResponse } from "../src/data/reply/contract";
import { registerFiles, type Snapshot } from "../src/data/reply/resources";
import fixture from "../fixtures/assistant/response.json";
import refs from "../fixtures/assistant/references.json";
import { demo } from "../src/data/preview";
import type { Asset } from "../src/data/model";

function render(
	blocks: unknown[],
	choices: Record<string, string> = {},
	unfinished?: string,
	media?: Asset["media"],
) {
	const snapshot: Snapshot = {
		data: media
			? {
					...demo,
					assets: demo.assets.map((a) =>
						a.id === "asset-5" ? { ...a, media } : a,
					),
				}
			: demo,
		threadId: "chat-1",
		messageId: fixture.id,
		choices,
		references: [{ id: "asset-5", version: 1 }],
		record: {
			promptId: "u",
			runId: "r",
			revision: 1,
			status: unfinished ? "streaming" : "done",
			unfinished,
			files: registerFiles(refs.fileRegistry),
			response: validateResponse({ ...fixture, blocks }, ""),
		},
	};
	return renderToStaticMarkup(
		createElement(Blocks, {
			snapshot,
			dispatch: async () => undefined,
			actions: null,
		}),
	);
}
test("the block registry renders the selected file, accessible shots and suggestions", () => {
	const first = render(fixture.blocks);
	expect(first).toContain("Footprint_opening.md");
	expect(first).toContain("338\u00a0B");
	expect(first).not.toContain("Wave_opening.md");
	expect(first).toContain("0:03");
	expect(first).toContain("Tide Notes");
	expect(first).toContain("Write the next 35 seconds");
	expect(first).toContain('type="radio"');
	expect(first).toContain("Selected");
	expect(first).toContain('scope="col"');
	expect(first).toContain("00–03s");
	expect(first).toContain("JSON");
	const second = render(fixture.blocks, { hook: "wave" });
	expect(second).not.toContain("Footprint_opening.md");
	expect(second).toContain("Wave_opening.md");
	expect(second).toContain("Frame the dark horizon");
	expect(second).not.toContain("Push in on the blue footprint");
});
test("media respects source access, dimensions, playback preferences and caption tracks", () => {
	const item = {
		id: "medium",
		type: "media",
		assetId: "asset-5",
		alt: "Reef",
		caption: "Wave breaks",
	};
	const metadata = {
		base64: "AQIDBA==",
		width: 640,
		height: 360,
		durationMs: 3200,
		captions: "WEBVTT\n\n00:00:00.000 --> 00:00:03.200\nSurf\n",
	};
	const mimes: NonNullable<Asset["media"]>["mime"][] = [
		"image/png",
		"audio/wav",
		"video/mp4",
	];
	for (const mime of mimes) {
		const media = { ...metadata, mime };
		const html = render([item], {}, undefined, media);
		expect(html).toContain("Wave breaks");
		expect(html).toContain("data:" + mime + ";base64,AQIDBA==");
		expect(html.toLowerCase()).not.toContain("autoplay");
		if (mime === "image/png") expect(html).toContain('alt="Reef"');
		else {
			expect(html).toContain('aria-label="Reef"');
			expect(html).toContain("controls");
			expect(html).toContain('kind="captions"');
			expect(html).toContain("0:03.2");
		}
		if (mime !== "audio/wav")
			expect(html).toContain('width="640" height="360"');
		expect(
			render([{ ...item, assetId: "asset-6" }], {}, undefined, media),
		).toContain("Media unavailable");
		expect(render([item], {}, undefined, { ...media, width: 9000 })).toContain(
			"Media unavailable",
		);
		expect(
			render([item], {}, undefined, { ...media, base64: "invalid base64" }),
		).toContain("Media unavailable");
	}
});
test("GFM shares code and table controls, renders unsafe input inertly and holds partial links", () => {
	const text =
		"## Notes\n\n*word* **bold** ~~cut~~  \nline\n\n- [x] Task\n  1. Nest\n\n---\n\n> [read](https://example.com)\n\n<script>text</script>\n\n![alt](https://invalid.test/pixel)\n\n~~~json\n{}\n~~~\n\n| x | y |\n|---|---|\n|a|b|";
	const block = { id: "text", type: "markdown", text };
	const html = render([block]);
	for (const tag of [
		"<h2",
		"<em>",
		"<strong>",
		"<del>",
		"<blockquote",
		"<ol",
		"<hr",
		"<br",
		"<table",
		"disabled",
		"Copy code",
		"Copy table",
		"https://example.com",
	])
		expect(html).toContain(tag);
	expect(html).not.toContain("<script>");
	expect(html).not.toContain("invalid.test");
	expect(render([block], {}, "text")).not.toContain("href=");
});
test("highlighting preserves source whitespace, escapes markup and leaves unknown languages alone", () => {
	const source = '\tconst tag = "<article>🌊</article>";  \n';
	const marked = renderToStaticMarkup(
		createElement("code", null, highlight("javascript", source)),
	);
	expect(marked).toContain("hljs-keyword");
	expect(marked).not.toContain("<article>");
	const plain = renderToStaticMarkup(createElement("code", null, source));
	expect(marked.replace(/<\/?span[^>]*>/g, "")).toBe(plain);
	expect(highlight("unknown-language", source)).toBe(source);
});

test("one inaccessible resource does not hide siblings", () => {
	const html = render([
		{ type: "table", id: "table", columns: ["Cuts"], rows: [["One"]] },
		{ type: "file", id: "file", assetId: "fake" },
		{
			type: "media",
			id: "media",
			assetId: "fake",
			alt: "Alternate description",
		},
		{ type: "unsupported", id: "unknown" },
		{ type: "markdown", id: "text", text: "Final sentence." },
	]);
	for (const value of [
		"Cuts",
		"One",
		"File unavailable",
		"Alternate description",
		"unavailable",
		"Final sentence.",
	])
		expect(html).toContain(value);
	expect(html).not.toContain("Download file");
});
