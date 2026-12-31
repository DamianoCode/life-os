import "dotenv/config";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cookedMeals } from "../../src/db/cooking-schema";
import { appPool, asUser } from "../../src/db/database";
import { mealPlanEntries } from "../../src/db/meal-plan-schema";
import { authDb } from "../../src/lib/auth";
import { withAccountExport } from "../../src/modules/account/export";
import { cook, CookingAccessError, findEntryCooking, findLastCooking, getCooking, undoCooking } from "../../src/modules/cooking/service";
import type { CookInput } from "../../src/modules/cooking/validation";
import { createRecipe, deleteRecipe, getRecipe, updateRecipe } from "../../src/modules/kitchen/recipes";
import { commitMealPlanImport } from "../../src/modules/meal-plan/import";
import { addMealPlanEntry, deleteMealPlanEntry, listMealPlan, listWeekIngredients } from "../../src/modules/meal-plan/service";
import { addWeekToShopping } from "../../src/modules/meal-plan/shopping";
import { weekOf } from "../../src/modules/meal-plan/week";
import { addPantryItems, adjustPantryProduct, deletePantryItem, listPantryItems, updatePantryItem } from "../../src/modules/pantry/service";
import type { PantryAddInput } from "../../src/modules/pantry/validation";
import { household, join, leave, person, queryAs, today, type Person } from "../fixtures/full-home";

let ola: Person;
let jan: Person;
let stranger: Person;
let home: string;
beforeAll(async () => {
  [ola, jan, stranger] = await Promise.all([person("Ola"), person("Jan"), person("Obcy")]);
  home = await household(ola, "Dom gotowania");
  await Promise.all([join(home, jan.id), household(stranger, "Obcy dom")]);
}, 20_000);
afterAll(async () => { await Promise.all([appPool.end(), authDb.$client.end()]); });

type Ingredient = { name: string; quantity: number | null; unit: "g" | "szt" | null };
const dish = (ingredients: Ingredient[]) => createRecipe(ola.id, home, { title: "Danie", servings: 2, instructions: "", ingredients });
const buy = (...items: (Omit<PantryAddInput, "expiresOn"> & { expiresOn?: string })[]) =>
  addPantryItems(ola.id, home, items.map((item) => ({ expiresOn: null, ...item })));
/** The household is shared by the tests, so each has a product of its own. */
const product = () => `Produkt ${randomUUID().slice(0, 8)}`;
const stock = async (name: string) => (await listPantryItems(ola.id, home)).filter((row) => row.name === name);
const amounts = async (name: string) => (await stock(name)).map(({ quantity, expiresOn }) => [quantity, expiresOn]);

/** The form as the sheet would send it now, with every ingredient ticked. */
async function form(recipe: string, source: CookInput["source"], change: Partial<CookInput> = {}): Promise<CookInput> {
  const { ingredients } = await getRecipe(ola.id, recipe);
  const names = new Set(ingredients.map(({ name }) => name));
  return {
    requestKey: randomUUID(), source, servings: 2, rows: ingredients.map(({ id }) => ({ id, include: true, amount: null })), sizes: [],
    seen: (await listPantryItems(ola.id, home)).filter((row) => names.has(row.name) && row.quantity > 0).map(({ id, revision }) => ({ id, revision })), ...change,
  };
}
const planned = async (recipeId: string) => (await addMealPlanEntry(ola.id, home, { day: today, slot: "obiad", recipeId, servings: 2 })).id;

