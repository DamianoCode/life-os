import "dotenv/config";
import { defineConfig, devices } from "@playwright/test";

const chromiumPath = process.env.PLAYWRIGHT_CHROMIUM_PATH;
const port = Number(process.env.PLAYWRIGHT_PORT ?? 3000);
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: "./tests/e2e",
  use: {
    ...devices["Desktop Chrome"],
    baseURL,
    launchOptions: chromiumPath ? { executablePath: chromiumPath } : {},
  },
  webServer: {
    command: "pnpm start",
    env: { PORT: String(port), LIFE_OS_DISABLE_RATE_LIMIT: "1" },
    // Check the socket so a foreign listener is detected regardless of its HTTP response.
    port,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
