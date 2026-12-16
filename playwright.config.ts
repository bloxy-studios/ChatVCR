import { defineConfig } from "@playwright/test";
export default defineConfig({
	testDir: "tests",
	testMatch: "*.spec.ts",
	use: {
		channel: "chrome",
		baseURL: "http://localhost:1420",
		viewport: { width: 1920, height: 1050 },
		deviceScaleFactor: 1,
		contextOptions: { reducedMotion: "reduce" },
	},
	webServer: {
		command: "bun run dev",
		url: "http://localhost:1420",
		reuseExistingServer: true,
	},
});
