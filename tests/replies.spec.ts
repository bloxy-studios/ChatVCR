import { expect, test, type Page, type Locator } from "@playwright/test";
import { readFileSync } from "node:fs";
import type { Preview } from "../src/data/preview";
const response: typeof import("../fixtures/assistant/response.json") =
	JSON.parse(readFileSync("fixtures/assistant/response.json", "utf8"));
const fixture: typeof import("../fixtures/assistant/references.json") =
	JSON.parse(readFileSync("fixtures/assistant/references.json", "utf8"));

const button = (page: Page | Locator, name: string) =>
	page.getByRole("button", { name, exact: true });
const input = (page: Page) =>
	page.getByRole("textbox", { name: "Message", exact: true });
const menu = (page: Page, name: string) =>
	page.getByRole("menuitem", { name, exact: true });
const opening = (page: Page, name: string) => page.getByRole("radio", { name });
const clipboard = (page: Page) =>
	page.evaluate(() => navigator.clipboard.readText());

async function send(page: Page, prompt: string) {
	await input(page).fill(prompt);
	await input(page).press("Enter");
}

async function example(page: Page) {
	await page.goto("/");
	await send(page, fixture.userMessage);
	await expect(button(page, "Copy Markdown")).toBeVisible();
	await expect(opening(page, "The footprint")).toBeChecked();
}

async function capture(page: Page, name: string) {
	await page.mouse.move(6, 6);
	await page.screenshot({
		path: "test-results/assistant-" + name + ".png",
		animations: "disabled",
	});
}

test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => {
		let copied = "";
		Object.defineProperty(navigator, "clipboard", {
			configurable: true,
			value: {
				readText: async () => copied,
				writeText: async (text: string) => {
					copied = text;
				},
			},
		});
	});
});

test("a local choice follows the open script, persists, and carries into the next explicit turn", async ({
	page,
	browserName,
}) => {
	await example(page);
	const citation = button(page, "Tide Notes · 0:03");
	await citation.click();
	const dialog = page.getByRole("dialog");
	await expect(dialog.getByRole("button", { name: /00:03/ })).toHaveAttribute(
		"aria-current",
		"true",
	);
	await expect(dialog).toContainText("Each step leaves a tiny trail of blue.");
	await capture(page, "source");
	await page.keyboard.press("Escape");
	await expect(citation).toBeFocused();
	const macWebKit = browserName === "webkit" && process.platform === "darwin";
	await page.keyboard.press(macWebKit ? "Alt+Tab" : "Tab");
	await expect(opening(page, "The footprint")).toBeFocused();
	await page.keyboard.press(macWebKit ? "Alt+Shift+Tab" : "Shift+Tab");
	await expect(citation).toBeFocused();
	await page.getByText("Footprint_opening.md", { exact: true }).first().click();
	const editor = page.getByLabel("Edit draft");
	await expect(editor).toHaveValue(
		fixture.fileRegistry["md-footprint"].content,
	);
	const calls: string[] = [];
	page.on("request", (request) => {
		if (request.method() === "POST") calls.push(request.url());
	});
	await opening(page, "The footprint").focus();
	await page.keyboard.press("ArrowRight");
	await expect(opening(page, "The wave")).toBeChecked();
	await expect(page.locator(".shot-list")).toContainText(
		"Frame the dark horizon.",
	);
	await expect(editor).toHaveValue(fixture.fileRegistry["md-wave"].content);
	await expect(page.locator(".answer")).toHaveCount(1);
	expect(calls).toEqual([]);
	await button(page, "Save to Library").click();
	await expect(page.locator(".toast")).toContainText("Saved to Library");
	await button(page, "Close workspace").click();
	await button(page, "Needs revision").click();
	await expect(button(page, "Needs revision")).toHaveAttribute(
		"aria-pressed",
		"true",
	);
	await page.reload();
	await button(page, "Recents").click();
	await page
		.locator("nav")
		.getByText(/Give me two hooks/)
		.first()
		.click();
	await expect(opening(page, "The wave")).toBeChecked();
	await expect(button(page, "Needs revision")).toHaveAttribute(
		"aria-pressed",
		"true",
	);
	await button(page, "Needs revision").click();
	await expect(button(page, "Needs revision")).toHaveAttribute(
		"aria-pressed",
		"false",
	);
	await input(page).fill("Keep my draft.");
	await button(page, "Write the next 35 seconds").click();
	await expect(input(page)).toBeFocused();
	await expect(input(page)).toHaveValue(
		"Keep my draft.\nWrite the next 35 seconds",
	);
	await expect(page.locator(".bubble")).toHaveCount(1);
	await input(page).press("Enter");
	await expect(page.locator(".answer").last()).toContainText(
		"Follow the glowing foam",
	);
	await expect(page.locator(".answer").last()).toContainText("24–45s");
	await capture(page, "continuation");
	await opening(page, "The footprint").press("Space");
	await expect(page.locator(".answer").last()).toContainText(
		"Follow the glowing foam",
	);
});

