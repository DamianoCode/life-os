import "dotenv/config";
import { randomUUID } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";

const chromiumPath = process.env.PLAYWRIGHT_CHROMIUM_PATH;
const port = Number(process.env.PLAYWRIGHT_PORT ?? 3000);
const baseURL = `http://localhost:${port}`;
// Second server on the same build and database with registration closed
// (tests/e2e/registration-closed.spec.ts, tests/e2e/app-invitations.spec.ts).
const closedPort = Number(process.env.PLAYWRIGHT_CLOSED_PORT ?? port + 1);
const closedBaseURL = `http://localhost:${closedPort}`;
// The closed-registration spec creates the inviting owner on the open server.
process.env.PLAYWRIGHT_OPEN_BASE_URL = baseURL;
// The closed server's administrators (ADMIN_EMAILS): fresh addresses per run (workers inherit them), so each start link
// works once. One checks the first account, the other invites people to the app.
const startEmail = process.env.PLAYWRIGHT_START_EMAIL ??= `start-${randomUUID()}@example.test`;
const adminEmail = process.env.PLAYWRIGHT_ADMIN_EMAIL ??= `admin-${randomUUID()}@example.test`;
const closedSpec = /(registration-closed|app-invitations)\.spec\.ts$/;
// Fake receipt reader (tests/e2e/receipt-provider.mjs): the app talks to it like to any OpenAI-compatible server.
const receiptPort = Number(process.env.PLAYWRIGHT_RECEIPT_PORT ?? port + 1010);
// Never a real key from .env: the app sends this one, and the fake provider accepts only it.
const receiptTestKey = "e2e-syntetyczny-klucz";
// One fixed day for the whole run (workers inherit it), so receipt dates do not move at midnight.
const receiptDay = process.env.RECEIPT_MOCK_DAY ??= new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Warsaw" }).format(new Date());
// Provider variables from before AI_* (a developer's .env may still have them, with a real key): blank in both processes.
// Never a developer's key either: these servers send no notifications (notifications.spec.ts starts its own).
const noPush = { VAPID_PRIVATE_KEY: "" };
const legacyProviderEnv = { RECEIPT_PROVIDER: "", RECEIPT_MODEL: "", RECEIPT_API_KEY: "", RECEIPT_BASE_URL: "" };

export default defineConfig({
  testDir: "./tests/e2e",
  use: {
    ...devices["Desktop Chrome"],
    baseURL,
    // Pages always from the server; only the specs about opening without a connection allow the service worker.
    serviceWorkers: "block",
    launchOptions: chromiumPath ? { executablePath: chromiumPath } : {},
  },
  projects: [
    { name: "chromium", testIgnore: closedSpec },
    // Safari's engine, for the iPhones. Not Safari itself: no push, no installing. Notifications need full Chromium. Slower on
    // CI machines, hence the longer limits.
    { name: "webkit", retries: process.env.CI ? 1 : 0, timeout: 60_000, expect: { timeout: 10_000 }, testIgnore: [closedSpec, /notifications\.spec\.ts$/], use: { ...devices["Desktop Safari"], launchOptions: {} } },
    { name: "rejestracja-zamknieta", testMatch: closedSpec, use: { baseURL: closedBaseURL } },
  ],
  webServer: [
    {
      command: "node tests/e2e/receipt-provider.mjs",
      env: {
        RECEIPT_MOCK_PORT: String(receiptPort),
        RECEIPT_MOCK_DAY: receiptDay,
        RECEIPT_MOCK_EXPECTED_KEY: receiptTestKey,
        AI_API_KEY: "",
        ...legacyProviderEnv,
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
        // Every other spec signs up freely; registration-closed.spec.ts runs against the server below.
        REGISTRATION_OPEN: "true",
        // No administrators here: the start-link page must not exist (registration-closed.spec.ts checks).
        ADMIN_EMAILS: "",
        ...noPush,
        ...legacyProviderEnv,
        AI_PROVIDER: "openai-compatible",
        AI_BASE_URL: `http://127.0.0.1:${receiptPort}/v1`,
        AI_MODEL: "test",
        AI_API_KEY: receiptTestKey,
        // Not from a developer's .env: the default instance limit, far above what the suite reads.
        RECEIPT_DAILY_LIMIT: "200",
        COOKBOOK_DAILY_LIMIT: "400",
        CAPTURE_DAILY_LIMIT: "200",
        CAPTURE_PERSON_DAILY_LIMIT: "50",
      },
      // Check the socket so a foreign listener is detected regardless of its HTTP response.
      port,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: "pnpm start",
      env: {
        PORT: String(closedPort),
        BETTER_AUTH_URL: closedBaseURL,
        LIFE_OS_DISABLE_RATE_LIMIT: "1",
        // Explicitly closed, whatever the developer's or CI's .env says.
        REGISTRATION_OPEN: "",
        ADMIN_EMAILS: `${startEmail},${adminEmail}`,
        ...noPush,
        ...legacyProviderEnv,
        AI_PROVIDER: "",
      },
      port: closedPort,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
