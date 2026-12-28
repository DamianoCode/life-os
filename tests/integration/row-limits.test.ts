import "dotenv/config";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { appPool, asUser } from "../../src/db/database";
import { RowLimitError, rowLimits } from "../../src/db/row-limit";
import { authDb } from "../../src/lib/auth";
import { createCalendarEvent, deleteCalendarEvent } from "../../src/modules/calendar/events";
import { saveCookbookImport } from "../../src/modules/kitchen/cookbook/save";
import { cookbookSavesPerDay } from "../../src/modules/kitchen/cookbook/limits";
import { createRecipe } from "../../src/modules/kitchen/recipes";
import { sql } from "drizzle-orm";
import { addTask } from "../../src/modules/tasks/service";
import { applicationTables, household, join, monday, person, queryAs, today, type Person } from "../fixtures/full-home";

const request = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({ headers: async () => request.headers }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`REDIRECT ${url}`); } }));

const { createRecipeAction } = await import("../../src/modules/kitchen/actions");
const { commitMealPlanImportAction } = await import("../../src/modules/meal-plan/actions");

vi.setConfig({ testTimeout: 60_000 });

let ola: Person;
let jan: Person;
beforeAll(async () => { [ola, jan] = await Promise.all([person("Ola"), person("Jan")]); });
afterAll(async () => { await Promise.all([appPool.end(), authDb.$client.end()]); });

const max = rowLimits.recipes.max;
const recipe = (title: string) => ({ title, servings: 2, instructions: "", ingredients: [] });
/** Recipes written at once, as the application's role: the trigger counts these too. */
const fill = (who: Person, home: string, many: number) => asUser(who.id, (tx) => tx.execute(sql`
  insert into recipes (household_id, title, servings, instructions, created_by_user_id)
  select ${home}, 'Zapas ' || n, 2, '', ${who.id} from generate_series(1, ${many}::int) as n`));
const countRecipes = async (who: Person, home: string) =>
  (await queryAs<{ many: number }>(who.id, "select count(*)::int as many from recipes where household_id = $1", [home])).rows[0].many;
const book = (home: string, titles: string[]) => ({
  householdId: home, requestKey: randomUUID(), book: "Książka", allowDuplicates: [], recipes: titles.map(recipe),
} as Parameters<typeof saveCookbookImport>[1]);

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

describe("limits in the database", () => {
  it("are the ones the messages speak of", async () => {
    const { rows } = await queryAs<{ table: string; args: string }>(null, `
      select c.relname as table, encode(t.tgargs, 'escape') as args from pg_trigger t join pg_class c on c.oid = t.tgrelid
      where t.tgname = 'row_limit' order by 1`);
    expect(Object.fromEntries(rows.map(({ table, args }) => [table, Number(args.split("\\000").filter(Boolean).at(-1))])))
      .toEqual(Object.fromEntries(Object.entries(rowLimits).map(([table, limit]) => [table, limit.max])));
  });

  it("cover every table one person can fill, or there is a reason why not", async () => {
    const bounded: Record<string, string> = {
      budget_lines: "a category of a planned month", budget_months: "one per month, 2000–2100", monthly_contribution_plans: "a member in a planned month",
      calendar_feeds: "one per person", dashboard_layouts: "one per person", notification_settings: "one per person", week_review_dismissals: "one per person",
      cookbook_imports: "20 a day per person", expenses: "one per journal entry", price_receipts: "one per expense",
      price_product_names: "one per name on a receipt", price_shop_names: "one per seller on a receipt",
      push_deliveries: "written by the sender, removed after days", push_subscriptions: "10 per person",
      recipe_ingredients: "200 per recipe", recurring_bill_settlements: "one per bill and month", recurring_bill_versions: "one per bill and month",
      task_lists: "one per person and household", task_series_people: "members of the household", task_steps: "50 per task",
      week_review_steps: "five per review", week_reviews: "one per week, 2000–2100",
    };
    const tables = (await applicationTables()).map(({ name }) => name);
    expect(tables.filter((name) => !(name in rowLimits) && !(name in bounded)), "add a `row_limit` trigger or a reason").toEqual([]);
    expect(Object.keys(bounded).filter((name) => !tables.includes(name) || name in rowLimits)).toEqual([]);
  });
});

