import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import type { Preview } from "../src/data/preview";
const sample: { question: string; expectedExcerpt: string } = JSON.parse(
	readFileSync("fixtures/reference-test.json", "utf8"),
);
const button = (page: Page, name: string) =>
	page.getByRole("button", { name, exact: true });
const input = (page: Page) =>
	page.getByRole("textbox", { name: "Message", exact: true });
async function capture(page: Page, name: string) {
	await page.mouse.move(1000, 100);
	await page.screenshot({
		path: `test-results/${name}.png`,
		animations: "disabled",
	});
}
async function study(page: Page) {
	await page.goto("/");
	await button(page, "Recents").click();
	await page.locator("nav").getByText("Channels").click();
	await page.getByRole("button", { name: /^Tide Notes/ }).click();
	for (const name of ["Ask in Chat", "Use in Work"]) {
		const action = button(page, name);
		const foreground = await action.evaluate(
			(el) => getComputedStyle(el).color,
		);
		await expect(action.locator(".icon")).toHaveCSS("color", foreground);
	}
	await capture(page, "15-channels");
	await button(page, "Ask in Chat").click();
	await expect(input(page)).toBeFocused();
	await expect(button(page, "Remove Tide Notes")).toBeVisible();
	await capture(page, "14-chat-reference");
	await button(page, sample.question).click();
	await expect(input(page)).toHaveValue(sample.question);
	await expect(page.locator("[data-chat]")).toHaveCount(12);
	await input(page).press("Enter");
	await expect(
		page.getByText(sample.expectedExcerpt, { exact: false }),
	).toBeVisible();
	await capture(page, "cited-research");
}
test("Tide Notes uses only the selected two openings, removes one and starts clean", async ({
	page,
}) => {
	await study(page);
	for (const [i, title] of [
		"After dark on the reef",
		"The light under the waves",
	].entries()) {
		await button(page, `${title} 00:00`).click();
		const dialog = page.getByRole("dialog");
		await expect(dialog).toContainText(
			i ? "A wave is about" : "Watch the sand",
		);
		await expect(dialog.getByRole("button", { name: /00:00/ })).toHaveAttribute(
			"aria-current",
			"true",
		);
		const timestamps = dialog.locator(".moment");
		await expect(timestamps).toHaveCount(3);
		const wrapped = await timestamps.evaluateAll((labels) =>
			labels
				.filter(
					(label) =>
						label.clientHeight >
							Number.parseFloat(getComputedStyle(label).lineHeight) ||
						label.scrollWidth > label.clientWidth,
				)
				.map((label) => label.textContent),
		);
		expect(wrapped).toEqual([]);
		await capture(page, `excerpt-${i}`);
		await page.keyboard.press("Escape");
		await expect(button(page, `${title} 00:00`)).toBeFocused();
	}
	await button(page, "Remove After dark on the reef").click();
	await input(page).fill(sample.question);
	await input(page).press("Enter");
	await expect(page.locator(".answer")).toHaveCount(2);
	await expect(page.locator(".answer").last().locator(".citation")).toHaveCount(
		1,
	);
	await expect(page.locator(".answer").last()).not.toContainText(
		"After dark on the reef",
	);
	await button(page, "New chat").click();
	await expect(page.locator(".reference")).toHaveCount(0);
	await expect(input(page)).toHaveValue("");
});
test("the saved ocean chat restores both excerpts and remembers an explicit removal", async ({
	page,
}) => {
	await page.goto("/");
	await button(page, "Recents").click();
	await button(page, "Why the ocean glows").click();
	await button(page, "ChatVCR Work").click();
	await input(page).fill(sample.question);
	await input(page).press("Enter");
	await expect(page.locator(".citations button")).toHaveCount(2);
	await expect(page.locator(".answer").last()).toContainText(
		sample.expectedExcerpt,
	);
	// Older profiles kept the selection on the turns but not the thread index.
	await page.evaluate(() => {
		const key = "chatvcr-preview-v1";
		const state = JSON.parse(localStorage.getItem(key) ?? "{}");
		const chat = state.data.chats.find(
			(item: { id: string }) => item.id === "chat-1",
		);
		chat.references = [];
		localStorage.setItem(key, JSON.stringify(state));
	});
	await page.reload();
	await button(page, "Recents").click();
	await button(page, "Why the ocean glows").click();
	await button(page, "Remove After dark on the reef").click();
	await button(page, "Remove The light under the waves").click();
	await input(page).fill(sample.question);
	await input(page).press("Enter");
	await expect(page.locator(".answer").last()).toContainText(
		"I need a transcript",
	);
	await page.reload();
	await button(page, "Recents").click();
	await button(page, "Why the ocean glows").click();
	await expect(page.locator(".answer").last()).toContainText(
		"I need a transcript",
	);
	await expect(page.locator(".reference")).toHaveCount(0);
});
async function twoStoryboards(page: Page) {
	await page.goto("/");
	const first = "Write a 15-second horizontal storyboard about fireflies.";
	const latest = "Write a 60-second vertical storyboard about fossils.";
	const turns = page.locator(".rich");
	for (const text of [first, latest]) {
		await input(page).fill(text);
		await input(page).press("Enter");
		await expect(button(page, "Try again")).toHaveCount(text === first ? 1 : 2);
	}
	await expect(turns.last()).toContainText("fossils · 60 seconds · 9:16");
	return { first, turns };
}