describe("cooking a recipe", () => {
  it("takes the nearest date first, remembers it, and gives exactly that back", async () => {
    const name = product();
    await buy({ name, quantity: 200, unit: "g", expiresOn: "2030-01-05" }, { name, quantity: 500, unit: "g", expiresOn: "2030-03-01" });
    const recipe = await dish([{ name, quantity: 300, unit: "g" }]);
    const input = await form(recipe, { recipeId: recipe });
    expect(await cook(ola.id, input)).toEqual({ status: "saved", id: input.requestKey, again: false });
    expect(await amounts(name)).toEqual([[400, "2030-03-01"]]);
    expect(await getCooking(jan.id, input.requestKey)).toMatchObject({
      title: "Danie", servings: 2, cookedBy: "Ola", recipeId: recipe, undoneAt: null, taken: [{ quantity: 200, expiresOn: "2030-01-05" }, { quantity: 100, expiresOn: "2030-03-01" }],
    });
    expect(await findLastCooking(jan.id, { id: recipe, householdId: home })).toMatchObject({ id: input.requestKey });

    // The same form again takes nothing, not even after undoing.
    expect(await cook(ola.id, input)).toMatchObject({ status: "saved", again: true });
    // Somebody uses some more in between: that change stays.
    await adjustPantryProduct(jan.id, home, { name, unit: "g", delta: -50 });
    expect(await undoCooking(jan.id, input.requestKey)).toBe(true);
    expect(await amounts(name)).toEqual([[200, "2030-01-05"], [450, "2030-03-01"]]);
    expect(await undoCooking(ola.id, input.requestKey)).toBe(false);
    expect(await cook(ola.id, input)).toMatchObject({ status: "saved", again: true });
    expect(await amounts(name)).toEqual([[200, "2030-01-05"], [450, "2030-03-01"]]);
    expect(await findLastCooking(ola.id, { id: recipe, householdId: home })).toBeNull();
  });

  it("gives back a batch that was used up and then deleted", async () => {
    const name = product();
    await buy({ name, quantity: 1, unit: "opak", packageQuantity: 500, packageUnit: "g", expiresOn: "2030-02-02", location: "lodowka" });
    const recipe = await dish([{ name, quantity: 500, unit: "g" }]);
    const input = await form(recipe, { recipeId: recipe });
    await cook(ola.id, input);
    const [empty] = await stock(name);
    expect(empty).toMatchObject({ quantity: 0, expiresOn: null });
    await deletePantryItem(ola.id, empty.id);
    await undoCooking(ola.id, input.requestKey);
    expect(await stock(name)).toMatchObject([{ quantity: 1, unit: "opak", packageQuantity: 500, packageUnit: "g", expiresOn: "2030-02-02", location: "lodowka" }]);
  });

  it("saves a package size with its batch and counts with it", async () => {
    const name = product();
    await buy({ name, quantity: 2, unit: "opak" });
    const recipe = await dish([{ name, quantity: 300, unit: "g" }]);
    const [{ id }] = await stock(name);
    expect(await cook(ola.id, await form(recipe, { recipeId: recipe }))).toEqual({ status: "unclear", names: [name] });
    const input = await form(recipe, { recipeId: recipe }, { sizes: [{ batchId: id, quantity: 500, unit: "g" }] });
    await cook(ola.id, input);
    expect(await stock(name)).toMatchObject([{ id, quantity: 1.4, packageQuantity: 500, packageUnit: "g" }]);
    await undoCooking(ola.id, input.requestKey);
    expect(await stock(name)).toMatchObject([{ id, quantity: 2, packageQuantity: 500, packageUnit: "g" }]);
  });

  it("saves nothing when a batch it would use, or the recipe, changed since the sheet", async () => {
    const [name, other] = [product(), product()];
    await buy({ name, quantity: 500, unit: "g" }, { name: other, quantity: 100, unit: "g" });
    const recipe = await dish([{ name, quantity: 300, unit: "g" }, { name: other, quantity: 50, unit: "g" }]);
    const input = await form(recipe, { recipeId: recipe });
    const [batch] = await stock(name);
    await updatePantryItem(jan.id, batch.id, { quantity: 450, location: batch.location, expiresOn: null, expectedRevision: batch.revision });
    expect(await cook(ola.id, input)).toEqual({ status: "stale", what: "pantry" });
    expect([await amounts(name), await amounts(other)]).toEqual([[[450, null]], [[100, null]]]);

    // A purchase that expires sooner would be used now; one that only waits its turn does not matter.
    const fresh = await form(recipe, { recipeId: recipe });
    await buy({ name: other, quantity: 1, unit: "szt" });
    await buy({ name, quantity: 10, unit: "g", expiresOn: "2030-01-01" });
    expect(await cook(ola.id, fresh)).toEqual({ status: "stale", what: "pantry" });

    const beforeEdit = await form(recipe, { recipeId: recipe });
    await updateRecipe(ola.id, recipe, { title: "Danie", servings: 2, instructions: "", ingredients: [{ name, quantity: 1, unit: "g" }] });
    expect(await cook(ola.id, beforeEdit)).toEqual({ status: "stale", what: "recipe" });
    expect((await queryAs(ola.id, "select 1 from cooked_meals where recipe_id = $1", [recipe])).rowCount).toBe(0);
  });

  it("lets two people cook from one batch at once without losing or inventing any of it", async () => {
    const name = product();
    await buy({ name, quantity: 500, unit: "g" });
    const recipe = await dish([{ name, quantity: 300, unit: "g" }]);
    const [first, second] = [await form(recipe, { recipeId: recipe }), await form(recipe, { recipeId: recipe })];
    const results = await Promise.all([cook(ola.id, first), cook(jan.id, second), cook(ola.id, first)]);
    // One form wins; the other saw a pantry that is no more. The repeated one is the same cooking.
    expect(await amounts(name)).toEqual([[200, null]]);
    expect(results.filter(({ status }) => status === "stale").length).toBeGreaterThan(0);
    expect((await queryAs(ola.id, "select 1 from cooked_meals where recipe_id = $1", [recipe])).rowCount).toBe(1);
  });

  it("undoes once when two people ask at the same time", async () => {
    const name = product();
    await buy({ name, quantity: 500, unit: "g" });
    const recipe = await dish([{ name, quantity: 300, unit: "g" }]);
    const input = await form(recipe, { recipeId: recipe });
    await cook(ola.id, input);
    expect((await Promise.all([undoCooking(ola.id, input.requestKey), undoCooking(jan.id, input.requestKey)])).sort()).toEqual([false, true]);
    expect(await amounts(name)).toEqual([[500, null]]);
  });
});

