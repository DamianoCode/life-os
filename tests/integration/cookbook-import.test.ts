import "dotenv/config";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appPool } from "../../src/db/database";
import { auth, authDb } from "../../src/lib/auth";
import { KitchenAccessError } from "../../src/modules/kitchen/access";
import { saveCookbookImport } from "../../src/modules/kitchen/cookbook/save";
import { parseCookbookSave, type CookbookSaveInput } from "../../src/modules/kitchen/cookbook/save-input";
import { createRecipe, createRecipesInTx, getRecipe, listRecipes, updateRecipe } from "../../src/modules/kitchen/recipes";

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

// Made-up recipes only. Every test has its own tag in the titles: titles the household has count as duplicates.
const recipe = (title: string, page: number, inFile = false) => ({
  title, servings: 4, prepMinutes: 30, instructions: "Wymieszaj.\nUpiecz.", sourcePage: page, sourcePageInFile: inFile,
  ingredients: [
    { name: "masła", quantity: 100, unit: "g" as const, note: null, shoppingName: "masło" },
    { name: "ząbki czosnku", quantity: 2, unit: null, note: null, shoppingName: null },
  ],
});

function input(householdId: string, book: string, titles: string[], { requestKey = randomUUID() as string, allowDuplicates = [] as string[], inFile = false } = {}): CookbookSaveInput {
  const parsed = parseCookbookSave({ householdId, requestKey, book, recipes: titles.map((title, index) => recipe(title, index + 3, inFile)), allowDuplicates });
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.input;
}

