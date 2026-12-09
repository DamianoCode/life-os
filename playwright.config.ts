import "dotenv/config";
import { defineConfig, devices } from "@playwright/test";

const chromiumPath = process.env.PLAYWRIGHT_CHROMIUM_PATH;
const port = Number(process.env.PLAYWRIGHT_PORT ?? 3000);
const baseURL = `http://localhost:${port}`;
// Fake receipt reader (tests/e2e/receipt-provider.mjs): the app talks to it like to any OpenAI-compatible server.
const receiptPort = Number(process.env.PLAYWRIGHT_RECEIPT_PORT ?? port + 1010);
// Never a real key from .env: the app sends this one, and the fake provider accepts only it.
const receiptTestKey = "e2e-syntetyczny-klucz";
// One fixed day for the whole run (workers inherit it), so receipt dates do not move at midnight.
const receiptDay = process.env.RECEIPT_MOCK_DAY ??= new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Warsaw" }).format(new Date());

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
      env: {
        RECEIPT_MOCK_PORT: String(receiptPort),
        RECEIPT_MOCK_DAY: receiptDay,
        RECEIPT_MOCK_EXPECTED_KEY: receiptTestKey,
        RECEIPT_API_KEY: "",
      },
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
        RECEIPT_API_KEY: receiptTestKey,
        // Not from a developer's .env: the default instance limit, far above what the suite reads.
        RECEIPT_DAILY_LIMIT: "200",
      },
      // Check the socket so a foreign listener is detected regardless of its HTTP response.
      port,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
