import { randomUUID } from "node:crypto";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { member } from "../../src/db/auth-schema";
import { authDb } from "../../src/lib/auth";
import { addDays } from "../../src/lib/iso-day";
import { todayInWarsaw } from "../../src/lib/warsaw-date";
import { createCalendarEvent } from "../../src/modules/calendar/events";
import { parseIngredientList } from "../../src/modules/kitchen/ingredients";
import { createRecipe } from "../../src/modules/kitchen/recipes";
import { listShoppingItems } from "../../src/modules/kitchen/shopping";
import { addMealPlanEntry, listMealPlan } from "../../src/modules/meal-plan/service";
import { weekOf } from "../../src/modules/meal-plan/week";
import { addPantryItems } from "../../src/modules/pantry/service";
import { addTask, listTasks } from "../../src/modules/tasks/service";
import { completeStep } from "../../src/modules/week-review/service";
import { invitedWeek, reviewableWeeks } from "../../src/modules/week-review/week";
import { signUpWithHousehold } from "./signup";

/*
 * "Przegląd tygodnia" on a phone. The data is made through the modules' services; the review itself only on the screen.
 * The database pools stay open: with --fully-parallel one worker may come back to this file after its last hook.
 * Always the next week, which can be reviewed on any day and has all its days ahead.
 */
const today = todayInWarsaw();
const week = reviewableWeeks(today)[1];
const day = (index: number) => addDays(week, index);
const phone = { width: 390, height: 844 };

async function person(browser: Browser, options: Parameters<Browser["newContext"]>[0] = {}) {
  const context = await browser.newContext({ viewport: phone, hasTouch: true, ...options });
  const page = await context.newPage();
  const home = await signUpWithHousehold(page);
  const { user } = await (await page.request.get("/api/auth/get-session")).json();
  return { context, page, home, id: user.id as string };
}
const reviewUrl = (home: string, step?: string) => `/przeglad?dom=${home}&tydzien=${weekOf(week)}${step ? `&krok=${step}` : ""}`;
const bar = (page: Page) => page.locator(".review-bar");
const title = (page: Page, name: string) => expect(page.getByRole("heading", { level: 1, name })).toBeVisible();

async function furnish(id: string, home: string) {
  const recipe = (name: string, prepMinutes: number, list: string) => createRecipe(id, home, {
    title: name, servings: 2, prepMinutes, instructions: "Ugotuj.",
    ingredients: parseIngredientList(list).map(({ name: ingredient, quantity, unit }) => ({ name: ingredient, quantity, unit })),
  });
  await recipe("Makaron ze szpinakiem", 25, "250 g makaronu\n200 g szpinaku");
  await recipe("Rosół", 180, "1 kg kurczaka\n3 marchewki");
  await recipe("Omlet", 15, "3 jajka");
  await addPantryItems(id, home, [
    { name: "szpinak", quantity: 200, unit: "g", location: "lodowka", expiresOn: day(2) }, { name: "jajka", quantity: 10, unit: null, location: "lodowka", expiresOn: null },
  ]);
  await addTask(id, { scope: "household", householdId: home, title: "Oddać książki", plannedFor: addDays(today, -3) } as never);
  await addTask(id, { scope: "personal", title: "Moja tajemnica", plannedFor: addDays(today, -2) });
  await addTask(id, { scope: "household", householdId: home, title: "Naprawić klamkę", plannedFor: null } as never);
  await createCalendarEvent(id, home, { day: day(1), title: "Basen", startTime: "18:00", endTime: "19:00", visibility: "shared" });
}