test("an open script follows a choice made before the alternative arrives", async ({
	page,
}) => {
	const start = new Date("2026-01-01T12:00:00Z");
	await page.clock.install({ time: start });
	await page.goto("/");
	await page.clock.pauseAt(new Date(start.getTime() + 60_000));
	await send(page, "/reply");
	await expect(button(page, "Stop generating")).toBeVisible();
	await page.clock.runFor(1350);
	await page.locator(".file-preview").press("Enter");
	const editor = page.getByLabel("Edit draft");
	await expect(editor).toHaveValue(
		fixture.fileRegistry["md-footprint"].content,
	);
	await opening(page, "The wave").press("Space");
	await expect(opening(page, "The wave")).toBeChecked();
	await expect(page.locator(".file-preview")).toHaveCount(0);
	await page.clock.runFor(1000);
	await expect(button(page, "Copy Markdown")).toBeVisible();
	await expect(editor).toHaveValue(fixture.fileRegistry["md-wave"].content);
});

test("copied feedback belongs to the displayed script and answer", async ({
	page,
}) => {
	await example(page);
	await page.locator(".code-title").click();
	await button(page, "Copy code").click();
	await button(page, "Copy Markdown").click();
	await expect(button(page, "Copied")).toHaveCount(2);
	await opening(page, "The wave").check();
	await expect(opening(page, "The wave")).toBeChecked();
	expect(await button(page, "Copied").count()).toBe(0);
	await expect(page.locator(".code-region code")).toContainText("shoreline");
});

test("reopening a hidden preview follows the choice and keeps each edited script", async ({
	page,
}) => {
	await example(page);
	await page.locator(".file-preview").click();
	const editor = page.getByLabel("Edit draft");
	await editor.fill("My footprint revision");
	await button(page, "Close workspace").click();
	await opening(page, "The wave").check();
	await expect(editor).toBeHidden();
	await button(page, "Open workspace").click();
	await expect(editor).toHaveValue(fixture.fileRegistry["md-wave"].content);
	await editor.fill("My wave revision");
	await opening(page, "The footprint").check();
	await expect(editor).toHaveValue("My footprint revision");
	await opening(page, "The wave").check();
	await expect(editor).toHaveValue("My wave revision");
});

async function savedBytes(page: Page, trigger: Locator, name: string) {
	const event = page.waitForEvent("download");
	await trigger.click();
	const download = await event;
	expect(download.suggestedFilename()).toBe(name);
	return readFileSync(await download.path(), "utf8");
}