async function reopenAndDraft(page: Page, title: string) {
	await page.reload();
	await button(page, "Recents").click();
	await page.locator("nav").getByText(title).first().click();
	await expect(page.locator(".reply-versions")).toHaveText("2 / 2");
	await input(page).fill("Now write the script");
	await input(page).press("Enter");
	const turns = page.locator(".rich");
	await expect(turns).toHaveCount(3);
	await expect(turns.last()).toContainText("fossils · 60 seconds · 9:16");
}

test("retrying an earlier storyboard keeps the current Work brief after reload", async ({
	page,
}) => {
	const { first, turns } = await twoStoryboards(page);
	await button(page, "Try again").first().click();
	await expect(page.locator(".reply-versions")).toHaveText("2 / 2");
	await expect(turns.first()).toContainText("fireflies · 15 seconds · 16:9");
	const chat = await page.evaluate((title) => {
		const data: Preview = JSON.parse(
			localStorage.getItem("chatvcr-preview-v1") ?? "{}",
		);
		return data.data.chats.find((c) => c.title === title);
	}, first);
	expect(chat?.outputs[0].brief?.topic).toBe("fireflies");
	expect(chat?.brief?.topic).toBe("fossils");
	await reopenAndDraft(page, first);
});

test("stopping a retry preserves the last completed brief for that prompt after reload", async ({
	page,
}) => {
	const { first, turns } = await twoStoryboards(page);
	await page.clock.install();
	await page.clock.pauseAt(new Date(Date.now() + 10000));
	await button(page, "Try again").last().press("Enter");
	await button(page, "Stop generating").press("Enter");
	await expect(turns.last()).toContainText("Reply interrupted");
	await page.clock.resume();
	await reopenAndDraft(page, first);
	await expect(turns.nth(1)).toContainText("Reply interrupted");
});

