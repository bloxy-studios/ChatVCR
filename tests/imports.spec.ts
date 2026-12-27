import { test, expect, type Page } from "@playwright/test";

const button = (page: Page, name: string) =>
	page.getByRole("button", { name, exact: true });
const draft = (page: Page) => page.getByLabel("Message", { exact: true });
const pasteVideo = (page: Page) =>
	draft(page).evaluate((el) => {
		const paste = new ClipboardEvent("paste", {
			clipboardData: new DataTransfer(),
			bubbles: true,
			cancelable: true,
		});
		paste.clipboardData?.setData(
			"text/plain",
			"Make a script from https://youtu.be/VCRdemo0101?t=3",
		);
		el.dispatchEvent(paste);
	});
const search = (page: Page) =>
	page.getByPlaceholder("Search your library or paste a YouTube link");
const browse = (page: Page, name: string) =>
	page.locator("nav").getByText(name, { exact: true }).click();
const shot = async (page: Page, name: string) => {
	await page.mouse.move(1000, 100);
	await page.screenshot({
		path: `test-results/${name}.png`,
		animations: "disabled",
	});
};
test("link, cancel, resume an interrupted job and unlink safely", async ({
	page,
}) => {
	await page.goto("/");
	await button(page, "Recents").click();
	await browse(page, "Channels");
	const link = page.locator(".catalog .primary");
	await shot(page, "channels-collapsed");
	const confirm = page.locator("dialog [type=submit]");
	const input = page.getByLabel("YouTube channel URL or handle", {
		exact: true,
	});
	await link.click();
	await expect(input).toBeFocused();
	await expect(confirm).toBeDisabled();
	await expect(button(page, "Try a sample")).toContainText("@framestudy");
	await shot(page, "link-empty");
	await input.fill("https://youtube.com.invalid/@framestudy");
	await expect(confirm).toBeDisabled();
	await shot(page, "channel-error");
	await input.fill("youtu.be/VCRdemo0101");
	await expect(page.getByRole("alert")).toContainText("video");
	await input.fill("@FrameStudy");
	await expect(confirm).toBeEnabled();
	// Native dialogs may tab to browser chrome, but never to the page behind them.
	for (const key of ["Tab", "Tab", "Tab", "Tab", "Shift+Tab", "Shift+Tab"]) {
		await page.keyboard.press(key);
		expect(
			await page.evaluate(
				() =>
					document.activeElement === document.body ||
					!!document.activeElement?.closest("dialog"),
			),
		).toBe(true);
	}
	await page.keyboard.press("Escape");
	await expect(link).toBeFocused();
	await expect(page.locator(".channel-head")).toHaveCount(3);
	await link.click();
	await button(page, "Try a sample").click();
	await shot(page, "16-link-channel");
	await confirm.click();
	await expect(page.locator(".channel-state.queued")).toHaveCount(1);
	await button(page, "Close Channels").click();
	await draft(page).fill("Uninterrupted");
	await browse(page, "Channels");
	await expect(page.locator(".channel-row").last()).toContainText(
		"Syncing 0/1",
	);
	await page.reload();
	await browse(page, "Channels");
	await expect(page.locator(".channel-row").last()).toContainText("Failed");
	await page.getByRole("button", { name: /^Frame Study/ }).click();
	await shot(page, "channel-retry");
	await button(page, "Retry").click();
	await button(page, "Open Library").click();
	await page.locator(".channels-shortcut").click();
	await expect(page.locator(".channel-row").last()).toContainText(
		"Unavailable",
	);
	await link.click();
	await input.fill("youtube.com/@FrameStudy");
	await button(page, "Open channel").click();
	await expect(page.locator(".channel-head")).toHaveCount(4);
	await button(page, "Manage Frame Study").click();
	await page.getByRole("menuitem", { name: "Resync" }).click();
	await button(page, "Manage Frame Study").click();
	await page.getByRole("menuitem", { name: "Unlink channel" }).click();
	await shot(page, "unlink");
	await button(page, "Unlink").click();
	await page.reload();
	await browse(page, "Channels");
	await expect(page.locator(".channel-head")).toHaveCount(3);
});
test("a canceled video paste preserves the selected draft until confirmation", async ({
	page,
}) => {
	await page.goto("/");
	const input = draft(page);
	const original = "Keep this draft";
	await input.fill(original);
	for (const cancel of ["Cancel", "Escape"]) {
		await input.evaluate((el: HTMLTextAreaElement) =>
			el.setSelectionRange(5, 9),
		);
		await pasteVideo(page);
		await expect(button(page, "Use video")).toBeEnabled();
		if (cancel === "Escape") await page.keyboard.press(cancel);
		else await button(page, cancel).click();
		await expect(input).toBeFocused();
		await expect(input).toHaveValue(original);
		await expect(page.locator(".reference")).toHaveCount(0);
	}
	await input.selectText();
	await pasteVideo(page);
	await button(page, "Use video").click();
	await expect(input).toHaveValue("Make a script from");
	await expect(page.locator(".reference")).toContainText("00:03");
});
test("one resolver for pasted briefs, plus, Library and workspace search", async ({
	page,
}) => {
	await page.goto("/");
	await button(page, "Recents").click();
	await browse(page, "Library");
	await shot(page, "17-library");
	await page.locator(".library-row").first().click();
	await shot(page, "19-asset-preview");
	await page.keyboard.press("Escape");
	await expect(page.locator(".library-row").first()).toBeFocused();
	await button(page, "Add video").click();
	const url = page.getByLabel("YouTube video or Short");
	await expect(url).toBeFocused();
	await expect(url).toHaveAttribute("placeholder", "Paste a YouTube link");
	await expect(button(page, "Try a sample")).toContainText(
		"After dark on the reef",
	);
	await shot(page, "video-empty");
	await button(page, "Try a sample").click();
	await shot(page, "18-add-video");
	await button(page, "Cancel").click();
	await button(page, "Close Library").click();
	await button(page, "Attach").click();
	await url.fill("https://youtube.com/shorts/VCRdemo0103");
	await expect(page.getByRole("alert")).toContainText("unavailable");
	await url.fill("youtube.com/shorts/VCRdemo0101");
	await button(page, "Use video").click();
	await expect(draft(page)).toBeFocused();
	await expect(button(page, "Work")).toHaveAttribute("aria-pressed", "true");
	await pasteVideo(page);
	await button(page, "Use video").click();
	await expect(draft(page)).toHaveValue("Make a script from");
	await expect(page.locator(".reference")).toHaveCount(1);
	await expect(page.locator(".reference")).toContainText("00:03");
	await button(page, "Open workspace").click();
	await search(page).fill("https://youtube.com/watch?v=VCRdemo0102&si=x");
	await search(page).press("Enter");
	await button(page, "Use video").click();
	await expect(page.locator(".reference")).toHaveCount(2);
	await expect(draft(page)).toHaveValue("Make a script from");
	await browse(page, "Library");
	await button(page, "Transcripts").click();
	await expect(page.locator(".library-row")).toHaveCount(2);
	await button(page, "Close Library").click();
	await expect(search(page)).toHaveValue(/VCRdemo0102/);
	await expect(page.locator("[data-chat]")).toHaveCount(12);
});
test("offline library revisions, filters and side workspace keep edits", async ({
	page,
}) => {
	await page.goto("/");
	await browse(page, "Library");
	for (const [name, count] of [
		["Scripts", 2],
		["Visuals", 3],
		["Transcripts", 2],
		["Voice", 1],
	] as const) {
		await button(page, name).click();
		await expect(page.locator(".library-row")).toHaveCount(count);
	}
	await page.locator(".library-row").click();
	await button(page, "Edit in workspace").click();
	const editor = page.getByLabel("Edit draft", { exact: true });
	const original = await editor.inputValue();
	await editor.fill("A different cadence");
	await button(page, "Close workspace").click();
	await button(page, "Open workspace").click();
	await expect(editor).toHaveValue("A different cadence");
	await page.context().setOffline(true);
	await button(page, "Save to Library").click();
	await expect(page.getByRole("status")).toContainText("Saved");
	await browse(page, "Library");
	await button(page, "Voice").click();
	await expect(page.locator(".library-row")).toHaveCount(2);
	await page.locator(".library-row").last().click();
	await expect(page.locator(".preview-content")).toHaveText(original);
	await page.keyboard.press("Escape");
	await page.locator(".library-row").first().click();
	await expect(page.locator(".preview-content")).toHaveText(
		"A different cadence",
	);
	await button(page, "Use in Work").click();
	await expect(draft(page)).toBeFocused();
});
test("an empty local profile has no samples and saves a message without a provider", async ({
	page,
}) => {
	await page.goto("/");
	await expect(draft(page)).toBeVisible();
	await page.evaluate(() => {
		const data = {
			id: "local",
			name: "Local workspace",
			tier: "Local",
			preferences: { group: "By project", sort: "Last updated", hidden: [] },
			projects: [],
			chats: [],
			sections: [],
			suggestions: [],
			channels: [],
			assets: [],
			kept: [],
		};
		localStorage.setItem(
			"chatvcr-preview-v1",
			JSON.stringify({ data, threads: {} }),
		);
	});
	await page.reload();
	await expect(button(page, "Work")).toHaveAttribute("aria-pressed", "true");
	await browse(page, "Channels");
	await expect(page.locator(".catalog")).toContainText("No channels yet");
	await button(page, "Link channel").click();
	await expect(button(page, "Try a sample")).toHaveCount(0);
	await page.getByLabel("YouTube channel URL or handle").fill("@tidenotes");
	await expect(page.getByRole("alert")).toContainText("configured");
	await expect(page.locator("dialog [type=submit]")).toBeDisabled();
	await shot(page, "local-provider-setup");
	await page.keyboard.press("Escape");
	await button(page, "Open Library").click();
	await expect(page.locator(".catalog")).toContainText("No matching assets");
	await shot(page, "local-empty-library");
	await button(page, "Add video").click();
	await expect(button(page, "Try a sample")).toHaveCount(0);
	await page.getByLabel("YouTube video or Short").fill("youtu.be/VCRdemo0101");
	await expect(page.getByRole("alert")).toContainText("configured");
	await button(page, "Cancel").click();
	await button(page, "Close Library").click();
	await draft(page).fill("A local video idea");
	await draft(page).press("Enter");
	await expect(page.locator(".answer")).toContainText(
		"No creator assistant is connected",
	);
	await page.reload();
	await button(page, "Recents").click();
	await browse(page, "A local video idea");
	await expect(page.locator(".bubble")).toHaveText("A local video idea");
	await expect(page.locator(".answer")).not.toContainText("Demo response");
});
test("minimum window keeps references, channels, and dialog actions reachable", async ({
	page,
}) => {
	await page.setViewportSize({ width: 480, height: 450 });
	await page.goto("/");
	await button(page, "Show sidebar").click();
	await browse(page, "Channels");
	await page.locator(".channel-head").first().click();
	await shot(page, "channels-minimum");
	await button(page, "Ask in Chat").click();
	for (const title of [
		"Maya · Character sheet",
		"Narrator · Quiet discovery",
	]) {
		await button(page, "Show sidebar").click();
		await browse(page, "Library");
		await page.locator(".library-row").filter({ hasText: title }).click();
		await expect(page.getByRole("dialog")).toBeInViewport();
		await button(page, "Use in Work").click();
	}
	await expect(button(page, "+1 more")).toBeVisible();
	await button(page, "+1 more").click();
	await expect(page.locator(".reference")).toHaveCount(3);
	await button(page, "Remove Maya · Character sheet").click();
	await draft(page).fill(
		"Write a 45-second vertical Short with voice direction",
	);
	await expect(button(page, "Send")).toBeInViewport({ ratio: 1 });
	await shot(page, "work-minimum");
	await draft(page).press("Enter");
	await expect(page.locator(".answer")).toContainText("Narrator direction");
	await page.locator(".attachment").first().click();
	await expect(page.locator(".workspace")).toHaveCount(1);
	await expect(button(page, "Save to Library")).toBeInViewport({ ratio: 1 });
	await shot(page, "editor-minimum");
	await button(page, "Close workspace").click();
	await expect(draft(page)).toBeInViewport({ ratio: 1 });
});