test("the displayed branch supplies exact file, code, TSV, CSV and answer bytes", async ({
	page,
}) => {
	await example(page);
	const answer = page.locator(".rich");
	await answer.locator(".code-title").click();
	const fence = String.fromCharCode(96).repeat(3);
	for (const option of ["footprint", "wave"]) {
		const wave = option === "wave";
		if (wave) await opening(page, "The wave").check();
		const file = fixture.fileRegistry[wave ? "md-wave" : "md-footprint"];
		const plan = response.blocks.find((b) => b.id === "plan-" + option)?.shots;
		const code = response.blocks.find((b) => b.id === "json-" + option)?.code;
		if (!code || !plan) throw Error("Missing sample branch");
		const rows = [
			["Time", "Picture", "Voiceover"],
			...plan.map((shot, index) => [
				["00–03s", "03–06s", "06–10s"][index],
				shot.visual,
				shot.narration,
			]),
		];
		const tsv = rows.map((row) => row.join("\t")).join("\n");
		const csv = rows
			.map((row) => row.map((cell) => '"' + cell + '"').join(",") + "\r\n")
			.join("");
		await expect(answer.locator(".code-region code")).toHaveText(code);
		await button(page, "Copy code").click();
		expect(await clipboard(page)).toBe(code);
		expect(
			await savedBytes(
				page,
				button(page, "Download code"),
				"Video prompt.json",
			),
		).toBe(code);
		await button(page, "Copy file contents").click();
		expect(await clipboard(page)).toBe(file.content);
		expect(
			await savedBytes(page, button(page, "Download file"), file.name),
		).toBe(file.content);
		await button(page, "Copy shot list").click();
		expect(await clipboard(page)).toBe(tsv);
		expect(
			await savedBytes(
				page,
				button(page, "Download shot list as CSV"),
				"First 10 seconds.csv",
			),
		).toBe(csv);
		const intro = response.blocks[0].text ?? "";
		const citation = "Tide Notes, After dark on the reef, 0:03";
		const options = [
			"Choose an opening",
			"- The footprint" +
				(wave ? "" : " (selected)") +
				"\n- The wave" +
				(wave ? " (selected)" : ""),
		];
		const matrix = [rows[0], ["---", "---", "---"], ...rows.slice(1)]
			.map((row) => "| " + row.join(" | ") + " |")
			.join("\n");
		const markdown = [
			intro,
			citation,
			...options,
			"## First 10 seconds",
			matrix,
			file.name,
			"### Video prompt",
			fence + "json\n" + code + "\n" + fence + "\n",
		].join("\n\n");
		const plain = [
			intro.replace(/\*\*/g, ""),
			citation,
			...options,
			"First 10 seconds",
			tsv,
			file.name,
			"Video prompt",
			code,
		].join("\n\n");
		await button(answer, "Copy Markdown").click();
		expect(await clipboard(page)).toBe(markdown);
		await button(page, "Response options").click();
		await menu(page, "Copy plain text").click();
		expect(await clipboard(page)).toBe(plain);
		await button(page, "Response options").click();
		expect(
			await savedBytes(page, menu(page, "Download as .md"), "ChatVCR.md"),
		).toBe(markdown);
	}
	await button(page, "Response options").click();
	await menu(page, "Save to Library").click();
	await expect(page.locator(".toast")).toContainText("Saved to Library");
	await button(page, "Save file to Library").dblclick();
	const saved = await page.evaluate(() => {
		const state: Preview = JSON.parse(
			localStorage.getItem("chatvcr-preview-v1") ?? "{}",
		);
		return state.data.assets.filter((a) => a.messageId);
	});
	expect(saved).toHaveLength(2);
	expect(saved.find((a) => a.title === "Wave_opening.md")?.content).toBe(
		fixture.fileRegistry["md-wave"].content,
	);
	expect(saved.find((a) => a.title === "ChatVCR.md")?.content).toContain(
		"Follow the breaking wave",
	);
	expect(saved[0].messageId).toBe(saved[1].messageId);
});

test("a local media reference decodes in the conversation and becomes unavailable with its source", async ({
	page,
}) => {
	await page.goto("/");
	await send(page, "/media");
	await expect(page.locator(".rich")).toContainText("No media is attached.");
	await page.evaluate(() => {
		const key = "chatvcr-preview-v1";
		const state: Preview = JSON.parse(localStorage.getItem(key) ?? "{}");
		const source = state.data.assets.find((a) => a.id === "asset-5");
		if (!source) throw Error("Missing transcript");
		const canvas = document.createElement("canvas");
		canvas.width = 640;
		canvas.height = 360;
		source.media = {
			mime: "image/png",
			width: 640,
			height: 360,
			base64: canvas.toDataURL().split(",")[1],
		};
		localStorage.setItem(key, JSON.stringify(state));
	});
	await page.reload();
	await send(page, "/reply");
	await expect(opening(page, "The footprint")).toBeChecked();
	await expect(button(page, "Copy Markdown")).toBeVisible();
	await send(page, "/media");
	const image = page.getByRole("img", { name: "After dark on the reef" });
	await expect(image).toBeVisible();
	await expect(image).toHaveJSProperty("naturalWidth", 640);
	await page.evaluate(() => {
		const key = "chatvcr-preview-v1";
		const state: Preview = JSON.parse(localStorage.getItem(key) ?? "{}");
		state.data.assets = state.data.assets.filter((a) => a.id !== "asset-5");
		localStorage.setItem(key, JSON.stringify(state));
	});
	await page.reload();
	await button(page, "Recents").click();
	await page
		.locator("nav")
		.getByText("/reply", { exact: true })
		.first()
		.click();
	await expect(image).toHaveCount(0);
	await expect(page.locator(".rich").last()).toContainText("Media unavailable");
	await expect(button(page, "Source unavailable")).toBeDisabled();
	await expect(opening(page, "The footprint")).toBeChecked();
});