describe("cooking a planned dish", () => {
  it("happens once, also when two people tap together, and again only after undoing", async () => {
    const name = product();
    await buy({ name, quantity: 1000, unit: "g" });
    const recipe = await dish([{ name, quantity: 300, unit: "g" }]);
    const entryId = await planned(recipe);
    const forms = [await form(recipe, { entryId }), await form(recipe, { entryId })];
    const results = await Promise.all([cook(ola.id, forms[0]), cook(jan.id, forms[1])]);
    expect(results.map(({ status }) => status).sort()).toEqual(["cooked", "saved"]);
    expect(await amounts(name)).toEqual([[700, null]]);
    const cooking = (await findEntryCooking(jan.id, entryId))!;
    expect((await listMealPlan(ola.id, home, today, today)).find(({ id }) => id === entryId)?.cookedAt).toBeInstanceOf(Date);

    await undoCooking(jan.id, cooking);
    expect(await findEntryCooking(ola.id, entryId)).toBeNull();
    expect(await cook(jan.id, await form(recipe, { entryId }))).toMatchObject({ status: "saved", again: false });
    expect(await amounts(name)).toEqual([[700, null]]);
  });

  it("leaves nothing to shop for, also from a sheet opened before", async () => {
    const recipe = await dish([{ name: product(), quantity: 300, unit: "g" }]);
    const entryId = await planned(recipe);
    const week = { week: weekOf(today), entryIds: [entryId], items: [{ name: "x", quantity: 1, unit: null }], includeAlreadyAdded: true };
    await cook(ola.id, await form(recipe, { entryId }));
    expect((await listWeekIngredients(ola.id, home, today, today)).find((entry) => entry.entryId === entryId)?.cooked).toBe(true);
    expect(await addWeekToShopping(ola.id, home, week)).toEqual({ added: 0, alreadyAdded: false, cooked: true });
    await undoCooking(ola.id, (await findEntryCooking(ola.id, entryId))!);
    expect(await addWeekToShopping(ola.id, home, week)).toMatchObject({ added: 1, cooked: false });
  });

  it("only marks a dish without a recipe", async () => {
    const { id: entryId } = await addMealPlanEntry(ola.id, home, { day: today, slot: "kolacja", title: "Pizza na mieście", servings: 2 });
    const requestKey = randomUUID();
    expect(await cook(jan.id, { requestKey, source: { entryId }, servings: 2, rows: [], sizes: [], seen: [] })).toMatchObject({ status: "saved" });
    expect(await getCooking(ola.id, requestKey)).toMatchObject({ title: "Pizza na mieście", recipeId: null, entryId, cookedBy: "Jan", taken: [] });
  });

  it("keeps the record when the dish or the recipe goes, and can still be undone", async () => {
    const name = product();
    await buy({ name, quantity: 1000, unit: "g" });
    const recipe = await dish([{ name, quantity: 100, unit: "g" }]);
    const [first, second] = [await planned(recipe), await planned(recipe)];
    const keys: string[] = [];
    for (const entryId of [first, second]) {
      const input = await form(recipe, { entryId });
      await cook(ola.id, input);
      keys.push(input.requestKey);
    }
    await deleteMealPlanEntry(ola.id, first);
    expect(await getCooking(ola.id, keys[0])).toMatchObject({ entryId: null, recipeId: recipe });
    await deleteRecipe(ola.id, recipe);
    expect(await getCooking(ola.id, keys[1])).toMatchObject({ entryId: second, recipeId: null, title: "Danie", householdId: home });
    // An import that replaces the day deletes dishes too.
    await commitMealPlanImport(ola.id, home, {
      requestKey: randomUUID(), mode: "replace", createRecipes: [],
      raw: JSON.stringify({ format: "life-os/jadlospis", version: 1, days: [{ date: today, meals: [{ slot: "obiad", title: "Coś innego" }] }] }),
    });
    expect(await getCooking(ola.id, keys[1])).toMatchObject({ entryId: null });
    for (const key of keys) await undoCooking(ola.id, key);
    expect(await amounts(name)).toEqual([[1000, null]]);
  });
});

