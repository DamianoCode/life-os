import { expect, test, type Browser, type Page } from "./test";
import { addDays } from "../../src/lib/iso-day";
import { todayInWarsaw } from "../../src/lib/warsaw-date";
import { isoWeekday } from "../../src/modules/calendar/recurrence";
import { moveTask } from "../../src/modules/tasks/replan";
import { addTask, listTasks } from "../../src/modules/tasks/service";
import { signUpWithHousehold } from "./signup";

/*
 * Moving a task to another day from its unfolded row. The tasks are made through the module's service, moved only on the
 * screen. The database pools stay open, as in week-review.spec.ts.
 */
const today = todayInWarsaw();
const phone = { width: 390, height: 844 };
const group = (page: Page, name: string) => page.getByRole("region", { name });
const row = (page: Page, title: string) => page.locator(".task-row", { hasText: title });
const move = (page: Page, title: string) => page.getByRole("group", { name: `Przełóż zadanie ${title}` });
const open = (page: Page, title: string) => row(page, title).locator(".task-row-details > summary").click();
const notice = (page: Page) => page.locator(".task-notice");

async function person(browser: Browser) {
  const context = await browser.newContext({ viewport: phone, hasTouch: true });
  const page = await context.newPage();
  const home = await signUpWithHousehold(page);
  const { user } = await (await page.request.get("/api/auth/get-session")).json();
  const id = user.id as string;
  const add = (title: string, plannedFor: string | null, more: object = {}) =>
    addTask(id, { scope: "household", householdId: home, title, plannedFor, ...more } as never);
  const saved = async (title: string) => (await listTasks(id, home, { openOnly: true })).find((task) => task.title === title)?.plannedFor;
  return { context, page, home, id, add, saved };
}