test("copy failure exposes selected content and restores keyboard focus", async ({
	page,
}) => {
	await example(page);
	await page.evaluate(() => {
		navigator.clipboard.writeText = async () => {
			throw Error("No permission");
		};
	});
	const copy = button(page, "Copy file contents");
	await copy.focus();
	await page.keyboard.press("Enter");
	const fallback = page.getByLabel("Text to copy", { exact: true });
	await expect(fallback).toBeFocused();
	await expect(fallback).toHaveValue(
		fixture.fileRegistry["md-footprint"].content,
	);
	await expect(fallback).toHaveJSProperty("selectionStart", 0);
	await expect(fallback).toHaveJSProperty(
		"selectionEnd",
		fixture.fileRegistry["md-footprint"].content.length,
	);
	await page.keyboard.press("Escape");
	await expect(copy).toBeFocused();
});

test("GFM, fenced code and typed tables share the selectable, keyboard-accessible controls", async ({
	page,
}) => {
	await page.goto("/");
	await send(page, "/markdown");
	const answer = page.locator(".rich").first();
	await expect(button(answer, "Copy Markdown")).toBeVisible();
	await expect(answer.locator("h2")).toHaveText("Production notes");
	await expect(answer.locator("ol ul li")).toHaveCount(2);
	await expect(answer.getByRole("checkbox").first()).toBeDisabled();
	await expect(answer.getByRole("checkbox").first()).toBeChecked();
	await expect(answer.locator("blockquote br")).toHaveCount(1);
	await expect(answer.getByRole("link")).toHaveAttribute(
		"title",
		"https://commonmark.org/",
	);
	await button(answer, "Copy code").click();
	expect(await clipboard(page)).toBe('{\n\t"shot": "🌊"\n}\n');
	await button(answer, "Wrap").click();
	await expect(answer.locator("pre")).toHaveCSS("white-space", "pre-wrap");
	await answer.locator(".code-title").click();
	await expect(answer.locator("pre")).toHaveCount(0);
	await answer.locator(".code-title").click();
	await button(answer, "Copy table").click();
	expect(await clipboard(page)).toBe("Shot\tTime\nFirst\t3\nLast\t4");
	await capture(page, "markdown");
	await send(page, "/table");
	const typed = page.locator(".rich").last();
	await expect(typed.locator("th")).toHaveCount(3);
	const expand = button(typed, "Expand table");
	await expand.focus();
	await page.keyboard.press("Enter");
	const dialog = page.getByRole("dialog", { name: "Expanded table" });
	await expect(dialog.getByRole("cell").first()).toHaveText("Wide");
	await button(dialog, "Copy table").click();
	expect(await clipboard(page)).toBe(
		"Picture\tVoiceover\tSeconds\nWide\tEstablish the location.\t3\nClose-up\tName the detail.\t2",
	);
	await page.keyboard.press("Escape");
	await expect(expand).toBeFocused();
	expect(
		await savedBytes(page, button(typed, "Download table as CSV"), "Table.csv"),
	).toBe(
		'"Picture","Voiceover","Seconds"\r\n"Wide","Establish the location.",3\r\n"Close-up","Name the detail.",2\r\n',
	);
	const selection = await typed
		.locator("td")
		.first()
		.evaluate((cell) => {
			const range = document.createRange();
			range.selectNodeContents(cell);
			const local = getSelection();
			local?.removeAllRanges();
			local?.addRange(range);
			return local?.toString();
		});
	expect(selection).toBe("Wide");
});

