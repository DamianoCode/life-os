import { randomUUID } from "node:crypto";
import { and, asc, DrizzleQueryError, eq, exists, getTableColumns, isNotNull, or, sql } from "drizzle-orm";
import { DatabaseError } from "pg";
import type { AppTransaction } from "../../db/database";
import { recipeIngredients, recipePhotos, recipes } from "../../db/kitchen-schema";
import { asKitchenUser, KitchenAccessError, requireKitchenMembership } from "./access";
import { recipeUrlKey } from "./link/url-key";
import { itemNameKey } from "./merge";
import type { PhotoChange } from "./photo/form";
import { changePhotoInTx, readPhotoIds } from "./photo/service";
import { recipeInputSchema, type RecipeInput } from "./validation";

export { KitchenAccessError } from "./access";

function recipeValues(input: RecipeInput) {
  const { ingredients, prepMinutes, sourceUrl, sourceBook, sourcePage, sourcePageInFile, ...details } = recipeInputSchema.parse(input);
  return {
    ingredients,
    sourcePageInFile: sourcePage == null ? false : sourcePageInFile,
    details: { ...details, prepMinutes: prepMinutes ?? null, sourceUrl: sourceUrl ?? null, sourceBook: sourceBook ?? null, sourcePage: sourcePage ?? null },
  };
}

type IngredientInsert = ReturnType<typeof recipeValues>["ingredients"][number] & { shoppingName?: string | null };

async function insertIngredients(tx: AppTransaction, recipeId: string, ingredients: IngredientInsert[]) {
  if (ingredients.length === 0) return;
  await tx.insert(recipeIngredients).values(ingredients.map((ingredient, position) => ({ ...ingredient, recipeId, position })));
}

/**
 * Search without case or Polish diacritics, treating SQL wildcard characters as literal input.
 * `book` keeps only the recipes of that cookbook (`source_book`, exact title).
 */
export function listRecipes(userId: string, householdId: string, search?: string, book?: string) {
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
    const photoIds = await readPhotoIds(tx, householdId);
    const rows = await tx.select({
      ...getTableColumns(recipes),
      ingredientCount: tx.$count(recipeIngredients, eq(recipeIngredients.recipeId, recipes.id)).as("ingredientCount"),
    }).from(recipes).where(and(
      eq(recipes.householdId, householdId),
      book ? eq(recipes.sourceBook, book) : undefined,
      term ? or(sql`${fold(recipes.title)} LIKE ${fold(pattern)}`, exists(ingredientMatch)) : undefined,
    )).orderBy(asc(recipes.title), asc(recipes.id));
    return rows.map((recipe) => ({ ...recipe, photoId: photoIds.get(recipe.id) ?? null }));
  });
}

/**
 * Every recipe of the household with its ingredients (for matching against the pantry).
 * Alphabetical by title; ingredients in recipe order.
 */
export function listRecipesWithIngredients(userId: string, householdId: string) {
  return asKitchenUser(userId, async (tx) => {
    await requireKitchenMembership(tx, householdId);
    const photoIds = await readPhotoIds(tx, householdId);
    const rows = await tx.select({
      id: recipes.id, title: recipes.title, servings: recipes.servings, prepMinutes: recipes.prepMinutes, ingredient: recipeIngredients,
    }).from(recipes)
      .leftJoin(recipeIngredients, eq(recipeIngredients.recipeId, recipes.id))
      .where(eq(recipes.householdId, householdId))
      .orderBy(asc(recipes.title), asc(recipes.id), asc(recipeIngredients.position));
    const byId = new Map<string, { id: string; title: string; servings: number; prepMinutes: number | null; photoId: string | null; ingredients: RecipeIngredientRow[] }>();
    for (const { ingredient, ...recipe } of rows) {
      const entry = byId.get(recipe.id) ?? { ...recipe, photoId: photoIds.get(recipe.id) ?? null, ingredients: [] };
      byId.set(recipe.id, entry);
      if (ingredient) entry.ingredients.push(ingredient);
    }
    return [...byId.values()];
  });
}

type RecipeIngredientRow = typeof recipeIngredients.$inferSelect;

/** How imports compare recipe titles: case, spaces and Polish diacritics do not matter. */
export const recipeTitleKey = itemNameKey;

