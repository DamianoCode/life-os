import { randomUUID } from "node:crypto";
import { expect, type BrowserContext, type Page } from "@playwright/test";
import { fillSignupEmail } from "./signup";

export const listUrl = (householdId: string) => `/zakupy?dom=${encodeURIComponent(householdId)}`;

export async function signup(page: Page, name: string, email: string, password: string = randomUUID()) {
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill(name);
  await fillSignupEmail(page, email);
  await page.getByLabel("Hasło").fill(password);
  await page.getByRole("button", { name: "Utwórz konto" }).click();
}

/**
 * The list read from the server after a save. A new item shows at once, so a test that cuts the connection next has to
 * wait for this: cut in between, the page would give way to the browser's error page.
 */
export async function listReadAgain(page: Page) {
  const response = await page.waitForResponse((answer) => {
    const headers = answer.request().headers();
    return new URL(answer.url()).pathname === "/zakupy" && headers.rsc !== undefined && headers["next-router-prefetch"] === undefined;
  });
  await response.finished();
}

/** New items and ticks show at once. Before another page or person reads the list, the server has to have them. */
export async function allSent(page: Page) {
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((key) => /:(add|check):/.test(key)).length)).toBe(0);
}

/** A new account with a household and these items on its open list. */
export async function openList(page: Page, items: string[]) {
  const email = `offline-${randomUUID()}@example.test`;
  const password = randomUUID();
  await page.goto("/logowanie");
  await signup(page, "Iga testowa", email, password);
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Dom bez zasięgu");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  const householdId = new URL(page.url()).searchParams.get("dom")!;
  await page.goto(listUrl(householdId));
  const quickAdd = page.getByLabel("Dodaj do listy", { exact: true });
  for (const text of items) {
    const saved = listReadAgain(page);
    await quickAdd.fill(text);
    await quickAdd.press("Enter");
    await saved;
  }
  await expect(page.locator(".shopping-row")).toHaveCount(items.length);
  // A focused field pauses the auto-refresh.
  await quickAdd.blur();
  return { householdId, email, password };
}

/** Writes one item in the quick add and leaves the field, which would pause the auto-refresh. */
export async function add(page: Page, text: string) {
  const quickAdd = page.getByLabel("Dodaj do listy", { exact: true });
  await quickAdd.fill(text);
  await quickAdd.press("Enter");
  await expect(quickAdd).toHaveValue("");
  await quickAdd.blur();
}

export const item = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
export const line = (page: Page) => page.locator(".shopping-sync-line");
export const notices = (page: Page) => page.locator(".shopping-sync-notices");
export const boughtHeading = (page: Page, count: number) => page.getByRole("heading", { name: `Kupione (${count})` });

export async function tick(page: Page, name: string) {
  await item(page, name).click();
  await expect(item(page, name)).toBeHidden();
}

/** The server's list, read by a page that has no queue of its own. */
export async function expectOnServer(context: BrowserContext, householdId: string, bought: number) {
  const fresh = await context.browser()!.newContext({ storageState: { cookies: await context.cookies(), origins: [] }, javaScriptEnabled: false });
  try {
    const page = await fresh.newPage();
    await expect(async () => {
      await page.goto(listUrl(householdId));
      if (bought === 0) await expect(page.getByRole("heading", { name: /^Kupione/ })).toHaveCount(0, { timeout: 500 });
      else await expect(boughtHeading(page, bought)).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 10_000 });
  } finally {
    await fresh.close();
  }
}