describe("who may", () => {
  it("nobody outside the household reads, cooks or undoes, and a former member neither", async () => {
    const name = product();
    await buy({ name, quantity: 500, unit: "g" });
    const recipe = await dish([{ name, quantity: 100, unit: "g" }]);
    const input = await form(recipe, { recipeId: recipe });
    await cook(ola.id, input);
    const former = await person("Były");
    await join(home, former.id);
    await leave(home, former.id);
    for (const { id } of [stranger, former]) {
      await expect(cook(id, { ...input, requestKey: randomUUID() })).rejects.toThrow(CookingAccessError);
      await expect(undoCooking(id, input.requestKey)).rejects.toThrow(CookingAccessError);
      await expect(getCooking(id, input.requestKey)).rejects.toThrow(CookingAccessError);
    }
    // Somebody else's key does not say whose it is.
    const theirHome = await household(stranger, "Drugi obcy");
    const theirRecipe = await createRecipe(stranger.id, theirHome, { title: "Obce", servings: 2, instructions: "", ingredients: [] });
    await expect(cook(stranger.id, { requestKey: input.requestKey, source: { recipeId: theirRecipe }, servings: 2, rows: [], sizes: [], seen: [] })).rejects.toThrow(CookingAccessError);
    expect(await amounts(name)).toEqual([[400, null]]);
  });

  it("the database lets a member neither rewrite the record nor sign it with another name", async () => {
    const recipe = await dish([]);
    const id = randomUUID();
    await cook(ola.id, { requestKey: id, source: { recipeId: recipe }, servings: 2, rows: [], sizes: [], seen: [] });
    const refused = (query: string, params: unknown[]) => expect(queryAs(ola.id, query, params)).rejects.toMatchObject({ code: "42501" });
    await refused("delete from cooked_meals where id = $1", [id]);
    await refused("update cooked_meals set servings = 1 where id = $1", [id]);
    await refused("update cooked_meals set undone_at = now(), undone_by_user_id = $2 where id = $1", [id, jan.id]);
    await refused("insert into cooked_meals (id, household_id, title, servings, cooked_by_user_id) values (gen_random_uuid(), $1, 'x', 1, $2)", [home, jan.id]);
    await refused("delete from cooked_meal_items where household_id = $1", [home]);
    await undoCooking(ola.id, id);
    // Undone for good.
    expect((await queryAs(ola.id, "update cooked_meals set undone_at = null, undone_by_user_id = null where id = $1", [id])).rowCount).toBe(0);
    // One planned dish, one cooking, whatever the code does.
    const entryId = await planned(recipe);
    const twice = () => asUser(ola.id, (tx) => tx.insert(cookedMeals).values({ id: randomUUID(), householdId: home, mealPlanEntryId: entryId, title: "x", servings: 1, cookedByUserId: ola.id }));
    await twice();
    await expect(twice()).rejects.toMatchObject({ cause: { constraint: "cooked_meals_entry_once_idx" } });
  });

  it("the record is in the account's export", async () => {
    const mine = await withAccountExport({ id: ola.id, name: "Ola", email: ola.email }, [{ id: home, name: "Dom" }], async (data) => {
      for await (const part of data.households as unknown as AsyncIterable<{ cookedMeals: AsyncIterable<{ title: string; cookedBy: string; taken: unknown[] }> }>) {
        const meals = [];
        for await (const meal of part.cookedMeals) meals.push(meal);
        return meals;
      }
      return [];
    });
    expect(mine.find(({ taken }) => taken.length === 2)).toMatchObject({ title: "Danie", cookedBy: "Ola", undoneBy: "Jan", taken: [{ quantity: 200, unit: "g" }, { quantity: 100 }] });
    expect(JSON.stringify(mine)).not.toContain(jan.id);
  });
});

it("keeps a planned dish usable for an older version of the app", async () => {
  // It knows nothing of cooking: it edits and deletes the dish with plain statements.
  const { id: entryId } = await addMealPlanEntry(ola.id, home, { day: today, slot: "sniadanie", title: "Owsianka", servings: 2 });
  await cook(ola.id, { requestKey: randomUUID(), source: { entryId }, servings: 2, rows: [], sizes: [], seen: [] });
  await asUser(ola.id, (tx) => tx.update(mealPlanEntries).set({ servings: 3 }).where(eq(mealPlanEntries.id, entryId)));
  const gone = await asUser(ola.id, (tx) => tx.delete(mealPlanEntries).where(and(eq(mealPlanEntries.id, entryId), eq(mealPlanEntries.householdId, home))).returning({ id: mealPlanEntries.id }));
  expect(gone).toEqual([{ id: entryId }]);
});
