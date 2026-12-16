import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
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
	await input(page).fill("Turn this storyboard into video prompts");
	await input(page).press("Enter");
	await page.locator(".answer .attachment").click();
	const prompts = page.getByLabel("Edit draft");
	await expect(prompts).toHaveValue(/Boot lands\. Sand flashes blue\./);
	await expect(prompts).toHaveValue(/00:37 – 00:45 · 8 seconds/);
	await expect(prompts).toHaveValue(/Return to the first footprint\./);
	await capture(page, "storyboard-prompts");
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