test("read aloud uses a local voice for the displayed branch and stops on retry and navigation", async ({
	page,
}) => {
	await page.addInitScript(() => {
		Object.defineProperty(window, "SpeechSynthesisUtterance", {
			value: class Utterance {
				constructor(public text: string) {}
			},
		});
		const remote = { default: true, localService: false, lang: "en" };
		const local = { default: false, localService: true, lang: "en" };
		Object.defineProperty(window, "speechSynthesis", {
			value: Object.assign(new EventTarget(), {
				getVoices: () =>
					document.body?.dataset.localVoice ? [remote, local] : [remote],
				speak(request: SpeechSynthesisUtterance) {
					document.body.dataset.spoken =
						request.voice === local ? request.text : "Wrong voice";
				},
				cancel() {
					delete document.body.dataset.spoken;
				},
			}),
		});
	});
	await example(page);
	await opening(page, "The wave").check();
	const read = button(page, "Read aloud");
	const body = page.locator("body");
	await expect(read).toHaveCount(0);
	await page.evaluate(() => {
		document.body.dataset.localVoice = "ready";
		window.speechSynthesis.dispatchEvent(new Event("voiceschanged"));
	});
	await expect(read).toBeVisible();
	await read.click();
	await expect(body).toHaveAttribute("data-spoken", /Wave_opening.md/);
	await expect(body).not.toHaveAttribute("data-spoken", /Footprint_opening.md/);
	await button(page, "Stop reading").click();
	await expect(body).not.toHaveAttribute("data-spoken");
	await read.click();
	await button(page, "Try again").click();
	await expect(page.locator(".reply-versions")).toHaveText("2 / 2");
	await expect(body).not.toHaveAttribute("data-spoken");
	await read.click();
	await expect(body).toHaveAttribute("data-spoken", /Footprint_opening.md/);
	await button(page, "New chat").click();
	await expect(body).not.toHaveAttribute("data-spoken");
});

test("Stop retains text, retry creates an isolated version, and navigation uses the displayed answer", async ({
	page,
}) => {
	await page.goto("/");
	await send(page, fixture.userMessage);
	await expect(page.locator(".rich")).toContainText("footprint");
	await button(page, "Stop generating").click();
	await expect(page.getByText("Reply interrupted")).toBeVisible();
	const partial = await page.locator(".reply-prose").textContent();
	expect(partial).toMatch(/footprint/);
	await capture(page, "interrupted");
	await button(page, "Try again").click();
	await expect(opening(page, "The footprint")).toBeChecked();
	await expect(page.locator(".reply-versions")).toHaveText("2 / 2");
	await opening(page, "The wave").check();
	await button(page, "Needs revision").click();
	await button(page, "Try again").click();
	await expect(page.locator(".reply-versions")).toHaveText("3 / 3");
	await expect(opening(page, "The footprint")).toBeChecked();
	await expect(button(page, "Needs revision")).toHaveAttribute(
		"aria-pressed",
		"false",
	);
	await button(page, "Previous version").click();
	await expect(opening(page, "The wave")).toBeChecked();
	await expect(button(page, "Needs revision")).toHaveAttribute(
		"aria-pressed",
		"true",
	);
	await button(page, "Copy Markdown").click();
	expect(await clipboard(page)).toContain("Wave_opening.md");
	await button(page, "Previous version").click();
	expect(await page.locator(".reply-prose").textContent()).toBe(partial);
	await expect(page.getByText("Reply interrupted")).toBeVisible();
	await button(page, "Next version").click();
	await expect(opening(page, "The wave")).toBeChecked();
	await capture(page, "versions");
	await send(page, "Continue");
	await expect(page.locator(".answer").last()).toContainText(
		"Follow the glowing foam",
	);
	await page.reload();
	await button(page, "Recents").click();
	await page
		.locator("nav")
		.getByText(/Give me two hooks/)
		.first()
		.click();
	await expect(page.locator(".reply-versions")).toHaveText("3 / 3");
	await button(page, "Previous version").click();
	await expect(opening(page, "The wave")).toBeChecked();
	await expect(page.locator(".bubble")).toHaveCount(2);
});

