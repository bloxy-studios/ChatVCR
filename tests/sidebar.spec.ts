import { expect, type Locator, type Page, test } from "@playwright/test";

const button = (page: Page, name: string) =>
	page.getByRole("button", { name, exact: true });

async function checkControl(
	control: Locator,
	centerX: number,
	centerY: number,
	target: number,
	glyph: number,
	glyphCenterX = centerX,
) {
	const bounds = (size: number, x: number) => ({
		x: x - size / 2,
		y: centerY - size / 2,
		width: size,
		height: size,
	});
	expect(await control.boundingBox()).toEqual(bounds(target, centerX));
	expect(await control.locator(".icon").boundingBox()).toEqual(
		bounds(glyph, glyphCenterX),
	);
}

test.beforeEach(async ({ page }) => {
	await page.goto("/");
	await expect(button(page, "Recents")).toBeVisible();
});

test("sidebar toggle stays aligned with the window controls across layouts", async ({
	page,
}) => {
	const lights = page.locator(".lights");
	await expect(lights).toBeVisible();
	expect(await lights.boundingBox()).toEqual({
		x: 16,
		y: 17,
		width: 14,
		height: 14,
	});
	await checkControl(button(page, "Hide sidebar"), 101, 24, 28, 15);
	expect(await page.locator(".brand b").boundingBox()).toMatchObject({
		x: 15,
		y: 58,
		height: 24,
	});
	await checkControl(button(page, "Filter"), 192, 70, 28, 15);
	await checkControl(button(page, "Search"), 228, 70, 28, 15);
	await button(page, "Hide sidebar").click();
	await expect(lights).toBeVisible();
	await checkControl(button(page, "Show sidebar"), 101, 24, 28, 15);
	await button(page, "Open workspace").click();
	await button(page, "Maximize workspace").click();
	await checkControl(button(page, "Show sidebar"), 101, 24, 28, 15);
});

for (const [group, action] of [
	["Recents", "Compose"],
	["Projects", "Add project"],
]) {
	test(`${group} actions stay centered on hover, menu open and keyboard focus`, async ({
		page,
		browserName,
	}) => {
		const toggle = button(page, group);
		const preferences = button(page, `${group} preferences`);
		const heading = toggle.locator("..");
		const header = await heading.boundingBox();
		if (!header) throw new Error("Missing section header");
		const center = header.y + header.height / 2;
		await expect(heading.locator(".quick")).toHaveCSS("opacity", "0");
		const idle = await toggle.boundingBox();
		await toggle.hover();
		expect(await toggle.boundingBox()).toEqual(idle);
		await checkControl(preferences, 195, center, 28, 16);
		await checkControl(button(page, action), 223, center, 28, 16);
		await expect(toggle.locator(".icon")).toBeVisible();
		await preferences.hover();
		await expect(preferences).toHaveCSS("background-color", "rgb(49, 49, 49)");
		await page.screenshot({ path: `test-results/${group}-hover.png` });
		await preferences.click();
		const menu = page.getByRole("menu");
		await menu.getByRole("menuitem", { name: "New section" }).hover();
		await expect(toggle.locator(".icon")).toBeVisible();
		await checkControl(preferences, 195, center, 28, 16);
		expect((await menu.boundingBox())?.y).toBeGreaterThan(center + 14);
		await page.keyboard.press("Escape");
		await expect(preferences).toBeFocused();
		await expect(heading.locator(".quick")).toHaveCSS("opacity", "1");
		// On macOS WebKit uses Option-Tab to include buttons in keyboard navigation.
		const macWebKit = browserName === "webkit" && process.platform === "darwin";
		await page.keyboard.press(macWebKit ? "Alt+Tab" : "Tab");
		await expect(button(page, action)).toBeFocused();
		await checkControl(button(page, action), 223, center, 28, 16);
		await page.keyboard.press("Enter");
		await expect(toggle).toHaveAttribute(
			"aria-expanded",
			String(group === "Projects"),
		);
	});
}

test("sidebar menu icons and highlights line up with their triggers", async ({
	page,
}) => {
	const workspace = button(page, "Abdul's Workspace");
	await expect(workspace).toBeVisible();
	await workspace.hover();
	await expect(workspace).toHaveCSS("background-color", "rgb(36, 36, 36)");
	await workspace.click();
	await expect(workspace).toHaveCSS("background-color", "rgb(40, 40, 40)");
	await page.keyboard.press("Escape");
	await expect(workspace).toBeFocused();
	const filter = button(page, "Filter");
	await filter.click();
	await page.getByRole("menuitem", { name: "Filter by" }).hover();
	await expect(filter).toHaveAttribute("aria-expanded", "true");
	await expect(filter).toHaveCSS("background-color", "rgb(49, 49, 49)");
	const selected = page.getByRole("menuitemcheckbox", {
		name: "Channel research",
	});
	const label = selected.locator(".truncate");
	expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
		true,
	);
	const mark = selected.locator(".icon").last();
	await expect(mark).toHaveCSS("color", "rgb(250, 250, 250)");
	await expect(mark).toHaveCSS("width", "15px");
	await page.keyboard.press("Escape");
	await expect(filter).toBeFocused();
	await expect(filter).toHaveAttribute("aria-expanded", "false");
});

test("chat actions keep their right inset when the list scrolls", async ({
	page,
}) => {
	await page.addStyleTag({ content: "nav { scrollbar-gutter: stable; }" });
	await page.setViewportSize({ width: 1280, height: 800 });
	await button(page, "Recents").click();
	const row = page.locator('[data-chat="chat-1"]');
	await row.hover();
	const box = await row.boundingBox();
	expect(box).toMatchObject({ x: 8, width: 233, height: 30 });
	if (!box) throw new Error("Missing chat row");
	await expect(row).toHaveCSS("background-color", "rgb(49, 49, 49)");
	for (const [i, label] of ["Pin", "Archive", "More options"].entries()) {
		const control = row.getByLabel(label);
		await control.hover();
		await checkControl(
			control,
			178.5 + i * 24,
			box.y + 15,
			24,
			15,
			179.5 + i * 23,
		);
		const highlight = await control.evaluate((el) => {
			const style = getComputedStyle(el, "::before");
			return [style.width, style.height, style.backgroundColor];
		});
		expect(highlight).toEqual(["23px", "23px", "rgb(60, 60, 60)"]);
	}
	await row.hover();
	await page.screenshot({ path: "test-results/chat-hover.png" });
	await row.getByLabel("More options").click();
	await page.mouse.move(500, 100);
	await expect(row.locator(".quick")).toHaveCSS("opacity", "1");
	await expect(row).toHaveCSS("background-color", "rgb(49, 49, 49)");
	await page.keyboard.press("Escape");
	await expect(row.getByLabel("More options")).toBeFocused();
	await expect(row.locator(".quick")).toHaveCSS("opacity", "1");
	await page.keyboard.press("Tab");
	await expect(row.locator(".quick")).toHaveCSS("opacity", "0");
});