test("całe przejście na telefonie: zadania, dni, obiady, zakupy i „Gotowe”", async ({ browser }) => {
  test.setTimeout(120_000);
  const { context, page, home, id } = await person(browser);
  await furnish(id, home);

  await test.step("Miniony tydzień: przełożenie jednym dotknięciem, poprawka i zrobione", async () => {
    await page.goto(reviewUrl(home));
    await expect(page).toHaveURL(/krok=miniony/);
    await title(page, "Miniony tydzień");
    const books = page.getByRole("form", { name: "Dzień dla zadania Oddać książki" });
    await books.getByRole("button").nth(1).click();
    await expect(page.getByRole("status")).toContainText("Oddać książki: przełożone");
    await books.getByRole("button").nth(2).click();
    await expect(books.getByRole("button").nth(2)).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => (await listTasks(id, home)).find(({ title: name }) => name === "Oddać książki")?.plannedFor).toBe(day(2));
    await page.getByRole("button", { name: "Ukończ zadanie Moja tajemnica" }).click();
    await expect(page.getByText("Zrobione", { exact: true })).toBeVisible();
  });

  await test.step("Bez sieci: komunikat, a zapisane zostaje; po powrocie dalej", async () => {
    await context.setOffline(true);
    await bar(page).getByRole("button", { name: "Dalej" }).click();
    await expect(bar(page).getByRole("alert")).toContainText("To, co już zrobione, jest zapisane.");
    await context.setOffline(false);
    await bar(page).getByRole("button", { name: "Dalej" }).click();
    await title(page, "Nadchodzący tydzień");
  });

  await test.step("Nadchodzący tydzień: zadanie bez terminu trafia na dzień", async () => {
    await page.getByRole("form", { name: "Dzień dla zadania Naprawić klamkę" }).getByRole("button").nth(5).click();
    await expect(page.locator(".review-day").nth(5)).toContainText("Naprawić klamkę");
  });

  await test.step("Przerwanie: powrót zaczyna się tam, gdzie skończono", async () => {
    await page.goto("/zadania");
    await page.goto(reviewUrl(home));
    await expect(page).toHaveURL(/krok=tydzien/);
    await bar(page).getByRole("button", { name: "Dalej" }).click();
    await title(page, "Jadłospis");
  });

  await test.step("Jadłospis: powód, zajęty wieczór, inne danie, usunięcie, zaplanowanie", async () => {
    await expect(page.getByText(/zużyje: szpinak \(do środy\)/)).toBeVisible();
    const proposals = page.locator('[data-state="proposed"]');
    await expect(proposals).toHaveCount(3);
    // Rosół takes three hours: never on the evening of the pool.
    await expect(page.locator(".review-day").nth(1)).not.toContainText("Rosół");
    await page.getByRole("button", { name: "Inne danie zamiast: Rosół" }).click();
    await expect(page.getByText("Rosół")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Zaproponuj danie/ })).toBeVisible();
    await page.getByRole("button", { name: "Zaplanuj: Omlet" }).click();
    await expect(page.getByText("W planie")).toHaveCount(1);
    await bar(page).getByRole("button", { name: "Zaplanuj 1 danie" }).click();
    await title(page, "Zakupy");
    expect((await listMealPlan(id, home, day(0), day(6))).map(({ title: name }) => name).sort()).toEqual(["Makaron ze szpinakiem", "Omlet"]);
  });

  await test.step("Zakupy: tylko braki, dopisanie i lista", async () => {
    await expect(page.getByRole("list", { name: "Do kupienia" }).getByRole("listitem")).toHaveCount(1);
    await expect(page.getByText("Jest w domu: 2")).toBeVisible();
    // The recipe says "makaronu"; the suggestion is ready to buy by and can still be changed.
    await expect(page.getByLabel("Kup: makaron", { exact: true })).toBeChecked();
    await page.locator(".week-list-change > summary", { hasText: "Zmień ilość: makaron" }).click();
    await page.getByLabel("Nazwa na liście: makaron").fill("makaron świderki");
    const field = page.getByLabel("Dopisz do listy", { exact: true });
    await field.fill("mleko 2 l");
    await field.press("Enter");
    await expect(page.getByText("Dopisane: mleko.")).toBeVisible();
    await expect(field).toHaveValue("");
    await bar(page).getByRole("button", { name: "Dodaj 1 pozycję" }).click();
    await title(page, "Tydzień w skrócie");
    expect((await listShoppingItems(id, home)).map(({ name }) => name).sort()).toEqual(["makaron świderki", "mleko"]);
  });

  await test.step("Podsumowanie i zakończenie", async () => {
    await expect(page.locator(".review-day")).toHaveCount(7);
    await expect(page.locator(".review-summary")).toContainText("Basen");
    await expect(page.locator(".review-summary")).toContainText("Omlet");
    await expect(page.getByRole("link", { name: "2 pozycje do kupienia" })).toBeVisible();
    await bar(page).getByRole("button", { name: "Gotowe" }).click();
    await expect(page.getByRole("heading", { name: "Tydzień ułożony" })).toBeVisible();
    await page.goto(reviewUrl(home));
    await expect(page.getByRole("heading", { name: "Tydzień ułożony" })).toBeVisible();
    await bar(page).getByRole("link", { name: "Wróć do Pulpitu" }).click();
    await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
    // Finished, so this week's invitation (Saturday and Sunday) is gone.
    if (invitedWeek(today) === week) await expect(page.locator(".review-invitation")).toHaveCount(0);
  });
  await context.close();
});