describe(`${max} recipes per household`, () => {
  it("holds for parallel saves by two people, whichever way they come", async () => {
    const home = await household(ola, "Dom pełen przepisów");
    await join(home, jan.id);
    await fill(ola, home, max - 3);
    const results = await Promise.allSettled([
      ...Array.from({ length: 6 }, (_, index) => createRecipe(index % 2 ? ola.id : jan.id, home, recipe(`Nowy ${index}`))),
      saveCookbookImport(jan.id, book(home, ["Z książki A", "Z książki B"])),
    ]);
    expect(await countRecipes(ola, home)).toBe(max);
    for (const result of results) if (result.status === "rejected") expect(result.reason).toBeInstanceOf(RowLimitError);
  });

  it("is said plainly in the editor, the cookbook import and the meal plan import, and nothing is half saved", async () => {
    const home = await household(ola, "Dom prawie pełen");
    await fill(ola, home, max - 1);
    request.headers = ola.headers;
    expect(await saveCookbookImport(ola.id, book(home, ["Jeden", "Dwa"]))).toEqual({ kind: "recipe_limit", left: 1 });
    const plan = (titles: string[]) => {
      const data = form({ householdId: home, requestKey: randomUUID(), mode: "append", raw: JSON.stringify({
        format: "life-os/jadlospis", version: 1, days: [{ date: today, meals: titles.map((title) => ({ slot: "obiad", recipe: title })) }],
        recipes: titles.map((title) => ({ title, servings: 2, ingredients: ["sól"] })),
      }) });
      for (const title of titles) data.append("create", title.toLowerCase());
      return data;
    };
    expect(await commitMealPlanImportAction({}, plan(["zupa", "sos"]))).toEqual({ error: rowLimits.recipes.message });
    expect(await countRecipes(ola, home)).toBe(max - 1);
    expect((await queryAs(ola.id, "select 1 from meal_plan_entries where household_id = $1", [home])).rowCount).toBe(0);

    const editor = () => createRecipeAction({}, form({ householdId: home, title: "Ostatni", servings: "2", instructions: "", ingredientsText: "sól" }));
    await expect(editor()).rejects.toThrow("REDIRECT /przepisy/");
    expect(await editor()).toEqual({ error: rowLimits.recipes.message });
    expect(rowLimits.recipes.message).toContain("3000");
    // Another household of the same person has room of its own, and a recipe removed makes room again.
    await createRecipe(ola.id, await household(ola, "Drugi dom"), recipe("Zupa"));
    await asUser(ola.id, (tx) => tx.execute(sql`delete from recipes where household_id = ${home} and title = 'Ostatni'`));
    await createRecipe(ola.id, home, recipe("Po sprzątaniu"));
  });
});

it(`${cookbookSavesPerDay} cookbook saves a day per person, also in parallel and across households`, async () => {
  const ewa = await person("Ewa");
  const [first, second] = [await household(ewa, "Pierwszy"), await household(ewa, "Drugi")];
  await join(first, jan.id);
  for (let index = 0; index < cookbookSavesPerDay - 1; index++) {
    expect(await saveCookbookImport(ewa.id, book(index % 2 ? first : second, [`Danie ${index}`]))).toMatchObject({ kind: "saved" });
  }
  const last = [book(first, ["Równolegle A"]), book(second, ["Równolegle B"])];
  const answers = await Promise.all(last.map((input) => saveCookbookImport(ewa.id, input)));
  expect(answers.map(({ kind }) => kind).sort()).toEqual(["daily_limit", "saved"]);
  // The same save sent again is still a repeat, and someone else has their own 20.
  const kept = last[answers.findIndex(({ kind }) => kind === "saved")];
  expect(await saveCookbookImport(ewa.id, kept)).toMatchObject({ kind: "saved", replayed: true });
  expect(await saveCookbookImport(jan.id, book(first, ["Danie Jana"]))).toMatchObject({ kind: "saved" });
});

describe("the high limits", () => {
  it("refuse the calendar's changed occurrences by the event's author", async () => {
    const [iga, home] = await person("Iga").then(async (someone) => [someone, await household(someone, "Dom serii")] as const);
    const daily = { startTime: null, endTime: null, visibility: "shared" as const, repeat: { frequency: "daily" as const, interval: 1 } };
    const { id } = await createCalendarEvent(iga.id, home, { title: "Codziennie", day: "2030-01-01", ...daily });
    const { id: other } = await createCalendarEvent(iga.id, home, { title: "Też codziennie", day: "2030-01-01", ...daily });
    await asUser(iga.id, (tx) => tx.execute(sql`
      insert into calendar_event_exceptions (event_id, occurrence_day, cancelled)
      select ${id}::uuid, date '2030-01-02' + n, true from generate_series(1, ${rowLimits.calendar_event_exceptions.max}::int) as n`));
    await expect(deleteCalendarEvent(iga.id, { id: other, occurrence: "2030-01-05", scope: "only" })).rejects.toThrow(rowLimits.calendar_event_exceptions.message);
  });

  it("refuse one more task on a full list, and only there", async () => {
    const iga = await person("Iga");
    const home = await household(iga, "Dom zadań");
    await addTask(iga.id, { scope: "personal", title: "Pierwsze", plannedFor: today });
    await asUser(iga.id, (tx) => tx.execute(sql`
      insert into tasks (task_list_id, title, created_by_user_id)
      select l.id, 'Zadanie ' || n, ${iga.id} from task_lists l, generate_series(1, ${rowLimits.tasks.max - 1}::int) as n where l.owner_user_id = ${iga.id}`));
    await expect(addTask(iga.id, { scope: "personal", title: "Za dużo", plannedFor: monday })).rejects.toThrow(rowLimits.tasks.message);
    await addTask(iga.id, { scope: "household", householdId: home, title: "Wspólne", plannedFor: today, assignedUserId: null });
  });
});
