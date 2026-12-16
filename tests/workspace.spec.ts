import { expect, test, type Page } from "@playwright/test";
const button = (page: Page, name: string) =>
	page.getByRole("button", { name, exact: true });
const browse = (page: Page, name: string) =>
	page.locator("nav").getByRole("button", { name, exact: true }).click();
const message = (page: Page) => page.locator(".composer textarea");
const ocean = "Why the ocean glows";
const sidebar = (page: Page) => page.locator("nav");
async function choose(page: Page, group: string, option: string) {
	await button(page, "Filter").click();
	await page.getByRole("menuitem", { name: group, exact: true }).hover();
	await page
		.getByRole("menuitemcheckbox", { name: option, exact: true })
		.click();
}
test.beforeEach(async ({ page }) => {
	await page.goto("/");
	await button(page, "Recents").click();
});
test("open all thirteen fixture previews, use every source group and keep the chat draft", async ({
	page,
}) => {
	await browse(page, ocean);
	await message(page).fill("keep this brief");
	await button(page, "Tasks").click();
	const tasks = page.locator(".tasks");
	const files = tasks.locator(".file:has(.type)");
	await expect(files).toHaveCount(6);
	await button(page, "Show 7 more").click();
	const names = await files.locator(".truncate").allTextContents();
	expect(names).toHaveLength(13);
	for (const [i, title] of names.entries()) {
		if (i) {
			await button(page, "Tasks").click();
			if (i >= 6) await button(page, "Show 7 more").click();
		}
		await files.nth(i).click();
		await expect(page.getByLabel("Draft title")).toHaveValue(title);
		await expect(page.locator(".editor")).toContainText("Fixture preview");
		await expect(page.getByLabel("Edit draft")).not.toHaveValue("");
		await button(page, "Close workspace").click();
	}
	await button(page, "Tasks").click();
	await tasks.getByText("Library", { exact: true }).click();
	await tasks.getByText("Maya · Character sheet").click();
	await expect(page.getByRole("dialog")).toContainText("yellow rain jacket");
	await page.keyboard.press("Escape");
	await tasks.getByText("Transcripts", { exact: true }).click();
	await tasks.getByText("After dark on the reef").click();
	await page.getByRole("button", { name: /00:03/ }).click();
	await expect(page.locator('dialog [aria-current="true"]')).toContainText(
		"00:03",
	);
	await page.keyboard.press("Escape");
	await tasks.getByText("Channels", { exact: true }).click();
	await tasks.getByText("Tide Notes").click();
	await expect(page.locator(".channel-details")).toContainText("Recent videos");
	await button(page, "Close Channels").click();
	await expect(button(page, "Tasks")).toBeFocused();
	await expect(message(page)).toHaveValue("keep this brief");
	await expect(page.locator(".title")).toHaveText(ocean);
});
test("copying a storyboard includes all panels, timed shots and production notes", async ({
	page,
}) => {
	await browse(page, ocean);
	const answer = page
		.locator(".answer")
		.filter({ has: page.locator(".comparison") });
	await page.evaluate(() => {
		let copied = "";
		Object.defineProperty(navigator, "clipboard", {
			value: {
				writeText: async (value: string) => {
					copied = value;
				},
				readText: async () => copied,
			},
		});
	});
	await answer.getByRole("button", { name: "Copy answer" }).click();
	const text = await page.evaluate(() => navigator.clipboard.readText());
	for (const line of await answer
		.locator(".comparison b, .comparison > div > div, td, p")
		.allTextContents()) {
		expect(text).toContain(line);
	}
});
test("restore the scroll anchor and side chat across collections, tabs and width changes", async ({
	page,
}) => {
	await browse(page, ocean);
	await button(page, "Open workspace").click();
	await button(page, "Side chat").click();
	const side = page.getByLabel("Side chat message");
	await side.fill("What makes this hook work?");
	await side.press("Enter");
	await expect(page.locator(".side-chat")).toContainText("Demo response");
	await page.screenshot({ path: "test-results/side-chat.png" });
	await side.fill("my separate draft");
	await message(page).fill("main chat draft");
	const history = page.locator(".history");
	await history.evaluate((el) => {
		el.scrollTop = 130;
	});
	await expect(button(page, "Jump to latest")).toBeVisible();
	await browse(page, "Channels");
	await button(page, "Open Library").click();
	await page.keyboard.press("Escape");
	await expect(side).toHaveValue("my separate draft");
	await expect(message(page)).toHaveValue("main chat draft");
	await expect
		.poll(() => history.evaluate((el) => el.scrollTop))
		.toBeCloseTo(130, 0);
	await page.locator(".tab.active").getByLabel("New tab").click();
	await button(page, "Script").click();
	await expect(page.getByLabel("Edit draft")).toHaveValue(/Maya/);
	await page.locator(".tab.active").getByLabel("Close tab").click();
	await expect(side).toHaveValue("my separate draft");
	await button(page, "Close workspace").click();
	await expect
		.poll(() => history.evaluate((el) => el.scrollTop))
		.toBeCloseTo(130, 0);
	await button(page, "Jump to latest").click();
	await expect(page.getByText("Open voice direction")).toBeInViewport();
});
test("a temporary side chat uses the private conversation's last submitted excerpts", async ({
	page,
}) => {
	await button(page, "Temporary chat").click();
	await browse(page, "Channels");
	await page.locator(".channel-head").first().click();
	await button(page, "Ask in Chat").click();
	await message(page).fill("Compare these two private hooks");
	await message(page).press("Enter");
	await expect(page.locator(".citations button")).toHaveCount(2);
	await button(page, "Open workspace").click();
	await button(page, "Side chat").click();
	const side = page.getByLabel("Side chat message");
	await side.fill("Compare the private openings");
	await side.press("Enter");
	await expect(page.locator(".side-chat")).toContainText(
		"Both open on the glow",
	);
	await browse(page, "New chat");
	await expect(page.locator(".reference")).toHaveCount(0);
	expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toMatch(
		/private (hooks|openings)/,
	);
});
test("temporary workspace edits and side chat disappear without losing regular drafts", async ({
	page,
}) => {
	await button(page, "Open workspace").click();
	await button(page, "Script").click();
	const editor = page.getByLabel("Edit draft");
	await editor.fill("Regular unsaved draft");
	await button(page, "Temporary chat").click();
	await expect(page.locator(".workspace")).toHaveCount(1);
	await expect(page.getByRole("searchbox")).toBeVisible();
	await message(page).fill("Write a script about a temporary voyage");
	await message(page).press("Enter");
	await page.locator(".answer .attachment").first().click();
	await editor.fill("Private unsaved draft");
	await expect(button(page, "Save to Library")).toHaveCount(0);
	await button(page, "New tab").click();
	await button(page, "Side chat").click();
	await page.getByLabel("Side chat message").fill("Private side draft");
	await browse(page, "New chat");
	await expect(page.locator(".workspace")).toHaveCount(1);
	await expect(editor).toHaveValue("Regular unsaved draft");
	await button(page, "Temporary chat").click();
	await expect(page.getByRole("searchbox")).toHaveValue("");
	await expect(page.locator(".tab")).toHaveCount(1);
	expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toMatch(
		/Private (unsaved|side) draft|temporary voyage/,
	);
});
test("closing a collection keeps focus in a composer selected before the next frame", async ({
	page,
}) => {
	await browse(page, ocean);
	await page.clock.install();
	await page.clock.pauseAt(new Date(Date.now() + 10000));
	const input = message(page);
	for (const view of ["Channels", "Library"]) {
		await browse(page, view);
		await button(page, `Close ${view}`).click();
		await input.focus();
		await page.clock.runFor(32);
		await expect(input).toBeFocused();
		await page.keyboard.insertText(view);
		await expect(input).toHaveValue(view);
		await input.clear();
	}
});
test("select one video, keep the selection on mode switch, unlink and preserve history", async ({
	page,
}) => {
	await browse(page, "Channels");
	await page.locator(".channel-head").first().click();
	await button(page, "Ask in Chat").click();
	await expect(button(page, "Remove Tide Notes")).toBeVisible();
	await button(page, "Tide Notes").click();
	await page.locator(".video").last().click();
	await expect(button(page, "Ask in Chat")).toBeDisabled();
	await expect(button(page, "Use in Work")).toBeDisabled();
	await page.locator(".video").first().click();
	await button(page, "Ask in Chat").click();
	await expect(button(page, "Remove Tide Notes")).toHaveCount(0);
	await expect(button(page, "Remove After dark on the reef")).toBeVisible();
	const input = message(page);
	await input.fill("Compare the hooks");
	await input.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(2, 8));
	await button(page, "Work").click();
	await button(page, "Chat").click();
	expect(
		await input.evaluate((el: HTMLTextAreaElement) => [
			el.selectionStart,
			el.selectionEnd,
		]),
	).toEqual([2, 8]);
	await input.press("Enter");
	await expect(page.locator(".citations button")).toHaveCount(1);
	await choose(page, "Organize sidebar", "By channel");
	await expect(sidebar(page).getByText("Tide Notes")).toBeVisible();
	await expect(sidebar(page).getByText("No channel")).toBeVisible();
	await browse(page, "Channels");
	await button(page, "Manage Tide Notes").click();
	await page.getByRole("menuitem", { name: "Unlink channel" }).click();
	await button(page, "Cancel").click();
	await expect(page.locator(".channel-head")).toHaveCount(3);
	await button(page, "Manage Tide Notes").click();
	await page.getByRole("menuitem", { name: "Unlink channel" }).click();
	await button(page, "Unlink").click();
	await button(page, "Close Channels").click();
	await expect(page.locator(".citations button")).toBeDisabled();
	await expect(page.locator(".citations")).toContainText(
		"After dark on the reef 00:00 · Unavailable",
	);
	await expect(sidebar(page).getByText("Tide Notes")).toHaveCount(0);
	await input.fill("Compare the hooks");
	await expect(input).toHaveValue("Compare the hooks");
	await expect(button(page, "Send")).toBeVisible();
	await input.press("Enter");
	await expect(page.locator(".bubble")).toHaveCount(2);
	await expect(page.locator(".answer")).toHaveCount(2);
	await expect(page.locator(".answer").last()).toContainText("unavailable");
	await expect(page.locator(".answer").last().locator(".citation")).toHaveCount(
		0,
	);
});
test("save an output from the response menu and find the revision from an offline tab", async ({
	page,
}) => {
	await browse(page, ocean);
	await page.context().setOffline(true);
	await button(page, "Response options").first().click();
	await page.getByRole("menuitem", { name: "Save to Library" }).hover();
	await page.getByRole("menuitem", { name: "Narrator_direction.md" }).click();
	await expect(page.getByRole("status")).toContainText("Saved to Library");
	await button(page, "Open workspace").click();
	await page.getByRole("searchbox").fill("Narrator_direction");
	await page.locator(".workspace .results button").first().click();
	await expect(page.getByLabel("Edit draft")).toHaveValue(/125 words/);
	await button(page, "Close workspace").click();
	await browse(page, "Library");
	await button(page, "Voice").click();
	await expect(page.locator(".library-row")).toHaveCount(2);
	await page.locator(".library-row").first().click();
	await button(page, "Open original conversation").click();
	await expect(page.locator(".title")).toHaveText(ocean);
});
test("resync only ready excerpts, report partial coverage, retry and keep independent copies", async ({
	page,
}) => {
	await browse(page, "Channels");
	await button(page, "Manage Tide Notes").click();
	await page.getByRole("menuitem", { name: "Resync" }).click();
	await page.locator(".channel-head").first().click();
	await expect(page.locator(".channel-row").first()).toContainText(
		"Partial 2/24",
	);
	await page.locator(".video").last().click();
	await expect(button(page, "Use in Work")).toBeDisabled();
	await page.locator(".video").last().click();
	await button(page, "Retry").click();
	await button(page, "Ask in Chat").click();
	await message(page).fill("Compare the two openings");
	await message(page).press("Enter");
	await expect(page.locator(".answer")).toContainText("2 of 24");
	await page.locator(".citations button").first().click();
	await button(page, "Keep independent copy").click();
	await page.keyboard.press("Escape");
	await browse(page, "Channels");
	await button(page, "Manage Tide Notes").click();
	await page.getByRole("menuitem", { name: "Unlink channel" }).click();
	await button(page, "Unlink").click();
	await button(page, "Close Channels").click();
	await expect(page.locator(".citations button").first()).toBeEnabled();
	await expect(page.locator(".citations button").last()).toBeDisabled();
	await browse(page, ocean);
	await expect(button(page, "Tide Notes · Unavailable")).toBeDisabled();
	await button(page, "Open workspace").click();
	await page.getByRole("searchbox").fill("the first flash starts");
	await expect(page.getByText("No matching files")).toBeVisible();
	await page.getByRole("searchbox").fill("each step leaves");
	await expect(page.locator(".results")).toContainText(
		"After dark on the reef",
	);
});
test("active filter choices persist and a move preserves project, attachments, and selected draft", async ({
	page,
}) => {
	await browse(page, ocean);
	await message(page).fill("A new idea");
	const row = page.locator('[data-chat="chat-1"]');
	await row.hover();
	await row.getByLabel("More options").click();
	await page.getByRole("menuitem", { name: "Move to section" }).hover();
	await page.getByRole("menuitem", { name: "New section" }).click();
	await button(page, "Video ideas").click();
	await button(page, "Create").click();
	await page.getByRole("menuitem", { name: "Video ideas" }).click();
	for (const grouping of ["By project", "By channel", "In one list"]) {
		await choose(page, "Organize sidebar", grouping);
		await expect(page.locator(".custom [data-chat]")).toHaveCount(1);
	}
	for (const filter of [
		"Work",
		"Scripts",
		"Storyboards",
		"Voiceovers",
		"Other files",
		"Project chats",
		"Channel research",
		"Saved drafts",
	]) {
		await choose(page, "Filter by", filter);
		await expect(row).toHaveCount(0);
		await choose(page, "Filter by", filter);
		await expect(row).toHaveCount(1);
	}
	await expect(message(page)).toHaveValue("A new idea");
	await button(page, "Tasks").click();
	await button(page, "Show 7 more").click();
	await expect(page.locator(".tasks .type")).toHaveCount(13);
	await expect(page.locator(".tasks")).toContainText("Transcripts");
});
