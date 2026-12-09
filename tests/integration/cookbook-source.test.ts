import "dotenv/config";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appPool } from "../../src/db/database";
import { auth, authDb } from "../../src/lib/auth";
import { KitchenAccessError } from "../../src/modules/kitchen/access";
import { mergeCookbookRecipes } from "../../src/modules/kitchen/cookbook/dedupe";
import { cookbookRecipeInput, normalizeCookbookFragment } from "../../src/modules/kitchen/cookbook/normalize";
import { createRecipe, deleteRecipe, getRecipe, matchRecipeTitles, updateRecipe } from "../../src/modules/kitchen/recipes";
import type { RecipeInput } from "../../src/modules/kitchen/validation";

async function account(name: string) {
  const email = `${randomUUID()}@example.test`;
  const result = await auth.api.signUpEmail({ body: { name, email, password: randomUUID() }, returnHeaders: true });
  const cookie = result.headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ");
  return { id: result.response.user.id, headers: new Headers({ cookie }) };
}

async function household(owner: Awaited<ReturnType<typeof account>>) {
  const result = await auth.api.createOrganization({ headers: owner.headers, body: { name: "Kuchnia książkowa", slug: randomUUID() } });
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

const base: RecipeInput = { title: "Zupa z rzepy próbnej", servings: 4, instructions: "Gotuj.", ingredients: [{ name: "masła", quantity: 100, unit: "g" }] };

describe("recipe cookbook source (Książka, s. N)", () => {
  let owner: Awaited<ReturnType<typeof account>>;
  let stranger: Awaited<ReturnType<typeof account>>;
  let home: string;
  let otherHome: string;

  beforeAll(async () => {
    [owner, stranger] = await Promise.all([account("Ula testowa"), account("Obcy testowy")]);
    [home, otherHome] = await Promise.all([household(owner), household(stranger)]);
  }, 20_000);

  afterAll(async () => {
    await Promise.all([appPool.end(), authDb.$client.end()]);
  });

  it("saves, edits and clears the book and page as the app's role", async () => {
    const id = await createRecipe(owner.id, home, { ...base, sourceBook: "  Kuchnia próbna ", sourcePage: 42 });
    await expect(getRecipe(owner.id, id)).resolves.toMatchObject({ sourceBook: "Kuchnia próbna", sourcePage: 42, sourceUrl: null });
    // Column grant: the editor's update goes through for the new columns.
    await updateRecipe(owner.id, id, { ...base, sourceBook: "Kuchnia próbna, wyd. 2", sourcePage: 43 });
    await expect(getRecipe(owner.id, id)).resolves.toMatchObject({ sourceBook: "Kuchnia próbna, wyd. 2", sourcePage: 43 });
    await updateRecipe(owner.id, id, { ...base, sourceBook: " ", sourcePage: null });
    await expect(getRecipe(owner.id, id)).resolves.toMatchObject({ sourceBook: null, sourcePage: null });
    await deleteRecipe(owner.id, id);
  });

  it("keeps the new columns inside the household (RLS on the same rows)", async () => {
    const id = await createRecipe(owner.id, home, { ...base, sourceBook: "Kuchnia próbna", sourcePage: 7 });
    try {
      await expect(asApp(stranger.id, "select source_book, source_page from recipes where id = $1", [id])).resolves.toMatchObject({ rowCount: 0 });
      await expect(asApp(stranger.id, "update recipes set source_book = 'cudza', source_page = 1 where id = $1", [id]))
        .resolves.toMatchObject({ rowCount: 0 });
      await expect(asApp(owner.id, "update recipes set source_book = 'moja', source_page = 2 where id = $1 returning source_book", [id]))
        .resolves.toMatchObject({ rowCount: 1, rows: [{ source_book: "moja" }] });
      await expect(updateRecipe(stranger.id, id, { ...base, sourceBook: "cudza" })).rejects.toBeInstanceOf(KitchenAccessError);
      await expect(getRecipe(owner.id, id)).resolves.toMatchObject({ sourceBook: "Kuchnia próbna", sourcePage: 7 });
      await expect(createRecipe(stranger.id, home, { ...base, sourceBook: "cudza" })).rejects.toBeInstanceOf(KitchenAccessError);
    } finally {
      await deleteRecipe(owner.id, id);
    }
  });

  it.each([
    ["source_book = ' padded '", "recipe_source_book"],
    ["source_book = ''", "recipe_source_book"],
    [`source_book = '${"k".repeat(201)}'`, "recipe_source_book"],
    ["source_page = 0", "recipe_source_page_range"],
    ["source_page = 10001", "recipe_source_page_range"],
  ])("the database refuses %s", async (assignment, constraint) => {
    const id = await createRecipe(owner.id, home, base);
    try {
      await expect(asApp(owner.id, `update recipes set ${assignment} where id = $1`, [id])).rejects.toMatchObject({ constraint });
    } finally {
      await deleteRecipe(owner.id, id);
    }
  });

  it("saves whatever the import's preview accepts, worst case included", async () => {
    const hostile = {
      recipes: [
        {
          title: `${"Zupa\u0000 🍲 ".repeat(30)}`, page: 3, servings: 900, prepMinutes: -5,
          ingredients: Array.from({ length: 80 }, (_, index) => ({
            line: `${index % 2 ? "0,0001" : "99999999"} kg ${"m".repeat(150)}\uD800 (${"u".repeat(250)})`,
            baseName: `${"b".repeat(130)}\uDC00`,
          })),
          steps: ["\u0000krok ".repeat(5000)],
          continuesAfterText: true,
        },
        { title: "Placki\u0007 testowe", page: 999, servings: null, prepMinutes: 1440, ingredients: [{ line: "½ 🍲 cukru", baseName: "🍲" }], steps: [], continuesAfterText: false },
      ],
    };
    const { recipes } = normalizeCookbookFragment(hostile, [3, 4]);
    expect(recipes).toHaveLength(2);
    for (const recipe of mergeCookbookRecipes([], recipes)) {
      const id = await createRecipe(owner.id, home, cookbookRecipeInput(recipe, { book: "k".repeat(200), page: recipe.page }));
      const saved = await getRecipe(owner.id, id);
      expect(saved).toMatchObject({ title: recipe.title, sourceBook: "k".repeat(200), sourcePage: recipe.page });
      expect(saved.ingredients.map(({ name, shoppingName }) => [name, shoppingName]))
        .toEqual(recipe.ingredients.map(({ name, shoppingName }) => [name, shoppingName]));
      await deleteRecipe(owner.id, id);
    }
  });

  it("finds the household's recipes by title like the meal plan import, never another household's", async () => {
    const mine = await createRecipe(owner.id, home, { ...base, title: "Żurek Babci" });
    const foreign = await createRecipe(stranger.id, otherHome, { ...base, title: "Placki testowe" });
    try {
      const matches = await matchRecipeTitles(owner.id, home, ["zurek  babci", "Placki testowe", "Nowa zupa"]);
      expect([...matches.entries()]).toEqual([["zurek babci", { recipeId: mine, title: "Żurek Babci", servings: 4 }]]);
      await expect(matchRecipeTitles(stranger.id, home, ["Żurek Babci"])).rejects.toBeInstanceOf(KitchenAccessError);
    } finally {
      await Promise.all([deleteRecipe(owner.id, mine), deleteRecipe(stranger.id, foreign)]);
    }
  });
});
