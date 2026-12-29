import { test as base, type BrowserContext, type Page } from "@playwright/test";

export * from "@playwright/test";

/**
 * React has taken over every form control, so what a test types or clicks is not lost. WebKit reports a page as loaded
 * earlier than Chromium does. Pages without the app's scripts (JavaScript off, the saved list) are ready at once.
 */
async function ready(page: Page) {
  await page.waitForFunction(() => !("__next_f" in window)
    || [...document.querySelectorAll("main :is(button, input:not([type=hidden]), select, textarea), form")].every((element) =>
      Object.keys(element).some((key) => key.startsWith("__reactFiber$"))), undefined, { timeout: 10_000 });
}

/**
 * Playwright's WebKit has no push service: asking for a subscription there kills the page, also on an empty site. The app
 * asks on every visit, so in WebKit the answer is always "none".
 */
const withoutPush = () => {
  if ("PushManager" in window) PushManager.prototype.getSubscription = async () => null;
};

async function prepareContext(context: BrowserContext, browserName: string) {
  if (browserName === "webkit") await context.addInitScript(withoutPush);
  const prepare = (page: Page) => {
    const load = page.goto.bind(page);
    const reload = page.reload.bind(page);
    page.goto = async (...options) => {
      // Left while it still reads data, WebKit cancels the reading first, and Next.js then opens the old address itself.
      const response = await load(...options).catch(async (error: Error) => {
        const [, wanted, opened] = /Navigation to "([^"]+)" is interrupted by another navigation to "([^"]+)"/.exec(error.message) ?? [];
        if (!wanted && !error.message.includes("Frame load interrupted")) throw error;
        if (wanted !== undefined && wanted === opened) {
          await page.waitForLoadState();
          return null;
        }
        return load(...options);
      });
      await ready(page);
      return response;
    };
    page.reload = async (...options) => {
      const response = await reload(...options);
      await ready(page);
      return response;
    };
  };
  context.pages().forEach(prepare);
  context.on("page", prepare);
}

export const test = base.extend<object, { readyPages: void }>({
  readyPages: [async ({ browser }, use) => {
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async (...options) => {
      const context = await newContext(...options);
      await prepareContext(context, browser.browserType().name());
      return context;
    };
    await use();
    browser.newContext = newContext;
  }, { scope: "worker", auto: true }],
  context: async ({ context, browserName }, use) => {
    await prepareContext(context, browserName);
    await use(context);
  },
});