test("dwie osoby naraz: wspólny postęp, cudzy wybór zostaje, prywatne zadania tylko dla właściciela", async ({ browser }) => {
  test.setTimeout(120_000);
  const ola = await person(browser);
  const jan = await person(browser);
  await furnish(ola.id, ola.home);
  await authDb.insert(member).values({ id: randomUUID(), organizationId: ola.home, userId: jan.id, role: "member", createdAt: new Date() });

  await jan.page.goto(reviewUrl(ola.home));
  await expect(jan.page.getByRole("form", { name: "Dzień dla zadania Oddać książki" })).toBeVisible();
  await expect(jan.page.getByText("Moja tajemnica")).toHaveCount(0);

  await ola.page.goto(reviewUrl(ola.home));
  await ola.page.getByRole("form", { name: "Dzień dla zadania Oddać książki" }).getByRole("button").nth(1).click();
  await expect(ola.page.getByRole("status")).toContainText("przełożone");
  await jan.page.getByRole("form", { name: "Dzień dla zadania Oddać książki" }).getByRole("button").nth(4).click();
  await expect(bar(jan.page).getByRole("alert")).toContainText("nic nie nadpisano");

  await completeStep({ userId: ola.id, householdId: ola.home, week }, "miniony", "done");
  await jan.page.goto(reviewUrl(ola.home, "miniony"));
  await expect(jan.page.getByText(/Ten krok już ktoś przeszedł: Iga testowa, dziś o/)).toBeVisible();

  await jan.page.goto(reviewUrl(ola.home, "jadlospis"));
  const count = await jan.page.locator('[data-state="proposed"]').count();
  const meals = await jan.page.locator('#review-plan input[name="dish"]').evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
  const [takenDay, slot] = meals[0].split("|");
  await addMealPlanEntry(ola.id, ola.home, { day: takenDay, slot: slot as "obiad", title: "Pierogi od mamy" });
  await bar(jan.page).getByRole("button", { name: /^Zaplanuj \d+/ }).click();
  await expect(bar(jan.page).getByRole("alert")).toContainText("Zostaje jego wybór.");
  await expect(jan.page.getByText("Pierogi od mamy")).toBeVisible();
  expect(await listMealPlan(ola.id, ola.home, day(0), day(6))).toHaveLength(count);
  await Promise.all([ola.context.close(), jan.context.close()]);
});

test("bez JavaScriptu przegląd działa tak samo", async ({ browser }) => {
  test.setTimeout(90_000);
  const { context, home, id } = await person(browser);
  await furnish(id, home);
  const plain = await browser.newContext({ viewport: phone, javaScriptEnabled: false, storageState: await context.storageState() });
  const page = await plain.newPage();
  await page.goto(reviewUrl(home));
  await page.getByRole("form", { name: "Dzień dla zadania Oddać książki" }).getByRole("button").nth(1).click();
  await expect(page.getByRole("status")).toContainText("Oddać książki: przełożone");
  await bar(page).getByRole("button", { name: "Dalej" }).click();
  await title(page, "Nadchodzący tydzień");
  await bar(page).getByRole("button", { name: "Dalej" }).click();
  await bar(page).getByRole("button", { name: "Zaplanuj 3 dania" }).click();
  await title(page, "Zakupy");
  await page.getByLabel("Dopisz do listy", { exact: true }).fill("chleb");
  await page.getByRole("button", { name: "Dopisz", exact: true }).click();
  await expect(page.getByText("Dopisane: chleb.")).toBeVisible();
  await bar(page).getByRole("button", { name: /^Dodaj \d pozycj/ }).click();
  await bar(page).getByRole("button", { name: "Gotowe" }).click();
  await expect(page.getByRole("heading", { name: "Tydzień ułożony" })).toBeVisible();
  expect((await listShoppingItems(id, home)).length).toBeGreaterThan(1);
  await Promise.all([plain.close(), context.close()]);
});

test("nowy dom widzi tylko kroki, które mają sens, a Pulpit zaprasza od soboty do poniedziałku", async ({ browser }) => {
  const { context, page, home } = await person(browser);
  const invitation = page.locator(".review-invitation");
  await expect(invitation).toHaveCount(invitedWeek(today) ? 1 : 0);
  await expect(page.getByRole("link", { name: "Przegląd tygodnia", exact: true })).toBeVisible();
  if (invitedWeek(today)) {
    await invitation.getByRole("button", { name: "Nie w tym tygodniu" }).click();
    await expect(invitation).toHaveCount(0);
  }

  await page.goto(reviewUrl(home));
  await expect(page.getByText("krok 1 z 2")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ten tydzień jest jeszcze pusty" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Dodaj przepis" })).toBeVisible();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 700 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await bar(page).getByRole("button", { name: "Dalej" }).click();
  await title(page, "Tydzień w skrócie");
  await context.close();
});