test("Work uses the selected Library storyboard to produce video prompts", async ({
	page,
}) => {
	await page.goto("/");
	await page.locator("nav").getByText("Library").click();
	await button(page, "Visuals").click();
	await page
		.locator(".library-row")
		.filter({ hasText: "Five-shot storyboard" })
		.click();
	await button(page, "Use in Work").click();
	await input(page).fill("Make video prompts from the attached storyboard");
	await input(page).press("Enter");
	await expect(page.locator(".answer .attachment")).toHaveCount(1);
	await page.locator(".answer .attachment").click();
	const prompts = page.getByLabel("Edit draft");
	await expect(prompts).toHaveValue(/Boot lands\. Sand flashes blue\./);
	await expect(prompts).toHaveValue(/00:37 – 00:45 · 8 seconds/);
	await expect(prompts).toHaveValue(/Return to the first footprint\./);
	await capture(page, "storyboard-prompts");
});
test("a saved storyboard edit drives the shot table and the next video prompts after reload", async ({
	page,
}) => {
	await page.goto("/");
	await input(page).fill(
		"Make a horizontal 45-second storyboard about the ocean",
	);
	await input(page).press("Enter");
	await page.locator(".answer .attachment").click();
	const editor = page.getByLabel("Edit draft");
	const original = await editor.inputValue();
	const replacement = "A red crab crosses the frame.";
	await editor.fill(
		original.replace("A boot lifts", "16:9 close-up of a boot lifting"),
	);
	await expect(page.locator(".editor tbody tr")).toHaveCount(5);
	await expect(page.locator(".editor tbody tr").first()).toContainText(
		"16:9 close-up",
	);
	await expect(button(page, "Save to Library")).toBeEnabled();
	await capture(page, "aspect-ratio-action");
	await editor.fill(original.replace("00:37 – 00:45", "00:37 00:45"));
	await expect(page.locator(".editor [role=alert]")).toContainText(
		"time range",
	);
	await expect(button(page, "Save to Library")).toBeDisabled();
	await editor.fill(original.replace("00:03", "00:04"));
	await expect(page.locator(".editor [role=alert]")).toContainText(
		"contiguous",
	);
	await expect(button(page, "Save to Library")).toBeDisabled();
	for (const changed of [
		original.replace("A single step · ", ""),
		original.replace("Tilt up", "Tilt · up"),
	]) {
		await editor.fill(changed);
		await expect(page.locator(".editor [role=alert]")).toContainText("S1");
		await expect(button(page, "Save to Library")).toBeDisabled();
	}
	await editor.fill(
		original
			.replace(
				"A boot lifts from wet sand, leaving a spark of blue.",
				replacement,
			)
			.replace("Tilt up", "Dolly left")
			.replace("A single step", ""),
	);
	await expect(page.locator(".editor tbody tr").first()).toContainText(
		replacement,
	);
	await page.getByLabel("Draft title").fill("Crab revision");
	await button(page, "Save to Library").click();
	await expect(page.getByRole("status")).toContainText("Saved");
	await page.reload();
	await page.locator("nav").getByText("Library").click();
	const revision = page
		.locator(".library-row")
		.filter({ hasText: "Crab revision" });
	await revision.click();
	await expect(page.getByRole("dialog")).toContainText(replacement);
	await button(page, "Edit in workspace").click();
	await expect(page.locator(".editor tbody tr").first()).toContainText(
		replacement,
	);
	await button(page, "Close workspace").click();
	await page.locator("nav").getByText("Library").click();
	await revision.click();
	await button(page, "Use in Work").click();
	await input(page).fill(
		"Turn this storyboard into video prompts with the camera on a tripod",
	);
	await input(page).press("Enter");
	await page.locator(".answer .attachment").click();
	await expect(editor).toHaveValue(/A red crab crosses the frame/);
	await expect(editor).toHaveValue(/S1 · 16:9/);
	await expect(editor).toHaveValue(/00:00 – 00:03 · 3 seconds · Dolly left/);
	await expect(editor).not.toHaveValue(/A boot lifts/);
	await expect(editor).not.toHaveValue(/A single step/);
	await expect(editor).toHaveValue(/Cut on the lift/);
	await capture(page, "edited-shot-prompts");
	await button(page, "Close workspace").click();
	await input(page).fill("Turn this storyboard into vertical image prompts");
	await input(page).press("Enter");
	await expect(page.locator(".answer").last()).toContainText("S1 · 9:16");
	const thread = await page
		.locator(".chat-title[aria-current=true]")
		.getAttribute("title");
	if (!thread) throw Error("Missing conversion thread");
	await page.reload();
	await button(page, "Recents").click();
	await button(page, thread).click();
	await expect(page.locator(".answer").last()).toContainText("S1 · 9:16");
	await input(page).fill("Now make video prompts");
	await input(page).press("Enter");
	await expect(page.locator(".answer .attachment")).toHaveCount(3);
	await page.locator(".answer .attachment").last().click();
	await expect(editor).toHaveValue(/S1 · 9:16/);
	await expect(editor).toHaveValue(/A red crab crosses the frame/);
	await capture(page, "vertical-follow-up");
});
test("carry evidence to Work, edit the voice and reopen its source after reload", async ({
	page,
}) => {
	await study(page);
	const brief = "Write a 45-second vertical Short.";
	await input(page).fill(brief);
	await button(page, "ChatVCR Chat").click();
	await expect(button(page, "ChatVCR Work")).toBeVisible();
	await expect(input(page)).toHaveValue(brief);
	await expect(page.locator(".reference")).toHaveCount(2);
	await input(page).press("Enter");
	const draft = page.locator(".answer").last();
	await expect(draft).toContainText("Narrator direction");
	await capture(page, "work-draft");
	await draft
		.getByRole("button", { name: /Storyboard/ })
		.first()
		.click();
	await expect(page.locator(".workspace")).toContainText("00:37 – 00:45");
	await capture(page, "open-storyboard");
	await button(page, "Close workspace").click();
	await draft
		.getByRole("button", { name: /Narrator direction/ })
		.first()
		.click();
	const editor = page.getByLabel("Edit draft", { exact: true });
	await editor.fill("Warm and unhurried. Pause twice at the shoreline.");
	await capture(page, "narrator-editor");
	await button(page, "Save to Library").click();
	await expect(page.getByRole("status")).toContainText("Saved");
	await page.reload();
	await page.locator("nav").getByText("Library").click();
	await button(page, "Voice").click();
	await page.locator(".library-row").first().click();
	await expect(page.getByRole("dialog")).toContainText("Pause twice");
	await capture(page, "saved-voice");
	await button(page, "Open original conversation").click();
	await expect(page.locator(".bubble").first()).toHaveText(sample.question);
	await button(page, "New chat").click();
	await page.locator("nav").getByText("Library").click();
	await button(page, "Voice").click();
	await page.locator(".library-row").first().click();
	await button(page, "Use in Work").click();
	await expect(input(page)).toBeFocused();
	await input(page).fill("Write voice direction for a video about birds");
	await input(page).press("Enter");
	await expect(page.locator(".answer")).toContainText("Pause twice");
	await capture(page, "reuse-voice");
});
