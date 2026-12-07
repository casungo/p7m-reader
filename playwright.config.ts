import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:4321";

export default defineConfig({
  testDir: "./test",
  testMatch: "e2e.spec.ts",
  forbidOnly: !!process.env.CI,
  use: { baseURL, browserName: "chromium" },
  webServer: {
    // Keep the Astro preview server in Playwright's process group for teardown.
    command: `node --input-type=module -e "import { preview } from 'astro'; await preview({ server: { host: '127.0.0.1', port: 4321 } });"`,
    url: baseURL,
  },
});
