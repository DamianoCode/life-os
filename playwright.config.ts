import "dotenv/config";
import { defineConfig, devices } from "@playwright/test";

const chromiumPath = process.env.PLAYWRIGHT_CHROMIUM_PATH;
const port = Number(process.env.PLAYWRIGHT_PORT ?? 3000);
const baseURL = `http://localhost:${port}`;
// Fake receipt reader (tests/e2e/receipt-provider.mjs): the app talks to it like to any OpenAI-compatible server.
const receiptPort = Number(process.env.PLAYWRIGHT_RECEIPT_PORT ?? port + 1010);

export default defineConfig({
  testDir: "./tests/e2e",
  use: {
    ...devices["Desktop Chrome"],
    baseURL,
    launchOptions: chromiumPath ? { executablePath: chromiumPath } : {},
  },
  webServer: [
    {
      command: "node tests/e2e/receipt-provider.mjs",
      env: { RECEIPT_MOCK_PORT: String(receiptPort) },
      port: receiptPort,
      reuseExistingServer: false,
      timeout: 10_000,
    },
    {
      command: "pnpm start",
      env: {
        PORT: String(port),
        LIFE_OS_DISABLE_RATE_LIMIT: "1",
        RECEIPT_PROVIDER: "openai-compatible",
        RECEIPT_BASE_URL: `http://127.0.0.1:${receiptPort}/v1`,
        RECEIPT_MODEL: "test",
      },
      // Check the socket so a foreign listener is detected regardless of its HTTP response.
      port,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
