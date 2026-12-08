import { and, asc, eq, exists, getTableColumns, or, sql } from "drizzle-orm";
import type { AppTransaction } from "../../db/database";
import { recipeIngredients, recipes } from "../../db/kitchen-schema";
import { asKitchenUser, KitchenAccessError, requireKitchenMembership } from "./access";
import { recipeInputSchema, type RecipeInput } from "./validation";

export { KitchenAccessError } from "./access";

function recipeValues(input: RecipeInput) {
  const { ingredients, prepMinutes, sourceUrl, ...details } = recipeInputSchema.parse(input);
  return { ingredients, details: { ...details, prepMinutes: prepMinutes ?? null, sourceUrl: sourceUrl ?? null } };
}

type IngredientInsert = ReturnType<typeof recipeValues>["ingredients"][number] & { shoppingName?: string | null };

async function insertIngredients(tx: AppTransaction, recipeId: string, ingredients: IngredientInsert[]) {
  if (ingredients.length === 0) return;
  await tx.insert(recipeIngredients).values(ingredients.map((ingredient, position) => ({ ...ingredient, recipeId, position })));
}

/** Search without case or Polish diacritics, treating SQL wildcard characters as literal input. */
export function listRecipes(userId: string, householdId: string, search?: string) {
  return asKitchenUser(userId, async (tx) => {
    await requireKitchenMembership(tx, householdId);
    const term = search?.trim();
    const pattern = `%${term?.replace(/[\\%_]/g, "\\$&") ?? ""}%`;
    const fold = (value: string | typeof recipes.title | typeof recipeIngredients.name) =>
      sql`translate(lower(${value}), 'ąćęłńóśźż', 'acelnoszz')`;
    const ingredientMatch = tx.select({ id: recipeIngredients.id }).from(recipeIngredients).where(and(
      eq(recipeIngredients.recipeId, recipes.id),
      sql`${fold(recipeIngredients.name)} LIKE ${fold(pattern)}`,
    ));
    return tx.select({
      ...getTableColumns(recipes),
      ingredientCount: tx.$count(recipeIngredients, eq(recipeIngredients.recipeId, recipes.id)).as("ingredientCount"),
    }).from(recipes).where(and(
      eq(recipes.householdId, householdId),
      term ? or(sql`${fold(recipes.title)} LIKE ${fold(pattern)}`, exists(ingredientMatch)) : undefined,
    )).orderBy(asc(recipes.title), asc(recipes.id));
  });
}

export function getRecipe(userId: string, recipeId: string) {
  return asKitchenUser(userId, async (tx) => {
    const rows = await tx.select({ recipe: recipes, ingredient: recipeIngredients }).from(recipes)
      .leftJoin(recipeIngredients, eq(recipeIngredients.recipeId, recipes.id))
      .where(eq(recipes.id, recipeId))
      .orderBy(asc(recipeIngredients.position));
    const first = rows[0];
    if (!first) throw new KitchenAccessError();
    return { ...first.recipe, ingredients: rows.flatMap(({ ingredient }) => ingredient ? [ingredient] : []) };
  });
}

export async function createRecipeInTx(tx: AppTransaction, userId: string, householdId: string, input: RecipeInput): Promise<string> {
  const { details, ingredients } = recipeValues(input);
  const [recipe] = await tx.insert(recipes).values({ ...details, householdId, createdByUserId: userId })
    .returning({ id: recipes.id });
  await insertIngredients(tx, recipe.id, ingredients);
  return recipe.id;
}

export function createRecipe(userId: string, householdId: string, input: RecipeInput): Promise<string> {
  return asKitchenUser(userId, async (tx) => {
    await requireKitchenMembership(tx, householdId);
    return createRecipeInTx(tx, userId, householdId, input);
  });
}

export function updateRecipe(userId: string, recipeId: string, input: RecipeInput): Promise<void> {
  return asKitchenUser(userId, async (tx) => {
    const { details, ingredients } = recipeValues(input);
    const [updated] = await tx.update(recipes).set({ ...details, updatedAt: sql`now()` })
      .where(eq(recipes.id, recipeId)).returning({ id: recipes.id });
    if (!updated) throw new KitchenAccessError();

    // Keep aliases by exact name, using occurrence order only to distinguish duplicate names.
    const previous = await tx.select({ name: recipeIngredients.name, shoppingName: recipeIngredients.shoppingName })
      .from(recipeIngredients).where(eq(recipeIngredients.recipeId, recipeId))
      .orderBy(asc(recipeIngredients.position)).for("update");
    const shoppingNames = new Map<string, (string | null)[]>();
    for (const { name, shoppingName } of previous) {
      const key = name.trim();
      const aliases = shoppingNames.get(key);
      if (aliases) aliases.push(shoppingName);
      else shoppingNames.set(key, [shoppingName]);
    }

    await tx.delete(recipeIngredients).where(eq(recipeIngredients.recipeId, recipeId));
    await insertIngredients(tx, recipeId, ingredients.map((ingredient) => ({
      ...ingredient,
      shoppingName: shoppingNames.get(ingredient.name)?.shift() ?? null,
    })));
  });
}

export function deleteRecipe(userId: string, recipeId: string): Promise<void> {
  return asKitchenUser(userId, async (tx) => {
    const [deleted] = await tx.delete(recipes).where(eq(recipes.id, recipeId)).returning({ id: recipes.id });
    if (!deleted) throw new KitchenAccessError();
  });
}

export type RecipeRow = Awaited<ReturnType<typeof listRecipes>>[number];
export type RecipeDetail = Awaited<ReturnType<typeof getRecipe>>;
