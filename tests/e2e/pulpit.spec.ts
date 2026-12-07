import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { formatAmount } from "../../src/modules/budget/plan";
import { todayInWarsaw } from "../../src/lib/warsaw-date";

async function signUp(page: Page) {
  const email = `${randomUUID()}@example.test`;
  const password = randomUUID();
  await page.goto("/logowanie");
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill("Iga testowa");
  await page.getByLabel("Adres e-mail").fill(email);
  await page.getByLabel("Hasło").fill(password);
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await expect(page).toHaveURL("/");
  return { email, password };
}

const widgetOrder = (page: Page) => page.getByRole("main").locator("[data-widget]")
  .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-widget")));

test("pulpit bez gospodarstwa pokazuje dzień, zadania i drogę do gospodarstwa", async ({ page }) => {
  await signUp(page);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(/^(Dzień dobry|Dobry wieczór), Iga$/);
  await expect(main.locator("time").first()).toHaveAttribute("datetime", todayInWarsaw());
  await expect(page.locator(".shell-sidebar").getByRole("link", { name: "Pulpit" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("region", { name: "Na dziś" })).toContainText("Nic zaległego ani zaplanowanego na dziś.");
  await expect(main.getByText("Dodaj zadanie", { exact: true })).toBeVisible();
  await expect(main.getByText("Dodaj wydatek", { exact: true })).toHaveCount(0);
  await expect(main.getByRole("region", { name: "Budżet domu" }).getByRole("link", { name: /Utwórz gospodarstwo/ }))
    .toHaveAttribute("href", "/gospodarstwo");
});

test("pulpit z gospodarstwem: szybkie dodawanie i linki do modułów", async ({ page }) => {
  await signUp(page);
  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Dom pulpitu");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  const householdId = new URL(page.url()).searchParams.get("dom") ?? "";
  const main = page.getByRole("main");
  await expect(main.locator(".pulpit-header .page-title").getByText(/· Dom pulpitu/)).toBeVisible();

  // A task added from the Pulpit for today shows up in "Na dziś".
  await main.getByText("Dodaj zadanie", { exact: true }).click();
  const taskForm = page.getByRole("form", { name: "Dodaj zadanie" });
  await taskForm.getByLabel("Nazwa zadania").fill("Wynieść śmieci");
  await taskForm.getByLabel("Zaplanowany dzień").fill(todayInWarsaw());
  await taskForm.getByRole("button", { name: "Zapisz zadanie" }).click();
  await expect(taskForm.getByRole("status")).toHaveText("Dodano zadanie.");
  await taskForm.getByRole("button", { name: "Zamknij" }).click();
  await expect(page.getByRole("region", { name: "Na dziś" }).getByText("Wynieść śmieci", { exact: true })).toBeVisible();

  // An expense added from the Pulpit updates the month card.
  const month = page.getByRole("region", { name: "Podsumowanie miesiąca" });
  await expect(month).toContainText("Brak planu");
  await main.getByText("Dodaj wydatek", { exact: true }).click();
  const expenseForm = page.getByRole("form", { name: "Dodaj wydatek" });
  await expenseForm.getByLabel("Kwota w PLN").fill("12,50");
  await expenseForm.getByLabel("Opis wydatku").fill("Chleb");
  await expenseForm.getByLabel("Kategoria").selectOption("food");
  await expenseForm.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(expenseForm.getByRole("status")).toContainText("Zapisano wydatek.");
  await expenseForm.getByRole("button", { name: "Zamknij" }).click();
  await expect(month.getByText(formatAmount(1_250n))).toBeVisible();

  // Phone: one column, actions in reach, nothing scrolls sideways.
  await page.setViewportSize({ width: 360, height: 780 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.setViewportSize({ width: 1280, height: 900 });

  // Widget links land on the right part of the budget and on Zadania.
  const pool = main.locator('[data-widget="pool"]');
  await pool.getByRole("link", { name: "Szczegóły" }).click();
  await expect(page).toHaveURL(`/budzet?dom=${householdId}&widok=cele#budget-pool-heading`);
  await expect(page.getByRole("heading", { name: "Wspólna pula", level: 2 })).toBeVisible();
  await page.goBack();
  await page.getByRole("region", { name: "Na dziś" }).getByRole("link", { name: /Wszystkie zadania/ }).click();
  await expect(page).toHaveURL(`/zadania?dom=${householdId}`);
  await expect(page.getByText("Wynieść śmieci", { exact: true })).toBeVisible();
  await page.locator(".shell-sidebar").getByRole("link", { name: "Pulpit" }).click();
  await expect(page).toHaveURL(`/?dom=${householdId}`);
});

test("dostosuj pulpit: ukrycie, kolejność, zapis na koncie i powrót do domyślnych", async ({ page }) => {
  const { email, password } = await signUp(page);
  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Dom układu");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  const main = page.getByRole("main");
  await expect.poll(() => widgetOrder(page)).toEqual(["month", "pool", "categories-near-limit", "goals"]);

  await main.getByText("Dostosuj", { exact: true }).click();
  const editor = page.getByRole("form", { name: "Dostosuj Pulpit" });
  await expect(editor.getByRole("button", { name: "Miesiąc: w górę" })).toBeDisabled();
  await editor.getByRole("checkbox", { name: "Wspólna pula" }).uncheck();
  // Goals two places up; focus stays on the moved row's button, and on its other button at the top.
  const goalsUp = editor.getByRole("button", { name: "Cele: w górę" });
  await goalsUp.click();
  await expect(goalsUp).toBeFocused();
  await goalsUp.click();
  await goalsUp.click();
  await expect(goalsUp).toBeDisabled();
  await expect(editor.getByRole("button", { name: "Cele: w dół" })).toBeFocused();
  await editor.getByRole("button", { name: "Zapisz układ" }).click();
  await expect(editor.getByRole("status")).toHaveText("Zapisano układ Pulpitu.");
  await expect.poll(() => widgetOrder(page)).toEqual(["goals", "month", "categories-near-limit"]);
  // Saved order stays in the editor: enabled first, hidden after them.
  await expect(editor.getByRole("checkbox")).toHaveCount(7);
  await expect(editor.getByRole("checkbox", { name: "Wspólna pula" })).not.toBeChecked();
  await editor.getByRole("button", { name: "Zamknij" }).click();

  await page.setViewportSize({ width: 360, height: 780 });
  await main.getByText("Dostosuj", { exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await editor.getByRole("button", { name: "Zamknij" }).click();
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.reload();
  await expect.poll(() => widgetOrder(page)).toEqual(["goals", "month", "categories-near-limit"]);
  await page.locator(".shell-sidebar").getByRole("button", { name: "Wyloguj" }).click();
  await expect(page).toHaveURL(/\/logowanie$/);
  await page.getByLabel("Adres e-mail").fill(email);
  await page.getByLabel("Hasło").fill(password);
  await page.getByRole("button", { name: "Zaloguj się" }).click();
  await expect(page).toHaveURL("/");
  await expect.poll(() => widgetOrder(page)).toEqual(["goals", "month", "categories-near-limit"]);

  // Everything hidden: only the fixed parts and a calm way back.
  await main.getByText("Dostosuj", { exact: true }).click();
  for (const box of await editor.getByRole("checkbox").all()) await box.uncheck();
  await editor.getByRole("button", { name: "Zapisz układ" }).click();
  await expect(editor.getByRole("status")).toHaveText("Zapisano układ Pulpitu.");
  await editor.getByRole("button", { name: "Zamknij" }).click();
  await expect(main.locator("[data-widget]")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Na dziś" })).toBeVisible();
  await expect(main.getByText("Wszystkie karty są ukryte.", { exact: false })).toBeVisible();
  await main.getByRole("link", { name: /Dostosuj Pulpit/ }).click();
  await expect(editor).toBeVisible();

  await editor.getByRole("button", { name: "Przywróć domyślne" }).click();
  await expect(editor.getByRole("status")).toHaveText("Przywrócono domyślny układ.");
  await expect(editor.getByRole("checkbox", { name: "Wspólna pula" })).toBeChecked();
  await expect.poll(() => widgetOrder(page)).toEqual(["month", "pool", "categories-near-limit", "goals"]);
  await page.reload();
  await expect.poll(() => widgetOrder(page)).toEqual(["month", "pool", "categories-near-limit", "goals"]);
});
