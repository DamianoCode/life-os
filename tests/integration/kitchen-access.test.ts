import "dotenv/config";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appPool } from "../../src/db/database";
import { auth, authDb } from "../../src/lib/auth";
import { KitchenAccessError } from "../../src/modules/kitchen/access";
import { createRecipe, deleteRecipe, getRecipe, listRecipes, updateRecipe } from "../../src/modules/kitchen/recipes";
import {
  addShoppingItems, clearCheckedItems, deleteShoppingItem, listShoppingItems, setShoppingItemChecked, updateShoppingItem,
} from "../../src/modules/kitchen/shopping";
import type { RecipeInput } from "../../src/modules/kitchen/validation";

async function account(name: string) {
  const email = `${randomUUID()}@example.test`;
  const result = await auth.api.signUpEmail({ body: { name, email, password: randomUUID() }, returnHeaders: true });
  const cookie = result.headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ");
  return { email, id: result.response.user.id, headers: new Headers({ cookie }) };
}

async function household(owner: Awaited<ReturnType<typeof account>>) {
  const result = await auth.api.createOrganization({
    headers: owner.headers, body: { name: "Kuchnia testowa", slug: randomUUID() },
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
  title: "Żółta zupa",
  servings: 4,
  prepMinutes: 45,
  instructions: "Zagotuj wodę.",
  sourceUrl: "https://example.test/przepisy/zupa",
  ingredients: [
    { name: "Śmietanka", quantity: 0.125, unit: "l", note: "do zabielenia" },
    { name: "Sól", quantity: null, unit: null, usuallyAtHome: true },
  ],
};

describe("household kitchen access and shopping list", () => {
  let owner: Awaited<ReturnType<typeof account>>;
  let member: Awaited<ReturnType<typeof account>>;
  let stranger: Awaited<ReturnType<typeof account>>;
  let home: string;
  let otherHome: string;
  let privateRecipeId: string;
  let privateItemId: string;

  beforeAll(async () => {
    [owner, member, stranger] = await Promise.all([account("Iga testowa"), account("Olek testowy"), account("Gość testowy")]);
    [home, otherHome] = await Promise.all([household(owner), household(stranger)]);
    await auth.api.addMember({ body: { organizationId: home, userId: member.id, role: "member" } });
    privateRecipeId = await createRecipe(owner.id, home, {
      ...soup, title: "Domowe placki", ingredients: [{ name: "Ziemniaki", quantity: 0.5, unit: "kg" }],
    });
    await addShoppingItems(owner.id, home, [{ name: "Ziemniaki", quantity: 0.5, unit: "kg" }], privateRecipeId);
    [ { id: privateItemId } ] = await listShoppingItems(owner.id, home);
  }, 20_000);

  afterAll(async () => {
    await Promise.all([appPool.end(), authDb.$client.end()]);
  });

  it("lets a member create, find, edit and delete recipes and replaces ingredients in order", async () => {
    const id = await createRecipe(member.id, home, soup);
    const recipe = await getRecipe(owner.id, id);
    expect(recipe).toMatchObject({ title: "Żółta zupa", servings: 4, createdByUserId: member.id });
    expect(recipe.ingredients).toMatchObject([
      { position: 0, name: "Śmietanka", quantity: 0.125, unit: "l", note: "do zabielenia", usuallyAtHome: false },
      { position: 1, name: "Sól", quantity: null, unit: null, usuallyAtHome: true },
    ]);
    await expect(listRecipes(owner.id, home, "ZOLTA")).resolves.toMatchObject([{ id, ingredientCount: 2, prepMinutes: 45 }]);
    await expect(listRecipes(member.id, home, "smietanka")).resolves.toMatchObject([{ id, ingredientCount: 2 }]);
    await expect(listRecipes(member.id, home, "%")).resolves.toEqual([]);

    await updateRecipe(owner.id, id, {
      title: "Zupa po zmianie", servings: 2, instructions: "", ingredients: [
        { name: "Cebula", quantity: 3, unit: null },
        { name: "Pieprz", quantity: 1, unit: "szczypta", usuallyAtHome: true },
      ],
    });
    await expect(getRecipe(member.id, id)).resolves.toMatchObject({
      title: "Zupa po zmianie", servings: 2, prepMinutes: null, sourceUrl: null,
      ingredients: [{ position: 0, name: "Cebula", unit: null }, { position: 1, name: "Pieprz", usuallyAtHome: true }],
    });
    await expect(listRecipes(owner.id, home, "smietanka")).resolves.toEqual([]);
    await updateRecipe(owner.id, id, { title: "Zupa po zmianie", servings: 2, instructions: "", ingredients: [] });
    await expect(listRecipes(member.id, home, "po zmianie")).resolves.toMatchObject([{ id, ingredientCount: 0 }]);
    await deleteRecipe(member.id, id);
    await expect(getRecipe(owner.id, id)).rejects.toBeInstanceOf(KitchenAccessError);
  });

  it("deletes recipe ingredients and leaves the linked shopping row with a null recipe id", async () => {
    const id = await createRecipe(owner.id, home, soup);
    await addShoppingItems(member.id, home, [{ name: "Śmietanka", quantity: 0.125, unit: "l" }], id);
    const item = (await listShoppingItems(owner.id, home)).find(({ name }) => name === "Śmietanka")!;
    expect(item.recipeId).toBe(id);
    await expect(queryAsUser(member.id, "select id from recipe_ingredients where recipe_id = $1", [id]))
      .resolves.toMatchObject({ rowCount: 2 });
    await deleteRecipe(member.id, id);
    await expect(queryAsUser(owner.id, "select id from recipe_ingredients where recipe_id = $1", [id]))
      .resolves.toMatchObject({ rows: [] });
    await expect(listShoppingItems(owner.id, home)).resolves.toContainEqual(expect.objectContaining({
      id: item.id, name: "Śmietanka", recipeId: null,
    }));
  });

  it("merges unchecked items, keeps checked rows separate, and clears only checked rows", async () => {
    await addShoppingItems(member.id, home, [{ name: "Cebula", quantity: 1, unit: "szt" }]);
    await addShoppingItems(owner.id, home, [{ name: "CEBULA", quantity: 2, unit: "szt" }]);
    const items = (await listShoppingItems(member.id, home)).filter(({ name }) => name === "Cebula");
    expect(items).toMatchObject([{ name: "Cebula", quantity: 3, unit: "szt", aisle: "warzywa-owoce", checked: false }]);
    const original = items[0];
    await setShoppingItemChecked(owner.id, original.id, true);
    await addShoppingItems(member.id, home, [{ name: "Cebula", quantity: 4, unit: "szt", aisle: "inne" }]);
    const afterCheck = (await listShoppingItems(owner.id, home)).filter(({ name }) => name === "Cebula");
    expect(afterCheck).toMatchObject([
      { quantity: 4, checked: false, aisle: "inne" },
      { id: original.id, quantity: 3, checked: true, checkedAt: expect.any(Date) },
    ]);

    const remaining = afterCheck[0];
    await updateShoppingItem(member.id, remaining.id, { name: "Cebula czerwona", quantity: 0.5, unit: "kg", aisle: "warzywa-owoce" });
    await setShoppingItemChecked(member.id, remaining.id, true);
    await setShoppingItemChecked(owner.id, remaining.id, false);
    await expect(clearCheckedItems(owner.id, home)).resolves.toBe(1);
    const final = await listShoppingItems(member.id, home);
    expect(final.some(({ id }) => id === original.id)).toBe(false);
    expect(final).toContainEqual(expect.objectContaining({
      id: remaining.id, name: "Cebula czerwona", quantity: 0.5, unit: "kg", checked: false, checkedAt: null,
    }));
    await deleteShoppingItem(owner.id, remaining.id);
    expect(await listShoppingItems(member.id, home)).not.toContainEqual(expect.objectContaining({ id: remaining.id }));
  });

  it("serializes concurrent adds to a household into one row with the summed quantity", async () => {
    await Promise.all([
      addShoppingItems(owner.id, home, [{ name: "Mąka orkiszowa", quantity: 0.1, unit: "kg" }]),
      addShoppingItems(member.id, home, [{ name: "maka orkiszowa", quantity: 0.2, unit: "kg" }]),
    ]);
    const items = (await listShoppingItems(owner.id, home)).filter(({ name }) => /orkiszowa$/.test(name));
    expect(items).toMatchObject([{ quantity: 0.3, unit: "kg", checked: false }]);
  });

  it("protects the recipe reference even for a member of both households", async () => {
    await auth.api.addMember({ body: { organizationId: otherHome, userId: owner.id, role: "member" } });
    await expect(addShoppingItems(owner.id, otherHome, [{ name: "Sól", quantity: null, unit: null }], privateRecipeId))
      .rejects.toBeInstanceOf(KitchenAccessError);
    await expect(queryAsUser(owner.id, `
      insert into shopping_list_items (household_id, name, added_by_user_id, recipe_id) values ($1, 'Sól', $2, $3)
    `, [otherHome, owner.id, privateRecipeId])).rejects.toMatchObject({ code: "42501" });
  });

  async function expectDenied(userId: string) {
    const item = { name: "Sól", quantity: null, unit: null, aisle: "inne" } as const;
    await expect(listRecipes(userId, home)).rejects.toBeInstanceOf(KitchenAccessError);
    await expect(getRecipe(userId, privateRecipeId)).rejects.toBeInstanceOf(KitchenAccessError);
    await expect(createRecipe(userId, home, soup)).rejects.toBeInstanceOf(KitchenAccessError);
    await expect(updateRecipe(userId, privateRecipeId, soup)).rejects.toBeInstanceOf(KitchenAccessError);
    await expect(deleteRecipe(userId, privateRecipeId)).rejects.toBeInstanceOf(KitchenAccessError);
    await expect(listShoppingItems(userId, home)).rejects.toBeInstanceOf(KitchenAccessError);
    await expect(addShoppingItems(userId, home, [item])).rejects.toBeInstanceOf(KitchenAccessError);
    await expect(setShoppingItemChecked(userId, privateItemId, true)).rejects.toBeInstanceOf(KitchenAccessError);
    await expect(updateShoppingItem(userId, privateItemId, item)).rejects.toBeInstanceOf(KitchenAccessError);
    await expect(deleteShoppingItem(userId, privateItemId)).rejects.toBeInstanceOf(KitchenAccessError);
    await expect(clearCheckedItems(userId, home)).rejects.toBeInstanceOf(KitchenAccessError);

    for (const [table, column, value] of [
      ["recipes", "id", privateRecipeId],
      ["recipe_ingredients", "recipe_id", privateRecipeId],
      ["shopping_list_items", "id", privateItemId],
    ]) {
      await expect(queryAsUser(userId, `select id from ${table} where ${column} = $1`, [value]))
        .resolves.toMatchObject({ rows: [] });
      await expect(queryAsUser(userId, `delete from ${table} where ${column} = $1`, [value]))
        .resolves.toMatchObject({ rowCount: 0 });
    }
    await expect(queryAsUser(userId, "update recipes set title = 'Zmiana' where id = $1", [privateRecipeId]))
      .resolves.toMatchObject({ rowCount: 0 });
    await expect(queryAsUser(userId, "update shopping_list_items set name = 'Zmiana' where id = $1", [privateItemId]))
      .resolves.toMatchObject({ rowCount: 0 });
    await expect(queryAsUser(userId, `
      insert into recipes (household_id, created_by_user_id, title, servings, instructions) values ($1, $2, 'Obcy przepis', 1, '')
    `, [home, userId])).rejects.toMatchObject({ code: "42501" });
    await expect(queryAsUser(userId, `
      insert into recipe_ingredients (recipe_id, position, name) values ($1, 99, 'Sól')
    `, [privateRecipeId])).rejects.toMatchObject({ code: "42501" });
    await expect(queryAsUser(userId, `
      insert into shopping_list_items (household_id, name, added_by_user_id) values ($1, 'Sól', $2)
    `, [home, userId])).rejects.toMatchObject({ code: "42501" });
  }

  it("denies a stranger even with the exact identifiers", async () => {
    await expectDenied(stranger.id);
  });

  it("denies a former member on the next request while their session is still valid", async () => {
    await auth.api.removeMember({ headers: owner.headers, body: { organizationId: home, memberIdOrEmail: member.email } });
    await expect(auth.api.getSession({ headers: member.headers })).resolves.toMatchObject({ user: { id: member.id } });
    await expectDenied(member.id);
    await expect(getRecipe(owner.id, privateRecipeId)).resolves.toMatchObject({ id: privateRecipeId });
  });
});