const tag = () => randomUUID().slice(0, 8);
const saved = (created: number, book: string, replayed = false) => ({ kind: "saved", replayed, created, book });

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

  it("saves every chosen recipe with the book, the page (also a page of the file) and the shopping names", async () => {
    const t = tag();
    const book = `Kuchnia próbna ${t}`;
    const result = await saveCookbookImport(owner.id, input(home, book, [`Zupa z rzepy ${t}`, `Placki ${t}`], { inFile: true }));
    expect(result).toEqual(saved(2, book));
    const list = await listRecipes(owner.id, home, undefined, book);
    expect(list.map(({ title, sourceBook, sourcePage, sourcePageInFile, ingredientCount }) => [title, sourceBook, sourcePage, sourcePageInFile, ingredientCount])).toEqual([
      [`Placki ${t}`, book, 4, true, 2],
      [`Zupa z rzepy ${t}`, book, 3, true, 2],
    ]);
    const detail = await getRecipe(member.id, list[1].id);
    expect(detail.ingredients.map(({ name, shoppingName, usuallyAtHome, position }) => [name, shoppingName, usuallyAtHome, position])).toEqual([
      ["masła", "masło", false, 0],
      ["ząbki czosnku", null, false, 1],
    ]);
  });

  it("keeps \"s. N pliku\" through an edit that keeps the page, and drops it when the page changes", async () => {
    const t = tag();
    await saveCookbookImport(owner.id, input(home, `Książka pliku ${t}`, [`Edytowany ${t}`], { inFile: true }));
    const [row] = await listRecipes(owner.id, home, undefined, `Książka pliku ${t}`);
    const base = { title: `Edytowany ${t}`, servings: 4, instructions: "Inaczej.", sourceBook: `Książka pliku ${t}`, ingredients: [] };
    await updateRecipe(owner.id, row.id, { ...base, sourcePage: 3 });
    await expect(getRecipe(owner.id, row.id)).resolves.toMatchObject({ sourcePage: 3, sourcePageInFile: true });
    await updateRecipe(owner.id, row.id, { ...base, sourcePage: 4 });
    await expect(getRecipe(owner.id, row.id)).resolves.toMatchObject({ sourcePage: 4, sourcePageInFile: false });
    const manual = await createRecipe(owner.id, home, { ...base, title: `Ręczny ${t}`, sourcePage: 9 });
    await expect(getRecipe(owner.id, manual)).resolves.toMatchObject({ sourcePageInFile: false });
  });

  it("saves all or nothing: a failure after some recipes leaves no recipe and no used key", async () => {
    const t = tag();
    const book = `Książka niepełna ${t}`;
    const data = input(home, book, [`Pierwszy ${t}`, `Drugi ${t}`, `Trzeci ${t}`]);
    await expect(saveCookbookImport(owner.id, data, {
      insert: async (tx, userId, householdId, recipes) => {
        // Two recipes are in, then the database fails.
        await createRecipesInTx(tx, userId, householdId, recipes.slice(0, 2));
        throw new Error("awaria w połowie zapisu");
      },
    })).rejects.toThrow("awaria w połowie zapisu");
    expect(await listRecipes(owner.id, home, undefined, book)).toEqual([]);
    const { rows } = await asApp(owner.id, "select count(*)::int as count from public.cookbook_imports where request_key = $1", [data.requestKey]);
    expect(rows[0].count).toBe(0);

    // The same key works on the retry, because the failed save claimed nothing.
    await expect(saveCookbookImport(owner.id, data)).resolves.toEqual(saved(3, book));
    expect(await listRecipes(owner.id, home, undefined, book)).toHaveLength(3);
  });

  it("repeats a save with the same key and content as done, and refuses the key with other recipes", async () => {
    const t = tag();
    const book = `Książka powtórzona ${t}`;
    const data = input(home, book, [`Zupa powtórzona ${t}`]);
    await expect(saveCookbookImport(owner.id, data)).resolves.toEqual(saved(1, book));
    await expect(saveCookbookImport(member.id, data)).resolves.toEqual(saved(1, book, true));
    // A different choice under the same key (a retry after a lost answer with another selection): refused, nothing added.
    await expect(saveCookbookImport(owner.id, input(home, book, [`Zupa powtórzona ${t}`, `Inny ${t}`], { requestKey: data.requestKey })))
      .resolves.toEqual({ kind: "key_reused" });
    await expect(saveCookbookImport(owner.id, input(home, `${book} 2`, [`Zupa powtórzona ${t}`], { requestKey: data.requestKey })))
      .resolves.toEqual({ kind: "key_reused" });
    expect(await listRecipes(owner.id, home, undefined, book)).toHaveLength(1);
  });

  it("saves a double click once, even when both requests run at the same time", async () => {
    const t = tag();
    const book = `Książka dwuklik ${t}`;
    const data = input(home, book, [`Dwuklik ${t}`, `Drugi dwuklik ${t}`]);
    const results = await Promise.all([saveCookbookImport(owner.id, data), saveCookbookImport(owner.id, data)]);
    expect(results.map((result) => result.kind === "saved" && result.replayed).sort()).toEqual([false, true]);
    expect(await listRecipes(owner.id, home, undefined, book)).toHaveLength(2);
  });

  it("answers titles the household has now (edited title, another tab) with the list, unless chosen on purpose", async () => {
    const t = tag();
    await createRecipe(member.id, home, { title: `Bigos ${t}`, servings: 4, instructions: "", ingredients: [] });
    const book = `Książka konfliktów ${t}`;
    await expect(saveCookbookImport(owner.id, input(home, book, [`  BIGOS ${t} `, `Nowy ${t}`]))).resolves.toEqual({
      kind: "duplicates", duplicates: [{ title: `BIGOS ${t}`, existing: `Bigos ${t}` }],
    });
    expect(await listRecipes(owner.id, home, undefined, book)).toEqual([]);
    await expect(saveCookbookImport(owner.id, input(home, book, [`BIGOS ${t}`, `Nowy ${t}`], { allowDuplicates: [`bigos ${t}`] })))
      .resolves.toEqual(saved(2, book));

    // Two tabs saving the same new title at once: the household lock lets the second see the first.
    const twin = `Bliźniak ${t}`;
    const results = await Promise.all([
      saveCookbookImport(owner.id, input(home, `${book} A`, [twin])),
      saveCookbookImport(member.id, input(home, `${book} B`, [twin])),
    ]);
    expect(results.map(({ kind }) => kind).sort()).toEqual(["duplicates", "saved"]);
    expect((await listRecipes(owner.id, home, twin)).filter(({ title }) => title === twin)).toHaveLength(1);
  });

  it("saves hundreds of recipes in a few multi-row INSERTs", async () => {
    const t = tag();
    const book = `Książka duża ${t}`;
    const titles = Array.from({ length: 1_000 }, (_, index) => `Wsad ${index} ${t}`);
    const result = await saveCookbookImport(owner.id, input(home, book, titles));
    expect(result).toEqual(saved(1_000, book));
    const list = await listRecipes(owner.id, home, undefined, book);
    expect(list).toHaveLength(1_000);
    expect(list.every(({ ingredientCount }) => ingredientCount === 2)).toBe(true);
  }, 30_000);

  it("keeps households apart: no save into a foreign household, no replay of a foreign key", async () => {
    const t = tag();
    const book = `Książka obca ${t}`;
    await expect(saveCookbookImport(stranger.id, input(home, book, [`Obcy ${t}`]))).rejects.toBeInstanceOf(KitchenAccessError);
    expect(await listRecipes(owner.id, home, undefined, book)).toEqual([]);

    // The stranger's own import: its key cannot be replayed into another household, and its row stays hidden.
    const foreign = input(otherHome, book, [`Sąsiada ${t}`]);
    await saveCookbookImport(stranger.id, foreign);
    await expect(saveCookbookImport(owner.id, input(home, book, [`Sąsiada ${t}`], { requestKey: foreign.requestKey })))
      .rejects.toBeInstanceOf(KitchenAccessError);
    expect(await listRecipes(owner.id, home, undefined, book)).toEqual([]);
    const hidden = await asApp(owner.id, "select request_key from public.cookbook_imports where request_key = $1", [foreign.requestKey]);
    expect(hidden.rows).toEqual([]);
    const visible = await asApp(stranger.id, "select source_book, recipe_count from public.cookbook_imports where request_key = $1", [foreign.requestKey]);
    expect(visible.rows).toEqual([{ source_book: book, recipe_count: 1 }]);
  });

  it("lets nobody write an import row for another person or household directly", async () => {
    const insert = "insert into public.cookbook_imports (request_key, household_id, created_by_user_id, source_book, recipe_count, content_hash) values ($1, $2, $3, 'X', 1, repeat('a', 64))";
    await expect(asApp(owner.id, insert, [randomUUID(), home, member.id])).rejects.toThrow(/row-level security/);
    await expect(asApp(owner.id, insert, [randomUUID(), otherHome, owner.id])).rejects.toThrow(/row-level security/);
    await expect(asApp(owner.id, "update public.cookbook_imports set recipe_count = 5", [])).rejects.toThrow(/permission denied/);
    await expect(asApp(owner.id, "delete from public.cookbook_imports", [])).rejects.toThrow(/permission denied/);
  });
});
