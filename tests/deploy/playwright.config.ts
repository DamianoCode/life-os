import { defineConfig, devices } from "@playwright/test";

// The deployment rehearsal (deploy/proba/proba.sh) in a browser. The stack answers as https://life.test, as in production.
const port = process.env.PROBA_HTTPS_PORT ?? "18443";

export default defineConfig({
  testDir: ".",
  outputDir: "../../test-results/proba",
  workers: 1,
  use: {
    ...devices["Desktop Chrome"],
    baseURL: "https://life.test",
    ignoreHTTPSErrors: true,
    trace: "retain-on-failure",
    launchOptions: { args: [`--host-resolver-rules=MAP life.test:443 127.0.0.1:${port}`] },
  },
});