test("przełożenie jednym dotknięciem: Dziś, Jutro, kafelek dnia i data", async ({ browser }) => {
  const { context, page, home, add, saved } = await person(browser);
  await add("Oddać książki", addDays(today, -3), { plannedTime: "09:30" });
  await add("Kupić farbę", null);
  await page.goto(`/zadania?dom=${home}`);

  await open(page, "Oddać książki");
  await move(page, "Oddać książki").getByRole("button", { name: "Dziś" }).click();
  await expect(notice(page)).toHaveText("Oddać książki: przełożone: dziś.");
  // The row stays unfolded where it went, so a slip is corrected at once.
  await expect(group(page, "Dziś").locator(".task-row")).toContainText("09:30");
  await expect(move(page, "Oddać książki").getByRole("button", { name: "Dziś" })).toHaveAttribute("aria-pressed", "true");
  await move(page, "Oddać książki").getByRole("button", { name: "Jutro" }).click();
  await expect(group(page, "Jutro").getByText("Oddać książki", { exact: true })).toBeVisible();
  expect(await saved("Oddać książki")).toBe(addDays(today, 1));

  await open(page, "Kupić farbę");
  const paint = move(page, "Kupić farbę");
  await paint.getByText("Wybierz dzień").click();
  await expect(paint.getByRole("form", { name: "Najbliższe dni" }).getByRole("button")).toHaveCount(7);
  for (const button of await paint.getByRole("button").all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(phone.width);
  await paint.getByRole("form", { name: "Najbliższe dni" }).getByRole("button").nth(3).click();
  await expect.poll(() => saved("Kupić farbę")).toBe(addDays(today, 5));

  // Drawn anew in the group of that day, with the days folded again.
  await expect(row(page, "Kupić farbę").locator("time")).toHaveAttribute("datetime", addDays(today, 5));
  await move(page, "Kupić farbę").getByText("Wybierz dzień").click();
  const date = move(page, "Kupić farbę").getByLabel("Inny dzień");
  await date.fill(addDays(today, 40));
  await move(page, "Kupić farbę").getByRole("button", { name: "Przełóż", exact: true }).click();
  await expect.poll(() => saved("Kupić farbę")).toBe(addDays(today, 40));
  await context.close();
});

test("zadanie cykliczne przesuwa się tylko ten raz, a rytm zostaje", async ({ browser }) => {
  const { context, page, home, add, saved } = await person(browser);
  const planned = addDays(today, -1);
  await add("Wynieść śmieci", planned, {
    repeat: { mode: "calendar", rule: { frequency: "weekly", interval: 1, weekdays: [isoWeekday(planned)], monthlyMode: null, until: null, count: null } },
  });
  await page.goto(`/zadania?dom=${home}`);
  await open(page, "Wynieść śmieci");
  await expect(move(page, "Wynieść śmieci")).toContainText("Przesuwa tylko ten jeden raz.");
  await move(page, "Wynieść śmieci").getByRole("button", { name: "Jutro" }).click();
  await expect.poll(() => saved("Wynieść śmieci")).toBe(addDays(today, 1));
  await expect(group(page, "Jutro").locator(".task-row")).toContainText("co tydzień");
  await page.getByRole("button", { name: "Ukończ zadanie Wynieść śmieci" }).click();
  await expect.poll(() => saved("Wynieść śmieci")).toBe(addDays(planned, 7));
  await context.close();
});

test("cudza zmiana nie jest nadpisywana, a brak sieci mówi, że nic nie zapisano", async ({ browser }) => {
  const { context, page, home, id, add, saved } = await person(browser);
  const task = await add("Naprawić klamkę", addDays(today, -1));
  await page.goto(`/zadania?dom=${home}`);
  await open(page, "Naprawić klamkę");
  await context.setOffline(true);
  await move(page, "Naprawić klamkę").getByRole("button", { name: "Dziś" }).click();
  await expect(notice(page)).toContainText("Nie udało się połączyć z serwerem.");
  await context.setOffline(false);
  await moveTask(id, { id: task, seenDay: addDays(today, -1), day: addDays(today, 1) });
  await move(page, "Naprawić klamkę").getByRole("button", { name: "Dziś" }).click();
  await expect(notice(page)).toContainText("nic nie nadpisano");
  await expect(group(page, "Jutro").getByText("Naprawić klamkę", { exact: true })).toBeVisible();
  expect(await saved("Naprawić klamkę")).toBe(addDays(today, 1));
  await context.close();
});

test("klawiatura: fokus idzie za zadaniem; na Pulpicie zostaje komunikat", async ({ browser }) => {
  const { context, page, home, add } = await person(browser);
  await add("Oddać książki", addDays(today, -1));
  await add("Podlać kwiaty", today);
  await page.goto(`/zadania?dom=${home}`);
  const summary = row(page, "Oddać książki").locator(".task-row-details > summary");
  await summary.focus();
  await page.keyboard.press("Enter");
  await move(page, "Oddać książki").getByRole("button", { name: "Jutro" }).focus();
  await page.keyboard.press("Enter");
  await expect(group(page, "Jutro").getByText("Oddać książki", { exact: true })).toBeVisible();
  await expect(summary).toBeFocused();

  await page.goto(`/?dom=${home}`);
  await open(page, "Podlać kwiaty");
  await move(page, "Podlać kwiaty").getByRole("button", { name: "Jutro" }).click();
  await expect(notice(page)).toHaveText("Podlać kwiaty: przełożone: jutro.");
  await expect(row(page, "Podlać kwiaty")).toHaveCount(0);
  await context.close();
});

test("bez JavaScriptu przełożenie działa tak samo", async ({ browser }) => {
  const { context, home, add, saved } = await person(browser);
  await add("Oddać książki", addDays(today, -1));
  const plain = await browser.newContext({ viewport: phone, javaScriptEnabled: false, storageState: await context.storageState() });
  const page = await plain.newPage();
  await page.goto(`/zadania?dom=${home}`);
  await open(page, "Oddać książki");
  await move(page, "Oddać książki").getByText("Wybierz dzień").click();
  await move(page, "Oddać książki").getByRole("form", { name: "Najbliższe dni" }).getByRole("button").first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Zadania" })).toBeVisible();
  await expect.poll(() => saved("Oddać książki")).toBe(addDays(today, 2));
  await Promise.all([plain.close(), context.close()]);
});
