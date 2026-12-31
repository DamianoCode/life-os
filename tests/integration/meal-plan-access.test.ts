import "dotenv/config";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { appPool, asUser } from "../../src/db/database";
import { recipeIngredients } from "../../src/db/kitchen-schema";
import { auth, authDb } from "../../src/lib/auth";
import { createRecipe, deleteRecipe, updateRecipe } from "../../src/modules/kitchen/recipes";
import { addShoppingItems, listShoppingItems } from "../../src/modules/kitchen/shopping";
import type { RecipeInput } from "../../src/modules/kitchen/validation";
import {
  addMealPlanEntryAction, addWeekToShoppingAction, deleteMealPlanEntryAction, updateMealPlanEntryAction,
} from "../../src/modules/meal-plan/actions";
import {
  addMealPlanEntry, deleteMealPlanEntry, listMealPlan, listWeekIngredients,
  markEntriesAddedToList, MealPlanAccessError, moveMealPlanEntry, updateMealPlanEntry,
} from "../../src/modules/meal-plan/service";
import { planWeekShopping } from "../../src/modules/meal-plan/shopping-plan";
import { addWeekToShopping } from "../../src/modules/meal-plan/shopping";
import { getWeekShoppingSource } from "../../src/modules/meal-plan/shopping-source";
import { getMealPlanSnapshot } from "../../src/modules/meal-plan/snapshot";
import type { AddWeekToShoppingInput } from "../../src/modules/meal-plan/validation";
import { addPantryItems } from "../../src/modules/pantry/service";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: vi.fn() }));

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

async function account(name: string) {
  const email = `${randomUUID()}@example.test`;
  const result = await auth.api.signUpEmail({ body: { name, email, password: randomUUID() }, returnHeaders: true });
  const cookie = result.headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ");
  return { email, id: result.response.user.id, headers: new Headers({ cookie }) };
}

async function household(owner: Awaited<ReturnType<typeof account>>) {
  const result = await auth.api.createOrganization({
    headers: owner.headers, body: { name: "Jadłospis testowy", slug: randomUUID() },
  });
  if (!result) throw new Error("Missing test household");
  return result.id;
}

async function queryAsUser(userId: string, query: string, params: unknown[]) {
  const client = await appPool.connect();
  try {
    await client.query("begin");
    await client.query("select set_config('life_os.user_id', $1, true)", [userId]);
    return await client.query(query, params);
  } finally {
    try {
      await client.query("rollback");
    } finally {
      client.release();
    }
  }
}

const soup: RecipeInput = {
  title: "Zupa pomidorowa",
  servings: 4,
  instructions: "",
  ingredients: [
    { name: "pomidorów", quantity: 0.5, unit: "kg" },
    { name: "sól", quantity: null, unit: null, usuallyAtHome: true },
  ],
};

const monday = "2026-12-07";
const tuesday = "2026-12-08";
const lunch = { day: monday, slot: "obiad" } as const;
const insertEntry = `
  insert into meal_plan_entries (household_id, created_by_user_id, recipe_id, day, slot, position, title, servings)
  values ($1, $2, $3, '2026-12-07', 'obiad', 0, 'Zupa', 2)
`;