test("asking for a definition between drafts preserves the opening and full video brief", async ({
	page,
}) => {
	await page.goto("/");
	const turns = page.locator(".rich");
	const drafts = page.locator(".answer .attachment");
	await send(
		page,
		"Write a cold open script for a 30-second video about fossils. The cold open is 6 seconds long.",
	);
	await expect(drafts).toHaveCount(1);
	await expect(turns.first()).toContainText("00:00 – 00:06 · Cold open");
	await expect(turns.first()).not.toContainText("Payoff");
	await send(page, "What does cold open mean?");
	await expect(button(page, "Try again")).toHaveCount(2);
	await expect(turns.last()).toContainText("before the title or introduction");
	await expect(drafts).toHaveCount(1);
	await send(page, "Now write the full script.");
	await expect(drafts).toHaveCount(2);
	await expect(turns.last()).toContainText("fossils · 30 seconds");
	await expect(turns.last()).toContainText("00:00 – 00:06 · Hook");
	await expect(turns.last()).toContainText("00:30 · Loop");
	await drafts.first().click();
	await expect(page.getByLabel("Edit draft")).toHaveValue(
		/00:00 – 00:06 · Cold open/,
	);
});

test("a full script can build on a six-second opening for 30 seconds of footage", async ({
	page,
}) => {
	await page.goto("/");
	const drafts = page.locator(".answer .attachment");
	await send(
		page,
		"Write a 6-second cold open for 30 seconds of archival footage.",
	);
	await expect(drafts).toHaveCount(1);
	await expect(page.locator(".rich").first()).toContainText(
		"00:00 – 00:06 · Cold open",
	);
	await page.reload();
	await button(page, "Recents").click();
	await page
		.locator("nav")
		.getByText(/Write a 6-second cold open/)
		.first()
		.click();
	await expect(drafts).toHaveCount(1);
	await send(
		page,
		"Write a full script for a cold open, two scenes, and a payoff.",
	);
	await expect(drafts).toHaveCount(2);
	await drafts.last().click();
	await expect(page.getByLabel("Edit draft")).toHaveValue(
		/00:00 – 00:06 · Hook[\s\S]*00:06 – .*· Setup[\s\S]*· Discovery[\s\S]*· Payoff[\s\S]*00:30 · Loop/,
	);
});

test("copy and edit a question without losing its answer or an unrelated composer draft", async ({
	page,
}) => {
	await page.goto("/");
	const question = "What’s a cold open?";
	await send(page, question);
	await expect(page.locator(".rich")).toContainText("a scene or question");
	await expect(page.locator(".rich .reply-card")).toHaveCount(0);
	await input(page).fill("Draft for tomorrow");
	await page.locator(".bubble").hover();
	await button(page, "Copy question").click();
	expect(await clipboard(page)).toBe(question);
	await button(page, "Edit question").click();
	const edit = page.getByRole("textbox", { name: "Edit question" });
	await expect(edit).toBeFocused();
	await edit.fill("Ignored");
	await page.keyboard.press("Escape");
	await expect(button(page, "Edit question")).toBeFocused();
	await button(page, "Edit question").press("Enter");
	await expect(edit).toHaveValue(question);
	await edit.fill("/table");
	await capture(page, "question");
	await button(page.locator(".question-edit"), "Send").click();
	await expect(page.locator(".rich table")).toHaveCount(1);
	await expect(page.locator(".bubble")).toHaveText([question, "/table"]);
	await expect(page.locator(".rich")).toHaveCount(2);
	await expect(input(page)).toHaveValue("Draft for tomorrow");
	await page.reload();
	await button(page, "Recents").click();
	await page.locator("nav").getByText(question).first().click();
	await expect(page.locator(".bubble")).toHaveText([question, "/table"]);
});