export type RecipeTitleMatch = { recipeId: string; title: string; servings: number };

/**
 * The household's recipes whose title has one of `keys` (`recipeTitleKey`), the oldest one per key.
 * Used by the meal plan import and the cookbook import. `lock` keeps the rows through a bulk insert.
 */
export async function findRecipesByTitleKey(
  tx: AppTransaction, householdId: string, keys: ReadonlySet<string>, { lock = false } = {},
): Promise<Map<string, RecipeTitleMatch>> {
  const matches = new Map<string, RecipeTitleMatch>();
  if (keys.size === 0) return matches;
  const query = tx.select({ recipeId: recipes.id, title: recipes.title, servings: recipes.servings })
    .from(recipes).where(eq(recipes.householdId, householdId)).orderBy(asc(recipes.createdAt), asc(recipes.id));
  const rows = await (lock ? query.for("key share") : query);
  for (const recipe of rows) {
    const key = recipeTitleKey(recipe.title);
    if (keys.has(key) && !matches.has(key)) matches.set(key, recipe);
  }
  return matches;
}

/** `findRecipesByTitleKey` for a signed-in member, read only. Throws `KitchenAccessError` without membership. */
export function matchRecipeTitles(userId: string, householdId: string, titles: readonly string[]) {
  return asKitchenUser(userId, async (tx) => {
    await requireKitchenMembership(tx, householdId);
    return findRecipesByTitleKey(tx, householdId, new Set(titles.map(recipeTitleKey)));
  });
}

export type RecipeLinkMatches = { byUrl?: { id: string; title: string }; byTitle?: { id: string; title: string } };

/**
 * Recipes of the household a link may repeat ("Przepis z linku"): the oldest one whose source has one
 * of `urlKeys` (`recipeUrlKey`), and the oldest one with the same title. Hints, not a refusal.
 * Throws `KitchenAccessError` without membership.
 */
export function findRecipeLinkMatches(userId: string, householdId: string, { urlKeys, title }: { urlKeys: ReadonlySet<string>; title: string }) {
  return asKitchenUser(userId, async (tx): Promise<RecipeLinkMatches> => {
    await requireKitchenMembership(tx, householdId);
    const sources = await tx.select({ id: recipes.id, title: recipes.title, sourceUrl: recipes.sourceUrl }).from(recipes)
      .where(and(eq(recipes.householdId, householdId), isNotNull(recipes.sourceUrl)))
      .orderBy(asc(recipes.createdAt), asc(recipes.id));
    const byUrl = sources.find(({ sourceUrl }) => urlKeys.has(recipeUrlKey(sourceUrl ?? "") ?? ""));
    const key = recipeTitleKey(title);
    const byTitle = key ? (await findRecipesByTitleKey(tx, householdId, new Set([key]))).get(key) : undefined;
    return {
      ...(byUrl ? { byUrl: { id: byUrl.id, title: byUrl.title } } : {}),
      ...(byTitle ? { byTitle: { id: byTitle.recipeId, title: byTitle.title } } : {}),
    };
  });
}

export function getRecipe(userId: string, recipeId: string) {
  return asKitchenUser(userId, async (tx) => {
    const rows = await tx.select({
      recipe: recipes, ingredient: recipeIngredients, photo: { id: recipePhotos.id, width: recipePhotos.width, height: recipePhotos.height },
    }).from(recipes)
      .leftJoin(recipePhotos, eq(recipePhotos.recipeId, recipes.id))
      .leftJoin(recipeIngredients, eq(recipeIngredients.recipeId, recipes.id))
      .where(eq(recipes.id, recipeId))
      .orderBy(asc(recipeIngredients.position));
    const first = rows[0];
    if (!first) throw new KitchenAccessError();
    return { ...first.recipe, photo: first.photo, ingredients: rows.flatMap(({ ingredient }) => ingredient ? [ingredient] : []) };
  });
}

export async function createRecipeInTx(tx: AppTransaction, userId: string, householdId: string, input: RecipeInput, newId?: string): Promise<string> {
  const [id] = await createRecipesInTx(tx, userId, householdId, [input], newId ? [newId] : undefined);
  return id;
}

/** Rows per multi-row INSERT: well under Postgres's 65 535 parameters (recipes have 12 columns, ingredients 9). */
const insertBatch = 1_000;

