import "dotenv/config";
import { defineConfig, devices } from "@playwright/test";

const chromiumPath = process.env.PLAYWRIGHT_CHROMIUM_PATH;
const baseURL = "http://localhost:3000";

export default defineConfig({
  testDir: "./tests/e2e",
  use: {
    ...devices["Desktop Chrome"],
    baseURL,
    launchOptions: chromiumPath ? { executablePath: chromiumPath } : {},
  },
  webServer: {
    command: "pnpm start",
    env: { LIFE_OS_DISABLE_RATE_LIMIT: "1" },
    url: baseURL,
    timeout: 60_000,
  },
});
