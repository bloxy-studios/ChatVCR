import { expect, test, type Page } from "@playwright/test";
async function capture(page: Page, name: string) {
	await page.mouse.move(1000, 100);
	await page.screenshot({
		path: `test-results/${name}.png`,
		animations: "disabled",
	});
}
async function checkBounds(
	page: Page,
	selector: string,
	expected: Record<string, number>,
) {
	const actual = await page.locator(selector).boundingBox();
	expect(actual).not.toBeNull();
	for (const [axis, target] of Object.entries(expected)) {
		const value = actual?.[axis as keyof NonNullable<typeof actual>];
		expect(
			Math.abs((value ?? -1) - target),
			`${selector} ${axis}`,
		).toBeLessThanOrEqual(2);
	}
}
test("Work home and Recents", async ({ page }) => {
	await page.goto("/");
	await expect(page.getByText("What are we creating today?")).toBeVisible();
	await expect(page.getByText("Why the ocean glows")).toHaveCount(0);
	expect(
		await page.evaluate(
			() => matchMedia("(prefers-reduced-motion:reduce)").matches,
		),
	).toBe(true);
	await checkBounds(page, "aside", { width: 261 });
	await checkBounds(page, ".composer", {
		x: 771,
		y: 457,
		width: 640,
		height: 98,
	});
	await capture(page, "01-home");
	await page.getByRole("button", { name: "Recents", exact: true }).click();
	await expect(page.getByText("Why the ocean glows")).toBeVisible();
	await capture(page, "02-recents");
});
test("Create a section and move a chat", async ({ page }) => {
	await page.goto("/");
	const recents = page.getByRole("button", { name: "Recents", exact: true });
	await recents.click();
	await recents.hover();
	await page.getByLabel("Recents preferences").click();
	await page.getByRole("menuitem", { name: "New section" }).click();
	await checkBounds(page, "dialog", { width: 380, height: 224 });
	await capture(page, "10-new-section");
	await page.getByText("Video ideas", { exact: true }).click();
	await page.getByRole("button", { name: "Create", exact: true }).click();
	await expect(page.getByText("No chats yet")).toBeVisible();
	const row = page.locator('[data-chat="chat-1"]');
	await row.hover();
	await row.getByLabel("More options").click();
	await page.getByText("Move to section").hover();
	const target = page.getByRole("menuitem", { name: "Video ideas" });
	await target.hover();
	await page.screenshot({ path: "test-results/03-move-to-section.png" });
	await target.click();
	await expect(page.getByText("No chats yet")).toHaveCount(0);
	await expect(row).toHaveCount(1);
	await page.reload();
	await expect(row).toBeVisible();

	await recents.click();
	await row.getByText("Why the ocean glows").click();
	await expect(page.getByText("How should the voice sound?")).toBeVisible();
	await page.locator(".comparison").evaluate((el) => {
		const view = el.closest(".history");
		if (view) view.scrollTop += el.getBoundingClientRect().top - 600;
	});
	await page.getByLabel("Tasks", { exact: true }).click();
	await expect(page.locator(".tasks .type")).toHaveCount(6);
	await checkBounds(page, ".tasks", {
		x: 1608,
		y: 49,
		width: 302,
		height: 382,
	});
	await checkBounds(page, ".composer", {
		x: 723,
		y: 935,
		width: 736,
		height: 98,
	});
	await checkBounds(page, ".transcript", { x: 723, width: 736 });
	await capture(page, "04-saved-and-tasks");
	await page.getByText("Show 7 more").click();
	await expect(page.locator(".tasks .type")).toHaveCount(13);
	await capture(page, "tasks-expanded");
	await page.locator(".tasks .more").click();
	await expect(page.locator(".tasks .type")).toHaveCount(6);
	await page.getByText("Transcripts", { exact: true }).click();
	await expect(
		page.locator(".tasks").getByText("After dark on the reef"),
	).toBeVisible();
	await capture(page, "sources");
	await page.keyboard.press("Escape");
	await page.getByLabel("Jump to latest").click();
	await expect(page.getByText("Open voice direction")).toBeInViewport();
	await capture(page, "conversation");
	await page.locator(".history").evaluate((el) => (el.scrollTop = 0));
	await page.getByText("Show more", { exact: true }).click();
	await capture(page, "expanded-message");
});
test("Workspace follows navigation, preserves draft and closes with its last tab", async ({
	page,
}) => {
	await page.goto("/");
	await page.getByText("Recents", { exact: true }).click();
	await page.getByLabel("Open workspace").click();
	await expect(page.getByText("Voiceover")).toBeVisible();
	await checkBounds(page, "main", { width: 500 });
	await checkBounds(page, ".composer", {
		x: 288,
		y: 478,
		width: 446,
		height: 98,
	});
	await checkBounds(page, ".search", { y: 295, width: 576, height: 50 });
	await capture(page, "05-new-chat-split");
	const input = page.getByLabel("Message", { exact: true });
	await input.fill("keep my draft");
	await page.getByText("Why the ocean glows").click();
	await expect(page.getByText("Side chat", { exact: true })).toBeVisible();
	await expect(page.getByText("Open voice direction")).toBeInViewport();
	await checkBounds(page, ".transcript", { x: 288, width: 446 });
	await checkBounds(page, ".composer", { x: 277, width: 468, y: 935 });
	await capture(page, "06-conversation-split");
	await page.getByLabel("Maximize workspace").click();
	await expect(input).toBeHidden();
	await capture(page, "maximized");
	await page.getByLabel("Restore workspace").click();
	await page.getByLabel("Hide sidebar").click();
	await expect(page.locator("aside")).toBeHidden();
	await capture(page, "collapsed");
	await page.getByLabel("Show sidebar").click();
	await page.getByLabel("Back", { exact: true }).click();
	await expect(input).toHaveValue("keep my draft");
	await page
		.getByPlaceholder("Search your library or paste a YouTube link")
		.fill("Thumbnail_A.png");
	await expect(page.locator(".workspace .file")).toHaveCount(1);
	await capture(page, "workspace-files");
	await page.getByLabel("New tab", { exact: true }).click();
	await expect(page.getByLabel("Close tab")).toHaveCount(2);
	await capture(page, "tabs");
	await page.getByLabel("Close tab").last().click();
	await page.getByLabel("Close tab").click();
	await expect(page.getByLabel("Open workspace")).toBeVisible();
});