/**
 * Several recipes in two multi-row INSERTs (more only past `insertBatch` rows), not two per recipe. Ids are
 * made here, so ingredients need no `RETURNING` order. Every input is checked by `recipeInputSchema`
 * before anything is written.
 */
export async function createRecipesInTx(tx: AppTransaction, userId: string, householdId: string, inputs: readonly RecipeInput[], ids?: readonly string[]): Promise<string[]> {
  const rows = inputs.map((input, index) => ({ id: ids?.[index] ?? randomUUID(), ...recipeValues(input) }));
  const recipeRows = rows.map(({ id, details, sourcePageInFile }) => ({
    ...details, id, sourcePageInFile: sourcePageInFile ?? false, householdId, createdByUserId: userId,
  }));
  const ingredientRows = rows.flatMap(({ id, ingredients }) => ingredients.map((ingredient, position) => ({ ...ingredient, recipeId: id, position })));
  for (let start = 0; start < recipeRows.length; start += insertBatch) await tx.insert(recipes).values(recipeRows.slice(start, start + insertBatch));
  for (let start = 0; start < ingredientRows.length; start += insertBatch) {
    await tx.insert(recipeIngredients).values(ingredientRows.slice(start, start + insertBatch));
  }
  return rows.map(({ id }) => id);
}

const keepPhoto: PhotoChange = { kind: "keep" };

export function createRecipe(userId: string, householdId: string, input: RecipeInput, photo = keepPhoto, newId?: string): Promise<string> {
  return asKitchenUser(userId, async (tx) => {
    await requireKitchenMembership(tx, householdId);
    const id = await createRecipeInTx(tx, userId, householdId, input, newId);
    await changePhotoInTx(tx, { id, householdId }, photo);
    return id;
  });
}

/**
 * `createRecipe` under an id chosen by the form, so the same form sent twice makes one recipe, also at the same moment.
 * `before`: this person has already saved it in this household; nothing is written, not even what was corrected since.
 * `taken`: the id is of some other recipe, which the caller must not say anything about.
 */
export async function createRecipeOnce(
  userId: string, householdId: string, newId: string, input: RecipeInput, photo: PhotoChange,
): Promise<"saved" | "before" | "taken"> {
  try {
    await createRecipe(userId, householdId, input, photo, newId);
    return "saved";
  } catch (error) {
    const cause = error instanceof DrizzleQueryError ? error.cause : error;
    if (!(cause instanceof DatabaseError && cause.constraint === "recipes_pkey")) throw error;
  }
  const mine = await asKitchenUser(userId, (tx) => tx.$count(recipes, and(
    eq(recipes.id, newId), eq(recipes.householdId, householdId), eq(recipes.createdByUserId, userId),
  )));
  return mine > 0 ? "before" : "taken";
}

export function updateRecipe(userId: string, recipeId: string, input: RecipeInput, photo = keepPhoto): Promise<void> {
  return asKitchenUser(userId, async (tx) => {
    const { details, ingredients, sourcePageInFile } = recipeValues(input);
    // Without the flag (the editor), "s. N pliku" stays only while the page is the same.
    const inFile = sourcePageInFile ?? sql`(${recipes.sourcePageInFile} AND ${recipes.sourcePage} IS NOT DISTINCT FROM ${details.sourcePage})`;
    const [updated] = await tx.update(recipes).set({ ...details, sourcePageInFile: details.sourcePage === null ? false : inFile, updatedAt: sql`now()` })
      .where(eq(recipes.id, recipeId)).returning({ id: recipes.id, householdId: recipes.householdId });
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
    await changePhotoInTx(tx, updated, photo);
  });
}

export function deleteRecipe(userId: string, recipeId: string): Promise<void> {
  return asKitchenUser(userId, async (tx) => {
    const [deleted] = await tx.delete(recipes).where(eq(recipes.id, recipeId)).returning({ id: recipes.id });
    if (!deleted) throw new KitchenAccessError();
  });
}

export type RecipeRow = Awaited<ReturnType<typeof listRecipes>>[number];
export type RecipeWithIngredients = Awaited<ReturnType<typeof listRecipesWithIngredients>>[number];
export type RecipeDetail =Awaited<ReturnType<typeof getRecipe>>;