describe("household meal plan", () => {
  let owner: Awaited<ReturnType<typeof account>>;
  let member: Awaited<ReturnType<typeof account>>;
  let outsider: Awaited<ReturnType<typeof account>>;
  let home: string;
  let otherHome: string;
  let privateEntryId: string;

  beforeAll(async () => {
    [owner, member, outsider] = await Promise.all([account("Planista"), account("Domownik"), account("Gość")]);
    [home, otherHome] = await Promise.all([household(owner), household(outsider)]);
    await auth.api.addMember({ body: { organizationId: home, userId: member.id, role: "member" } });
    ({ id: privateEntryId } = await addMealPlanEntry(owner.id, home, {
      day: "2026-11-30", slot: "kolacja", title: "Prywatna kolacja",
    }));
  }, 20_000);

  afterAll(async () => {
    await Promise.all([appPool.end(), authDb.$client.end()]);
  });

  it("returns access errors for actions targeting a foreign household or entry", async () => {
    vi.mocked(revalidatePath).mockClear();
    vi.mocked(headers).mockResolvedValueOnce(outsider.headers);
    await expect(addMealPlanEntryAction({}, form({ householdId: home, ...lunch, title: "Obca zupa" })))
      .resolves.toEqual({ error: "Utracono dostęp do tego gospodarstwa." });
    vi.mocked(headers).mockResolvedValueOnce(outsider.headers);
    await expect(deleteMealPlanEntryAction({}, form({ id: privateEntryId })))
      .resolves.toEqual({ error: "Ten wpis jest już niedostępny." });
    expect(revalidatePath).not.toHaveBeenCalled();
    await expect(getMealPlanSnapshot(outsider.id, home, "2026-W50")).resolves.toBeNull();
    await expect(getWeekShoppingSource(outsider.id, home, "2026-W50")).resolves.toBeNull();
  });

  it("returns action state and revalidates the week and dashboard after successful mutations", async () => {
    const week = "2026-W51";
    const day = "2026-12-14";
    vi.mocked(revalidatePath).mockClear();
    vi.mocked(headers).mockResolvedValueOnce(member.headers);
    const result = await addMealPlanEntryAction({}, form({ householdId: home, day, slot: "obiad", title: "Krem" }));
    expect(result).toEqual({ entryId: expect.any(String) });
    const { entryId } = result;
    if (!entryId) throw new Error("Missing meal plan entry ID");
    const id = entryId;

    vi.mocked(headers).mockResolvedValueOnce(member.headers);
    await expect(updateMealPlanEntryAction({}, form({ id, servings: "3", note: "Bez grzanek" })))
      .resolves.toEqual({ notice: "Zapisano zmiany." });
    await expect(getMealPlanSnapshot(owner.id, home, week)).resolves.toMatchObject({
      week,
      days: [day, "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"],
      entries: [{ id, title: "Krem", servings: 3, note: "Bez grzanek" }],
    });

    vi.mocked(headers).mockResolvedValueOnce(member.headers);
    await expect(deleteMealPlanEntryAction({}, form({ id }))).resolves.toEqual({ notice: "Usunięto z jadłospisu." });
    await expect(listMealPlan(owner.id, home, day, day)).resolves.toEqual([]);
    expect(vi.mocked(revalidatePath).mock.calls).toEqual([
      ["/jadlospis"], ["/kalendarz"], ["/"], ["/jadlospis"], ["/kalendarz"], ["/"], ["/jadlospis"], ["/kalendarz"], ["/"],
    ]);
  });

  it("keeps positions contiguous after insertion, moves in both directions, cross-cell moves and deletion", async () => {
    const add = (title: string, position?: number) => addMealPlanEntry(member.id, home, { ...lunch, title, position });
    const { id: first } = await add("Pierwsze");
    const { id: last } = await add("Ostatnie");
    const { id: middle } = await add("Środkowe", 1);
    const { id: breakfast } = await addMealPlanEntry(member.id, home, {
      day: monday, slot: "sniadanie", title: "Omlet",
    });
    const { id: dinner } = await addMealPlanEntry(member.id, home, {
      day: tuesday, slot: "kolacja", title: "Kanapki",
    });
    const order = async () => (await listMealPlan(owner.id, home, monday, tuesday)).map(({ id, position }) => [id, position]);
    expect(await order()).toEqual([[breakfast, 0], [first, 0], [middle, 1], [last, 2], [dinner, 0]]);
    await moveMealPlanEntry(member.id, { id: first, ...lunch, position: 99 });
    expect(await order()).toEqual([[breakfast, 0], [middle, 0], [last, 1], [first, 2], [dinner, 0]]);
    await moveMealPlanEntry(owner.id, { id: first, ...lunch, position: -1 });
    expect(await order()).toEqual([[breakfast, 0], [first, 0], [middle, 1], [last, 2], [dinner, 0]]);
    await moveMealPlanEntry(member.id, { id: middle, day: tuesday, slot: "kolacja", position: 0 });
    expect(await order()).toEqual([[breakfast, 0], [first, 0], [last, 1], [middle, 0], [dinner, 1]]);
    await updateMealPlanEntry(owner.id, { id: middle, title: "  Resztki  ", servings: 3, note: "Podgrzać" });
    expect(await listMealPlan(member.id, home, tuesday, tuesday)).toMatchObject([
      { id: middle, title: "Resztki", servings: 3, note: "Podgrzać", recipeId: null },
      { id: dinner, servings: 2, note: null },
    ]);
    await deleteMealPlanEntry(member.id, middle);
    expect(await order()).toEqual([[breakfast, 0], [first, 0], [last, 1], [dinner, 0]]);
  });

  it("uses recipe defaults and retains the copied title when the source recipe is deleted", async () => {
    const recipeId = await createRecipe(owner.id, home, soup);
    const day = "2026-12-09";
    const { id } = await addMealPlanEntry(member.id, home, { ...lunch, day, recipeId, title: "Inna nazwa" });
    await expect(listMealPlan(owner.id, home, day, day)).resolves.toMatchObject([
      { id, title: soup.title, recipeId, recipeTitle: soup.title, recipeServings: 4, servings: 4 },
    ]);
    await expect(updateMealPlanEntry(member.id, { id, servings: 2, title: "Nowa nazwa" }))
      .rejects.toMatchObject({ name: "ZodError", issues: [expect.objectContaining({ path: ["title"] })] });
    await updateMealPlanEntry(member.id, { id, servings: 2, note: null });
    await updateRecipe(owner.id, recipeId, { ...soup, title: "Zupa po zmianie", servings: 6 });
    await expect(listMealPlan(member.id, home, day, day)).resolves.toMatchObject([
      { id, title: soup.title, recipeTitle: "Zupa po zmianie", recipeServings: 6, servings: 2 },
    ]);
    await deleteRecipe(member.id, recipeId);
    await expect(listMealPlan(owner.id, home, day, day)).resolves.toMatchObject([
      { id, title: soup.title, recipeId: null, recipeTitle: null, recipeServings: null, servings: 2 },
    ]);
    await updateMealPlanEntry(owner.id, { id, title: "Ostatnia porcja zupy", servings: 1 });
  });

  it("serializes concurrent additions to the same cell", async () => {
    const day = "2026-12-10";
    const added = await Promise.all(Array.from({ length: 10 }, (_, index) =>
      addMealPlanEntry(index % 2 ? owner.id : member.id, home, { ...lunch, day, title: `Danie ${index}` }),
    ));
    const rows = await listMealPlan(member.id, home, day, day);
    expect(rows.map(({ position }) => position)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(new Set(rows.map(({ id }) => id))).toEqual(new Set(added.map(({ id }) => id)));
  });

  it("returns ingredient aliases and pantry flags and marks only the requested household's entries", async () => {
    const recipeId = await createRecipe(owner.id, home, soup);
    await asUser(owner.id, async (tx) => {
      await tx.update(recipeIngredients).set({ shoppingName: "Pomidory" })
        .where(and(eq(recipeIngredients.recipeId, recipeId), eq(recipeIngredients.position, 0)));
    });
    const day = "2026-12-11";
    const { id } = await addMealPlanEntry(owner.id, home, { ...lunch, day, recipeId, servings: 6 });
    const { id: plain } = await addMealPlanEntry(owner.id, home, { ...lunch, day, title: "Resztki" });
    const emptyRecipe = await createRecipe(owner.id, home, { ...soup, ingredients: [] });
    const { id: empty } = await addMealPlanEntry(owner.id, home, { ...lunch, day, recipeId: emptyRecipe });
    const { id: foreign } = await addMealPlanEntry(outsider.id, otherHome, { ...lunch, day, title: "Inny dom" });
    await expect(listWeekIngredients(member.id, home, day, day)).resolves.toEqual([
      {
        entryId: id, servings: 6, recipeServings: 4, addedToListAt: null, cooked: false, ingredients: [
          { name: "pomidorów", shoppingName: "Pomidory", quantity: 0.5, unit: "kg", usuallyAtHome: false },
          { name: "sól", shoppingName: null, quantity: null, unit: null, usuallyAtHome: true },
        ],
      },
      { entryId: empty, servings: 4, recipeServings: 4, addedToListAt: null, cooked: false, ingredients: [] },
    ]);
    await markEntriesAddedToList(member.id, home, [id, foreign]);
    await expect(listWeekIngredients(owner.id, home, day, day)).resolves.toMatchObject([
      { entryId: id, addedToListAt: expect.any(Date) },
      { entryId: empty, addedToListAt: null },
    ]);
    await addPantryItems(owner.id, home, [{ name: "Pomidory", unit: "kg", quantity: 0.25, expiresOn: null }]);
    const source = await getWeekShoppingSource(member.id, home, "2026-W50");
    expect(source).toMatchObject({
      week: "2026-W50",
      entries: [{ entryId: id, addedToListAt: expect.any(Date) }, { entryId: empty, ingredients: [] }],
    });
    expect(source?.pantry).toEqual([{ name: "Pomidory", unit: "kg", quantity: 0.25, packageQuantity: null, packageUnit: null }]);
    expect((await listMealPlan(owner.id, home, day, day)).find((entry) => entry.id === plain)?.addedToListAt).toBeNull();
    await expect(listMealPlan(outsider.id, otherHome, day, day)).resolves.toMatchObject([{ id: foreign, addedToListAt: null }]);
  });

  it("rejects foreign recipe references even if the caller belongs to both households", async () => {
    await auth.api.addMember({ body: { organizationId: otherHome, userId: owner.id, role: "member" } });
    const foreignRecipe = await createRecipe(outsider.id, otherHome, soup);
    await expect(addMealPlanEntry(owner.id, home, { ...lunch, recipeId: foreignRecipe }))
      .rejects.toBeInstanceOf(MealPlanAccessError);
    await expect(queryAsUser(owner.id, insertEntry, [home, owner.id, foreignRecipe]))
      .rejects.toMatchObject({ code: "42501" });
  });

  it("offers the week in the words and units of the list, so the items join there, and leaves the recipe as it is", async () => {
    const target = await household(owner);
    const recipeId = await createRecipe(owner.id, target, {
      title: "Risotto", servings: 2, instructions: "",
      ingredients: [{ name: "ryżu", quantity: 300, unit: "g" }, { name: "mleka", quantity: 500, unit: "ml" }],
    });
    const { id } = await addMealPlanEntry(owner.id, target, { ...lunch, recipeId });
    await addPantryItems(owner.id, target, [{ name: "ryż", quantity: 0.2, unit: "kg", location: "szafka", expiresOn: null }, { name: "mleko", quantity: 1, unit: "l", location: "lodowka", expiresOn: null }]);
    await addShoppingItems(owner.id, target, [{ name: "Ryż", quantity: 1, unit: "kg" }]);
    const source = (await getWeekShoppingSource(owner.id, target, "2026-W50"))!;
    const rows = planWeekShopping(source.entries, { pantry: source.pantry, list: source.list });
    expect(rows.map(({ name, unit, toBuy, selected }) => [name, unit, toBuy, selected])).toEqual([["ryż", "kg", 0.1, true], ["mleko", "ml", 0, false]]);

    await addWeekToShopping(owner.id, target, {
      week: "2026-W50", entryIds: [id], includeAlreadyAdded: false, items: rows.filter(({ selected }) => selected).map(({ name, unit, toBuy }) => ({ name, unit, quantity: toBuy })),
    });
    expect((await listShoppingItems(owner.id, target)).map(({ name, quantity, unit }) => [name, quantity, unit])).toEqual([["Ryż", 1.1, "kg"]]);
    expect((await listWeekIngredients(owner.id, target, monday, monday))[0].ingredients.map(({ name, shoppingName }) => [name, shoppingName]))
      .toEqual([["ryżu", null], ["mleka", null]]);
  });

  it("merges shopping items and marks every entry once unless the user opts in to adding again", async () => {
    const target = await household(owner);
    const recipeId = await createRecipe(owner.id, target, soup);
    const first = await addMealPlanEntry(owner.id, target, { ...lunch, recipeId });
    const second = await addMealPlanEntry(owner.id, target, { ...lunch, day: tuesday, recipeId });
    await addShoppingItems(owner.id, target, [{ name: "Pomidory", quantity: 0.25, unit: "kg" }]);
    const input: AddWeekToShoppingInput = {
      week: "2026-W50", entryIds: [first.id, second.id], includeAlreadyAdded: false,
      items: [{ name: "pomidory", quantity: 1, unit: "kg" }, { name: "Cebula", quantity: null, unit: null }],
    };
    const submit = (includeAlreadyAdded = false) =>
      addWeekToShopping(owner.id, target, { ...input, includeAlreadyAdded });

    await expect(submit()).resolves.toEqual({ added: 2, alreadyAdded: false, cooked: false });
    const shopping = await listShoppingItems(owner.id, target);
    expect(shopping).toHaveLength(2);
    expect(shopping).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "Pomidory", quantity: 1.25 }),
      expect.objectContaining({ name: "Cebula", quantity: null }),
    ]));
    const plan = await listMealPlan(owner.id, target, monday, tuesday);
    expect(plan).toMatchObject([
      { id: first.id, addedToListAt: expect.any(Date) }, { id: second.id, addedToListAt: expect.any(Date) },
    ]);

    await expect(submit()).resolves.toEqual({ added: 0, alreadyAdded: true, cooked: false });
    await expect(listShoppingItems(owner.id, target)).resolves.toEqual(shopping);
    await expect(listMealPlan(owner.id, target, monday, tuesday)).resolves.toEqual(plan);

    await expect(submit(true)).resolves.toEqual({ added: 2, alreadyAdded: false, cooked: false });
    const repeated = await listShoppingItems(owner.id, target);
    expect(repeated).toHaveLength(2);
    expect(repeated.find(({ name }) => name === "Pomidory")?.quantity).toBe(2.25);
  });

  it("rejects a mixed selection containing an entry from another household or week without writing", async () => {
    const [target, foreignHome] = await Promise.all([household(owner), household(owner)]);
    const entry = await addMealPlanEntry(owner.id, target, { ...lunch, title: "Obiad" });
    const foreign = await addMealPlanEntry(owner.id, foreignHome, { ...lunch, title: "Inne gospodarstwo" });
    const nextWeek = await addMealPlanEntry(owner.id, target, { ...lunch, day: "2026-12-14", title: "Inny tydzień" });

    for (const invalid of [foreign, nextWeek]) {
      await expect(addWeekToShopping(owner.id, target, {
        week: "2026-W50", entryIds: [entry.id, invalid.id], includeAlreadyAdded: false,
        items: [{ name: "Pomidory", quantity: 1, unit: "kg" }],
      })).rejects.toBeInstanceOf(MealPlanAccessError);
    }

    await expect(listShoppingItems(owner.id, target)).resolves.toEqual([]);
    await expect(listMealPlan(owner.id, target, monday, "2026-12-14")).resolves.toMatchObject([
      { id: entry.id, addedToListAt: null }, { id: nextWeek.id, addedToListAt: null },
    ]);
    await expect(listMealPlan(owner.id, foreignHome, monday, monday)).resolves.toMatchObject([
      { id: foreign.id, addedToListAt: null },
    ]);
  });

  it("serializes concurrent submissions of the same entries", async () => {
    const target = await household(owner);
    const recipeId = await createRecipe(owner.id, target, soup);
    const { id } = await addMealPlanEntry(owner.id, target, { ...lunch, recipeId });
    const submit = () => addWeekToShopping(owner.id, target, {
      week: "2026-W50", entryIds: [id], includeAlreadyAdded: false,
      items: [{ name: "Pomidory", quantity: 1, unit: "kg" }],
    });
    const results = await Promise.all([submit(), submit()]);
    expect(results).toHaveLength(2);
    expect(results).toEqual(expect.arrayContaining([
      { added: 1, alreadyAdded: false, cooked: false }, { added: 0, alreadyAdded: true, cooked: false },
    ]));
    await expect(listShoppingItems(owner.id, target)).resolves.toMatchObject([{ name: "Pomidory", quantity: 1 }]);
    await expect(listMealPlan(owner.id, target, monday, monday)).resolves.toMatchObject([
      { id, addedToListAt: expect.any(Date) },
    ]);
  });

  it("marks the entry after submitting no selected rows and revalidates all three pages", async () => {
    const target = await household(owner);
    const recipeId = await createRecipe(owner.id, target, soup);
    const { id } = await addMealPlanEntry(owner.id, target, { ...lunch, recipeId });
    const fields = { householdId: target, week: "2026-W50", entry: id, name_0: "Pomidory", q_0: "1", unit_0: "kg" };
    vi.mocked(revalidatePath).mockClear();
    vi.mocked(headers).mockResolvedValueOnce(owner.headers);
    await expect(addWeekToShoppingAction({}, form(fields)))
      .resolves.toEqual({ added: 0, notice: "Dodano 0 pozycji do listy zakupów." });
    expect(vi.mocked(revalidatePath).mock.calls).toEqual([["/jadlospis"], ["/zakupy"], ["/"]]);
    await expect(listShoppingItems(owner.id, target)).resolves.toEqual([]);
    await expect(listMealPlan(owner.id, target, monday, monday)).resolves.toMatchObject([
      { id, addedToListAt: expect.any(Date) },
    ]);

    vi.mocked(revalidatePath).mockClear();
    vi.mocked(headers).mockResolvedValueOnce(owner.headers);
    await expect(addWeekToShoppingAction({}, form({ ...fields, sel_0: "on" }))).resolves.toEqual({
      error: "Ten tydzień jest już na liście zakupów. Zaznacz „Uwzględnij już dodane”, aby dodać ponownie.",
    });
    expect(revalidatePath).not.toHaveBeenCalled();
    await expect(listShoppingItems(owner.id, target)).resolves.toEqual([]);
  });

  it("protects the author and immutable columns in direct life_app SQL", async () => {
    await expect(queryAsUser(member.id, insertEntry, [home, owner.id, null]))
      .rejects.toMatchObject({ code: "42501" });
    await expect(queryAsUser(member.id, "update meal_plan_entries set recipe_id = null where id = $1", [privateEntryId]))
      .rejects.toMatchObject({ code: "42501" });
  });

  async function expectDenied(userId: string) {
    await expect(listMealPlan(userId, home, monday, tuesday)).rejects.toBeInstanceOf(MealPlanAccessError);
    await expect(listWeekIngredients(userId, home, monday, tuesday)).rejects.toBeInstanceOf(MealPlanAccessError);
    await expect(addMealPlanEntry(userId, home, { ...lunch, title: "Zupa" })).rejects.toBeInstanceOf(MealPlanAccessError);
    await expect(moveMealPlanEntry(userId, { ...lunch, id: privateEntryId, position: 0 })).rejects.toBeInstanceOf(MealPlanAccessError);
    await expect(updateMealPlanEntry(userId, { id: privateEntryId, servings: 1 })).rejects.toBeInstanceOf(MealPlanAccessError);
    await expect(deleteMealPlanEntry(userId, privateEntryId)).rejects.toBeInstanceOf(MealPlanAccessError);
    await expect(markEntriesAddedToList(userId, home, [privateEntryId])).rejects.toBeInstanceOf(MealPlanAccessError);

    await expect(queryAsUser(userId, "select id from meal_plan_entries where household_id = $1", [home]))
      .resolves.toMatchObject({ rows: [] });
    await expect(queryAsUser(userId, insertEntry, [home, userId, null])).rejects.toMatchObject({ code: "42501" });
    await expect(queryAsUser(userId, "update meal_plan_entries set servings = 1 where id = $1", [privateEntryId]))
      .resolves.toMatchObject({ rowCount: 0 });
    await expect(queryAsUser(userId, "delete from meal_plan_entries where id = $1", [privateEntryId]))
      .resolves.toMatchObject({ rowCount: 0 });
  }

  it("denies an outsider who knows the identifiers", async () => {
    await expectDenied(outsider.id);
  });

  it("denies a former member while their session is still valid", async () => {
    await auth.api.removeMember({
      headers: owner.headers, body: { organizationId: home, memberIdOrEmail: member.email },
    });
    await expect(auth.api.getSession({ headers: member.headers })).resolves.toMatchObject({ user: { id: member.id } });
    await expectDenied(member.id);
  });
});