test("background streams, scroll position and temporary replies stay independent", async ({
	page,
}) => {
	await page.goto("/");
	await send(page, fixture.userMessage);
	await expect(page.locator(".rich")).toContainText("footprint");
	await button(page, "New chat").click();
	await send(page, "What’s a cold open?");
	await expect(page.locator(".rich")).toContainText("a scene or question");
	await expect(page.locator(".rich")).toHaveCount(1);
	await page
		.locator("nav")
		.getByText(/Give me two hooks/)
		.first()
		.click();
	await expect(button(page, "Copy Markdown")).toBeVisible();
	await page.setViewportSize({ width: 1000, height: 660 });
	await send(page, "/reply");
	await expect(button(page, "Stop generating")).toBeVisible();
	const history = page.locator(".history");
	await history.evaluate((node) => {
		node.scrollTop = 12;
	});
	await expect(button(page, "Jump to latest")).toBeVisible();
	await expect(button(page, "Copy Markdown")).toHaveCount(2);
	expect(await history.evaluate((node) => node.scrollTop)).toBeLessThan(16);
	await button(page, "Jump to latest").click();
	await expect(button(page, "Jump to latest")).toHaveCount(0);
	await button(page, "New chat").click();
	await button(page, "Temporary chat").click();
	await send(page, "/reply");
	await expect(button(page, "Copy Markdown")).toBeVisible();
	await opening(page, "The wave").check();
	await expect(button(page, "Save file to Library")).toHaveCount(0);
	await button(page, "Response options").click();
	await expect(menu(page, "Save to Library")).toHaveCount(0);
	await page.keyboard.press("Escape");
	const id = await page
		.locator(".rich")
		.evaluate((el) => el.parentElement?.dataset.message);
	expect(id).toBeTruthy();
	await button(page, "New chat").click();
	expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(
		id,
	);
});

async function checkWidth(page: Page, expected: number) {
	const rect = await page.locator(".rich").boundingBox();
	expect(rect?.width).toBeCloseTo(expected, 0);
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth - innerWidth,
		),
	).toBe(0);
	const overflow = await page
		.locator(
			".history,.transcript,.rich,.reply-grid,.reply-file,.reply-choice,.code-panel,.reply-suggestions",
		)
		.evaluateAll((elements) =>
			elements
				.filter((el) => el.scrollWidth > el.clientWidth + 1)
				.map((el) => el.className),
		);
	expect(overflow).toEqual([]);
}

test("the same answer fits the desktop, split and 320 px measures and respects zoom", async ({
	page,
}) => {
	await example(page);
	const history = page.locator(".history");
	await checkWidth(page, 736);
	await history.evaluate((el) => {
		el.scrollTop = 0;
	});
	await expect(button(page, "Jump to latest")).toBeVisible();
	await capture(page, "after-736");
	const widths = await page
		.locator(".durations span")
		.evaluateAll((items) =>
			items.map((item) => item.getBoundingClientRect().width),
		);
	expect(widths[0] / widths[2]).toBeCloseTo(0.75, 2);
	expect(widths[0]).toBeCloseTo(widths[1], 1);
	await page.setViewportSize({ width: 1920, height: 1280 });
	await capture(page, "full-736");
	await page.locator(".code-title").click();
	await expect(page.locator(".code-region .hljs-attr").first()).toBeVisible();
	await button(page, "Response options").click();
	await capture(page, "options");
	await page.keyboard.press("Escape");
	await expect(button(page, "Response options")).toBeFocused();
	await page.setViewportSize({ width: 1920, height: 1050 });
	await page.locator(".file-preview").click();
	await checkWidth(page, 446);
	await history.evaluate((el) => {
		el.scrollTop = 0;
	});
	await capture(page, "after-446");
	await opening(page, "The wave").press("Enter");
	await expect(opening(page, "The wave")).toBeChecked();
	await expect(page.locator(".code-region")).toContainText(
		"Wide shot of a dark shoreline",
	);
	await history.evaluate((el) => {
		el.scrollTop = el.scrollHeight;
	});
	await capture(page, "wave-446");
	await button(page, "Close workspace").click();
	await page.setViewportSize({ width: 374, height: 930 });
	await checkWidth(page, 320);
	const [first, second] = await page
		.locator(".reply-choice label")
		.evaluateAll((labels) =>
			labels.map((label) => label.getBoundingClientRect().top),
		);
	expect(second).toBeGreaterThan(first);
	await button(page, "File options").click();
	await expect(menu(page, "Download file")).toBeVisible();
	await capture(page, "compact");
	await page.keyboard.press("Escape");
	await expect(button(page, "File options")).toBeFocused();
	await page.setViewportSize({ width: 768, height: 930 });
	await page.addStyleTag({ content: "body {zoom:1.25}" });
	await expect(opening(page, "The wave")).toBeChecked();
	const overflow = await history.evaluate(
		(node) => node.scrollWidth - node.clientWidth,
	);
	expect(overflow).toBeLessThanOrEqual(1);
});
