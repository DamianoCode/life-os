import { expect, test, type Locator, type Page } from "./test";
import { addDays } from "../../src/lib/iso-day";
import { todayInWarsaw } from "../../src/lib/warsaw-date";
import { parseIngredientList } from "../../src/modules/kitchen/ingredients";
import { createRecipe } from "../../src/modules/kitchen/recipes";
import { addMealPlanEntry } from "../../src/modules/meal-plan/service";
import { weekOf } from "../../src/modules/meal-plan/week";
import { addTask } from "../../src/modules/tasks/service";
import { reviewableWeeks } from "../../src/modules/week-review/week";
import { signUpWithHousehold } from "./signup";

// The database pools stay open: with --fully-parallel one worker may come back to this file after its last hook.
const today = todayInWarsaw();
const week = reviewableWeeks(today)[1];
const box = async (target: Locator) => (await target.boundingBox())!;

async function start(page: Page) {
  const home = await signUpWithHousehold(page);
  const { user } = await (await page.request.get("/api/auth/get-session")).json();
  const task = (title: string, plannedFor: string | null) => addTask(user.id, { scope: "household", householdId: home, title, plannedFor });
  return { home, id: user.id as string, task };
}

test("Zadania na szerokim ekranie: pilne obok tego, co może poczekać; na laptopie jedna kolumna", async ({ page }) => {
  const { home, task } = await start(page);
  await task("Oddać książki", addDays(today, -2));
  await task("Kupić bilety", addDays(today, 30));
  await task("Naprawić klamkę", null);
  await page.setViewportSize({ width: 1733, height: 900 });
  await page.goto(`/zadania?dom=${home}`);
  const group = (id: string) => page.locator(`.task-group[data-group="${id}"]`);
  const [overdue, later, unscheduled] = await Promise.all(["overdue", "later", "unscheduled"].map((id) => box(group(id))));
  expect(later.x).toBeGreaterThan(overdue.x + overdue.width);
  expect(Math.abs(later.y - overdue.y)).toBeLessThan(2);
  expect(unscheduled.x).toBe(later.x);

  await page.setViewportSize({ width: 1318, height: 900 });
  expect((await box(group("later"))).x).toBe((await box(group("overdue"))).x);

  // Nothing beside it: one list as wide as before.
  await page.setViewportSize({ width: 1733, height: 900 });
  for (const title of ["Kupić bilety", "Naprawić klamkę"]) {
    await page.goto(`/zadania?dom=${home}`);
    const row = page.locator(".task-row", { hasText: title });
    await row.locator("summary").first().click();
    await row.getByRole("button", { name: "Dziś", exact: true }).click();
    await expect(group("today").getByText(title)).toBeVisible();
  }
  expect((await box(page.locator(".task-board"))).width).toBeLessThanOrEqual(960);
});

test("Przegląd tygodnia na szerokim ekranie: każdy krok ma tę samą szerokość i „Dalej” w tym samym miejscu", async ({ page }) => {
  test.slow();
  const { home, id, task } = await start(page);
  await task("Oddać książki", addDays(today, -2));
  const recipeId = await createRecipe(id, home, {
    title: "Leczo", servings: 2, prepMinutes: 30, instructions: "Ugotuj.",
    ingredients: parseIngredientList("2 cukinie\n500 g pomidorów").map(({ name, quantity, unit }) => ({ name, quantity, unit })),
  });
  await addMealPlanEntry(id, home, { day: addDays(week, 1), slot: "obiad", recipeId, title: "Leczo", servings: 2 });
  await page.setViewportSize({ width: 1733, height: 900 });
  const places: Record<string, number[]> = {};
  for (const step of ["miniony", "tydzien", "jadlospis", "zakupy", "podsumowanie"]) {
    await page.goto(`/przeglad?dom=${home}&tydzien=${weekOf(week)}&krok=${step}`);
    const [heading, bar] = [await box(page.getByRole("heading", { level: 1 })), await box(page.locator(".review-bar"))];
    places[step] = [heading.x, bar.x, bar.width].map(Math.round);
  }
  expect(new Set(Object.values(places).map(String)).size, JSON.stringify(places)).toBe(1);

  await page.goto(`/przeglad?dom=${home}&tydzien=${weekOf(week)}&krok=zakupy`);
  const [list, aside] = [await box(page.locator(".review-shopping")), await box(page.locator(".review-list"))];
  expect(aside.x).toBeGreaterThanOrEqual(list.x + list.width);
  // The cards slide in one by one, so a fraction of a pixel may still be missing.
  expect(Math.abs(aside.y - list.y)).toBeLessThan(2);
});
