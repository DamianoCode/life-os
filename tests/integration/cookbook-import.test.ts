import "dotenv/config";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appPool } from "../../src/db/database";
import { auth, authDb } from "../../src/lib/auth";
import { KitchenAccessError } from "../../src/modules/kitchen/access";
import { saveCookbookImport } from "../../src/modules/kitchen/cookbook/save";
import { parseCookbookSave, type CookbookSaveInput } from "../../src/modules/kitchen/cookbook/save-input";
import { createRecipeInTx, getRecipe, listRecipes } from "../../src/modules/kitchen/recipes";

async function account(name: string) {
  const email = `${randomUUID()}@example.test`;
  const result = await auth.api.signUpEmail({ body: { name, email, password: randomUUID() }, returnHeaders: true });
  const cookie = result.headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ");
  return { id: result.response.user.id, headers: new Headers({ cookie }) };
}

async function household(owner: Awaited<ReturnType<typeof account>>) {
  const result = await auth.api.createOrganization({ headers: owner.headers, body: { name: "Import książki", slug: randomUUID() } });
  if (!result) throw new Error("Missing test household");
  return result.id;
}

/** Runs one statement as `life_app` for the user, then rolls back. */
async function asApp(userId: string, query: string, params: unknown[]) {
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

// Made-up recipes only.
const recipe = (title: string, page: number) => ({
  title, servings: 4, prepMinutes: 30, instructions: "Wymieszaj.\nUpiecz.", sourcePage: page,
  ingredients: [
    { name: "masła", quantity: 100, unit: "g" as const, note: null, shoppingName: "masło" },
    { name: "ząbki czosnku", quantity: 2, unit: null, note: null, shoppingName: null },
  ],
});

function input(householdId: string, book: string, titles: string[], requestKey: string = randomUUID()): CookbookSaveInput {
  const parsed = parseCookbookSave({ householdId, requestKey, book, recipes: titles.map((title, index) => recipe(title, index + 3)) });
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.input;
}

describe("cookbook import save", () => {
  let owner: Awaited<ReturnType<typeof account>>;
  let member: Awaited<ReturnType<typeof account>>;
  let stranger: Awaited<ReturnType<typeof account>>;
  let home: string;
  let otherHome: string;

  beforeAll(async () => {
    [owner, member, stranger] = await Promise.all([account("Ula testowa"), account("Domownik testowy"), account("Obcy testowy")]);
    [home, otherHome] = await Promise.all([household(owner), household(stranger)]);
    await auth.api.addMember({ body: { organizationId: home, userId: member.id, role: "member" } });
  }, 30_000);

  afterAll(async () => {
    await Promise.all([appPool.end(), authDb.$client.end()]);
  });

  it("saves every chosen recipe with the book, the page and the shopping names", async () => {
    const book = `Kuchnia próbna ${randomUUID().slice(0, 8)}`;
    const result = await saveCookbookImport(owner.id, input(home, book, ["Zupa z rzepy próbnej", "Placki testowe"]));
    expect(result).toEqual({ replayed: false, created: 2, book });
    const saved = await listRecipes(owner.id, home, undefined, book);
    expect(saved.map(({ title, sourceBook, sourcePage, ingredientCount }) => [title, sourceBook, sourcePage, ingredientCount])).toEqual([
      ["Placki testowe", book, 4, 2],
      ["Zupa z rzepy próbnej", book, 3, 2],
    ]);
    const detail = await getRecipe(member.id, saved[1].id);
    expect(detail.ingredients.map(({ name, shoppingName, usuallyAtHome }) => [name, shoppingName, usuallyAtHome])).toEqual([
      ["masła", "masło", false],
      ["ząbki czosnku", null, false],
    ]);
  });

  it("saves all or nothing: a failure after some recipes leaves no recipe and no used key", async () => {
    const book = `Książka niepełna ${randomUUID().slice(0, 8)}`;
    const data = input(home, book, ["Pierwszy próbny", "Drugi próbny", "Trzeci próbny"]);
    let inserted = 0;
    await expect(saveCookbookImport(owner.id, data, {
      insert: async (tx, userId, householdId, recipeInput) => {
        inserted += 1;
        if (inserted === 3) throw new Error("awaria w połowie zapisu");
        return createRecipeInTx(tx, userId, householdId, recipeInput);
      },
    })).rejects.toThrow("awaria w połowie zapisu");
    expect(inserted).toBe(3);
    expect(await listRecipes(owner.id, home, undefined, book)).toEqual([]);
    const { rows } = await asApp(owner.id, "select count(*)::int as count from public.cookbook_imports where request_key = $1", [data.requestKey]);
    expect(rows[0].count).toBe(0);

    // The same key works on the retry, because the failed save claimed nothing.
    await expect(saveCookbookImport(owner.id, data)).resolves.toEqual({ replayed: false, created: 3, book });
    expect(await listRecipes(owner.id, home, undefined, book)).toHaveLength(3);
  });

  it("does not add the recipes twice for the same request key, also from another member", async () => {
    const book = `Książka powtórzona ${randomUUID().slice(0, 8)}`;
    const data = input(home, book, ["Zupa powtórzona"]);
    await expect(saveCookbookImport(owner.id, data)).resolves.toEqual({ replayed: false, created: 1, book });
    await expect(saveCookbookImport(owner.id, data)).resolves.toEqual({ replayed: true, created: 1, book });
    // A different choice under the same key (a retry after a lost answer) still reports the first save.
    await expect(saveCookbookImport(member.id, input(home, "Inna", ["Inny", "Jeszcze inny"], data.requestKey)))
      .resolves.toEqual({ replayed: true, created: 1, book });
    expect(await listRecipes(owner.id, home, undefined, book)).toHaveLength(1);
  });

  it("saves a double click once, even when both requests run at the same time", async () => {
    const book = `Książka dwuklik ${randomUUID().slice(0, 8)}`;
    const data = input(home, book, ["Dwuklik próbny", "Drugi dwuklik"]);
    const results = await Promise.all([saveCookbookImport(owner.id, data), saveCookbookImport(owner.id, data)]);
    expect(results.map(({ replayed }) => replayed).sort()).toEqual([false, true]);
    expect(await listRecipes(owner.id, home, undefined, book)).toHaveLength(2);
  });

  it("keeps households apart: no save into a foreign household, no replay of a foreign key", async () => {
    const book = `Książka obca ${randomUUID().slice(0, 8)}`;
    await expect(saveCookbookImport(stranger.id, input(home, book, ["Obcy przepis"]))).rejects.toBeInstanceOf(KitchenAccessError);
    expect(await listRecipes(owner.id, home, undefined, book)).toEqual([]);

    // The stranger's own import: its key cannot be replayed into another household, and its row stays hidden.
    const foreign = input(otherHome, book, ["Przepis sąsiada"]);
    await saveCookbookImport(stranger.id, foreign);
    await expect(saveCookbookImport(owner.id, { ...input(home, book, ["Podróbka"]), requestKey: foreign.requestKey }))
      .rejects.toBeInstanceOf(KitchenAccessError);
    expect(await listRecipes(owner.id, home, undefined, book)).toEqual([]);
    const hidden = await asApp(owner.id, "select request_key from public.cookbook_imports where request_key = $1", [foreign.requestKey]);
    expect(hidden.rows).toEqual([]);
    const visible = await asApp(stranger.id, "select source_book, recipe_count from public.cookbook_imports where request_key = $1", [foreign.requestKey]);
    expect(visible.rows).toEqual([{ source_book: book, recipe_count: 1 }]);
  });

  it("lets nobody write an import row for another person or household directly", async () => {
    await expect(asApp(owner.id, "insert into public.cookbook_imports (request_key, household_id, created_by_user_id, source_book, recipe_count) values ($1, $2, $3, 'X', 1)",
      [randomUUID(), home, member.id])).rejects.toThrow(/row-level security/);
    await expect(asApp(owner.id, "insert into public.cookbook_imports (request_key, household_id, created_by_user_id, source_book, recipe_count) values ($1, $2, $3, 'X', 1)",
      [randomUUID(), otherHome, owner.id])).rejects.toThrow(/row-level security/);
    await expect(asApp(owner.id, "update public.cookbook_imports set recipe_count = 5", [])).rejects.toThrow(/permission denied/);
    await expect(asApp(owner.id, "delete from public.cookbook_imports", [])).rejects.toThrow(/permission denied/);
  });
});
