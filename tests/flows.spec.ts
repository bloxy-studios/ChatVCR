import { test, expect, type Page } from "@playwright/test";

const row = (page: Page, id = "demo-01") => page.locator(`[data-chat="${id}"]`);
const button = (page: Page, name: string) =>
	page.getByRole("button", { name, exact: true });
const recent = (page: Page) => button(page, "Recents");
async function preferences(page: Page) {
	await recent(page).hover();
	await button(page, "Recents preferences").click();
}
async function moves(page: Page) {
	await row(page).hover();
	await row(page).getByLabel("More options").click();
	await page.getByText("Move to section", { exact: true }).hover();
}
test.beforeEach(async ({ page }) => {
	await page.goto("/");
	await expect(page.getByLabel("Message", { exact: true })).toBeVisible();
});

test("section validation, keyboard navigation, moving from a menu and preserving selection", async ({
	page,
}) => {
	await preferences(page);
	await expect(recent(page)).toHaveAttribute("aria-expanded", "false");
	await page.keyboard.press("ArrowRight");
	await expect(
		page.getByRole("menuitemcheckbox", { name: "By project" }),
	).toBeFocused();
	await page.keyboard.press("ArrowLeft");
	await page.keyboard.press("ArrowDown");
	await page.keyboard.press("ArrowRight");
	await page.keyboard.press("ArrowDown");
	await page.keyboard.press("Enter");
	await recent(page).click();
	await button(page, "Plan Shorts Studio App").click();
	await moves(page);
	await page.getByText("New section", { exact: true }).click();
	const input = page.getByPlaceholder("Section name");
	await input.fill("   ");
	await expect(button(page, "Create")).toBeDisabled();
	await input.fill("Video ideas");
	await input.press("Enter");
	await page.getByRole("menuitem", { name: "Video ideas" }).click();
	await expect(page.locator(".custom [data-chat]")).toHaveCount(1);
	await expect(page.locator(".title")).toHaveText("Plan Shorts Studio App");
	await moves(page);
	await page.getByText("New section", { exact: true }).click();
	await input.fill(" video IDEAS ");
	await expect(button(page, "Create")).toBeDisabled();
	await page.keyboard.press("Escape");
	await expect(input).toHaveCount(0);
	for (const name of ["Research", "Drafts"]) {
		await preferences(page);
		await page.getByText("New section", { exact: true }).click();
		await input.fill(name);
		await input.press("Enter");
	}
	await expect(page.locator(".custom")).toHaveCount(3);
	await moves(page);
	await page.getByRole("menuitem", { name: "Research" }).click();
	await expect(
		page.locator(".custom").nth(1).locator("[data-chat]"),
	).toHaveCount(1);
	await moves(page);
	await page.getByRole("menuitem", { name: "Recents", exact: true }).click();
	await expect(page.getByText("No chats yet")).toHaveCount(3);
	await expect(row(page)).toHaveCount(1);
});
test("pin, unpin, archive and undo preserve message identity and reading context", async ({
	page,
}) => {
	await recent(page).click();
	await row(page).getByText("Plan Shorts Studio App").click();
	await row(page).hover();
	await row(page).getByLabel("Pin", { exact: true }).click();
	await expect(
		page.locator(".group").first().locator("[data-chat]"),
	).toHaveCount(3);
	await row(page).hover();
	await row(page).getByLabel("More options").click();
	await page.getByText("Unpin chat").click();
	await expect(
		page.locator(".group").first().locator("[data-chat]"),
	).toHaveCount(2);
	const second = row(page, "demo-02");
	await second.hover();
	await second.getByLabel("Archive").click();
	await expect(page.getByText("Download Inter")).toBeVisible();
	await row(page).hover();
	await row(page).getByLabel("Archive").click();
	await expect(page.locator("h1")).toBeVisible();
	await page.screenshot({ path: "test-results/archive-undo.png" });
	await button(page, "Undo").click();
	await expect(row(page)).toHaveCount(1);
	await expect(second).toHaveCount(0);
	await row(page).getByText("Plan Shorts Studio App").click();
	await expect(page.locator("[data-message]")).toHaveCount(6);
});
test("archived chats are searchable and recoverable after reload", async ({
	page,
}) => {
	await recent(page).click();
	await row(page).hover();
	await row(page).getByLabel("Archive").click();
	await button(page, "Dismiss").click();
	await page.reload();
	await recent(page).click();
	await expect(row(page)).toHaveCount(0);
	await button(page, "Search").click();
	await page.getByPlaceholder("Search chats").fill(" Plan Shorts Studio App ");
	await expect(page.getByText("Archived", { exact: true })).toBeVisible();
	await page.screenshot({ path: "test-results/archive-search.png" });
	await page.getByText("Plan Shorts Studio App").click();
	await expect(page.locator("[data-message]")).toHaveCount(6);
	await button(page, "Search").click();
	await page.getByPlaceholder("Search chats").fill("shorts studio");
	await button(page, "Restore Plan Shorts Studio App to Recents").click();
	await expect(row(page)).toHaveCount(1);
	await expect(page.locator("[data-message]")).toHaveCount(6);
});
test("multiline, IME, duplicate Enter, pending navigation, cancel, retry, and temporary isolation", async ({
	page,
}) => {
	const input = page.getByLabel("Message", { exact: true });
	await input.fill("first line");
	await input.press("Shift+Enter");
	await input.pressSequentially("second line");
	await input.dispatchEvent("keydown", { key: "Enter", isComposing: true });
	await expect(page.locator("h1")).toBeVisible();
	await page.evaluate(() => {
		const write = Storage.prototype.setItem;
		Storage.prototype.setItem = () => {
			Storage.prototype.setItem = write;
			throw Error("test write failure");
		};
	});
	await input.press("Enter");
	await expect(page.getByText(/Couldn’t save/)).toBeVisible();
	await expect(input).toHaveValue("first line\nsecond line");
	await input.press("Enter");
	await input.press("Enter");
	await button(page, "Analyze a YouTube Short").click();
	await expect(page.getByText("Why does this opening work?")).toBeVisible();
	await page.getByLabel("Tasks", { exact: true }).click();
	await expect(page.getByText("No outputs yet")).toBeVisible();
	await page.screenshot({ path: "test-results/second-chat.png" });
	await page.keyboard.press("Escape");
	await button(page, "Back").click();
	await expect(page.getByText(/Demo response ·/)).toHaveCount(1);
	await expect(page.locator(".bubble")).toHaveCount(1);
	await input.fill("cancel reply");
	await input.press("Enter");
	await button(page, "Stop").click();
	await button(page, "New chat").click();
	await button(page, "Temporary chat").click();
	await page.screenshot({ path: "test-results/temporary.png" });
	await input.fill("private-only");
	await input.press("Enter");
	await expect(page.getByText(/Demo response ·/)).toBeVisible();
	await page.screenshot({ path: "test-results/temporary-response.png" });
	await page.reload();
	await recent(page).click();
	await expect(page.getByText(/private-only/)).toHaveCount(0);
	expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(
		"private-only",
	);
	await button(page, "first line").click();
	await expect(page.locator(".bubble")).toHaveCount(2);
	await expect(page.getByText(/Demo response ·/)).toHaveCount(1);
});
test("account, view options, title search and persisted manual order", async ({
	page,
}) => {
	await page.locator(".account-name").click();
	await expect(page.getByText("Business")).toBeVisible();
	await page.screenshot({ path: "test-results/account.png" });
	await page.keyboard.press("Escape");
	await recent(page).click();
	for (const [parent, child] of [
		["Organize sidebar", "By connection"],
		["Sort by", "Manual order"],
		["Filter by", "Pages"],
		["Show sections", "Pinned"],
	]) {
		await preferences(page);
		await page.getByText(parent, { exact: true }).hover();
		const item = page.getByRole("menuitemcheckbox", {
			name: child,
			exact: true,
		});
		await expect(item).toBeVisible();
		await page.screenshot({ path: `test-results/${parent}.png` });
		await item.click();
	}
	await expect(row(page)).toHaveCount(0);
	await expect(row(page, "pin-0")).toHaveCount(0);
	await button(page, "Analyze a YouTube Short").press("Alt+ArrowDown");
	await page.reload();
	await recent(page).click();
	await expect(page.locator("[data-chat]").first()).toHaveAttribute(
		"data-chat",
		"demo-03",
	);
	await button(page, "Search").click();
	await page.getByPlaceholder("Search chats").fill("shorts studio");
	await page.screenshot({ path: "test-results/search.png" });
	await page.getByText("Plan Shorts Studio App").click();
	await expect(page.locator(".title")).toHaveText("Plan Shorts Studio App");
});
test("narrow chat navigation keeps both workspace searches until their tabs close", async ({
	page,
}) => {
	await page.setViewportSize({ width: 560, height: 650 });
	await button(page, "Open workspace").click();
	const search = page.getByRole("searchbox");
	await search.fill("Report");
	await page.locator(".tab.active").getByLabel("New tab").click();
	await search.fill("Sheet");
	await button(page, "Show sidebar").click();
	await recent(page).click();
	await button(page, "Plan Shorts Studio App").click();
	await expect(page.getByText("Download Inter")).toBeVisible();
	await button(page, "Open workspace").click();
	await expect(search).toHaveValue("Sheet");
	await page.screenshot({ path: "test-results/narrow-tabs.png" });
	await page.getByLabel("Close tab").last().click();
	await expect(search).toHaveValue("Report");
	await page.getByLabel("Close tab").click();
	await button(page, "Open workspace").click();
	await expect(search).toHaveValue("");
});
for (const [width, height] of [
	[1440, 900],
	[1366, 768],
	[1280, 800],
	[1024, 650],
	[560, 510],
]) {
	test(`layout at ${width}×${height}`, async ({ page }) => {
		await page.setViewportSize({ width, height });
		if (width < 741) await button(page, "Show sidebar").click();
		await recent(page).click();
		const last = row(page, "demo-10");
		await last.hover();
		await last.getByLabel("More options").click();
		const menu = page.getByRole("menu");
		await expect(menu).toBeInViewport({ ratio: 1 });
		await page.keyboard.press("Escape");
		await button(page, "Plan Shorts Studio App").click();
		await expect(page.getByText("Download Inter")).toBeInViewport();
		await button(page, "Open workspace").click();
		await expect(button(page, "Canvas")).toBeInViewport();
		expect(await page.evaluate(() => document.body.scrollWidth)).toBe(width);
		await page.screenshot({ path: `test-results/window-${width}.png` });
		await button(page, "Close workspace").click();
		await expect(page.getByText("Download Inter")).toBeInViewport();
	});
}
test("home mode, project and suggestions preserve the draft without creating a chat", async ({
	page,
}) => {
	const input = page.getByLabel("Message", { exact: true });
	await page.locator(".suggestions button").first().click();
	await expect(input).toHaveValue(/SLU/);
	await button(page, "Choose project").click();
	await page.screenshot({ path: "test-results/project.png" });
	await page.getByRole("menuitemcheckbox", { name: "Micro1" }).click();
	await button(page, "Chat").click();
	await expect(page.locator(".tray")).toHaveCount(0);
	await page.screenshot({ path: "test-results/chat-mode.png" });
	await expect(input).toHaveValue(/SLU/);
	await button(page, "Work").click();
	await recent(page).click();
	await expect(page.locator("[data-chat]")).toHaveCount(12);
	await input.press("Enter");
	await expect(page.locator("[data-chat]")).toHaveCount(13);
	await expect(page.locator("nav .empty")).toHaveText("Micro1");
	await expect(page.getByText(/Demo response ·/)).toBeVisible();
	await page.screenshot({ path: "test-results/local-chat.png" });
});
test("keyboard dialog cancellation and source previews in split view", async ({
	page,
}) => {
	await preferences(page);
	await page.getByText("New section", { exact: true }).click();
	await page.getByPlaceholder("Section name").fill("未保存");
	await button(page, "Cancel").click();
	await expect(page.locator(".custom")).toHaveCount(0);
	await recent(page).click();
	await button(page, "Plan Shorts Studio App").click();
	await button(page, "Open workspace").click();
	await button(page, "Tasks").click();
	await expect(page.locator(".tasks")).toBeVisible();
	await button(page, "Files").click();
	await expect(page.locator(".entries button")).toHaveCount(2);
	await button(page, "Show 7 more").click();
	await page.locator(".tasks .image").last().click();
	await expect(page.getByRole("dialog")).toBeVisible();
	await page.screenshot({ path: "test-results/comparison-preview.png" });
	await page.keyboard.press("Escape");
	await expect(page.getByRole("dialog")).toHaveCount(0);
	await expect(page.locator(".tasks")).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(button(page, "Tasks")).toBeFocused();
});
test("large history, punctuation, long titles, empty results and edge menus", async ({
	page,
}) => {
	await recent(page).click();
	await row(page).hover();
	await row(page).getByLabel("Pin", { exact: true }).click();
	await page.evaluate(() => {
		const key = "chatvcr-preview-v1";
		const state = JSON.parse(localStorage.getItem(key) ?? "{}");
		for (let n = 0; n < 250; n++) {
			const id = `bulk-${n}`;
			state.data.chats.push({
				...state.data.chats[1],
				id,
				title: `Long ?! 研究 ${n}${"x".repeat(150)}`,
				updated: -n,
			});
			state.threads[id] = [];
		}
		localStorage.setItem(key, JSON.stringify(state));
	});
	await page.reload();
	await page.setViewportSize({ width: 768, height: 480 });
	await recent(page).click();
	const last = row(page, "bulk-249");
	await last.hover();
	await last.getByLabel("More options").click();
	await expect(page.getByRole("menu")).toBeInViewport({ ratio: 1 });
	await page.keyboard.press("Escape");
	await last.locator(".chat-title").click();
	await expect(page.getByText("No messages yet")).toBeVisible();
	await button(page, "Search").click();
	await page.getByPlaceholder("Search chats").fill("no such chat");
	await expect(page.locator(".results button")).toHaveCount(0);
});
