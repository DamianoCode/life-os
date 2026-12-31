import { and, between, DrizzleQueryError, eq, gt, gte, inArray, isNotNull, isNull, lt, ne, sql, type SQL } from "drizzle-orm";
import { DatabaseError } from "pg";
import { z } from "zod";
import { cookedMeals } from "../../db/cooking-schema";
import { asUser, type AppTransaction } from "../../db/database";
import { recipeIngredients, recipePhotos, recipes } from "../../db/kitchen-schema";
import { mealPlanEntries as entries } from "../../db/meal-plan-schema";
import {
  addMealPlanEntrySchema, mealPlanEntryIdSchema, mealPlanEntryIdsSchema, mealPlanRangeSchema,
  mealPlanTitleSchema, moveMealPlanEntrySchema, updateMealPlanEntrySchema,
  type AddMealPlanEntryInput, type MoveMealPlanEntryInput, type UpdateMealPlanEntryInput,
} from "./validation";
import { mealSlots, type MealSlot } from "./vocabulary";

export class MealPlanAccessError extends Error {}

type Cell = { day: string; slot: MealSlot };
type WeekIngredient = Pick<typeof recipeIngredients.$inferSelect, "name" | "shoppingName" | "quantity" | "unit" | "usuallyAtHome">;

export type WeekEntryIngredients = {
  entryId: string;
  servings: number;
  recipeServings: number;
  addedToListAt: Date | null;
  /** Its ingredients are already gone from the pantry, so there is nothing to shop for. */
  cooked: boolean;
  ingredients: WeekIngredient[];
};

const slotOrder = sql`array_position(ARRAY[${sql.join(mealSlots.map((slot) => sql`${slot}`), sql`, `)}]::text[], ${entries.slot})`;
/** The dish's cooking that was not undone; at most one. */
export const entryCooking = and(eq(cookedMeals.householdId, entries.householdId), eq(cookedMeals.mealPlanEntryId, entries.id), isNull(cookedMeals.undoneAt));
const matchingRecipe = and(eq(recipes.id, entries.recipeId), eq(recipes.householdId, entries.householdId));

export function asMealPlanUser<T>(userId: string, operation: (tx: AppTransaction) => Promise<T>): Promise<T> {
  return asUser(userId, operation).catch((error: unknown) => {
    const cause = error instanceof DrizzleQueryError ? error.cause : error;
    if (cause instanceof DatabaseError && cause.code === "42501") throw new MealPlanAccessError();
    throw error;
  });
}

export async function requireMealPlanMembership(tx: AppTransaction, householdId: string) {
  const { rows } = await tx.execute<{ allowed: boolean }>(sql`
    select public.is_household_member(${householdId}) as allowed
  `);
  if (!rows[0]?.allowed) throw new MealPlanAccessError();
}

export async function lockMealPlan(tx: AppTransaction, householdId: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('meal-plan:' || ${householdId}, 0))`);
}

async function lockEntry(tx: AppTransaction, id: string) {
  // Use the first read only to discover the household. Another writer may move or delete the entry before the lock.
  const [visible] = await tx.select({ householdId: entries.householdId }).from(entries).where(eq(entries.id, id));
  if (!visible) throw new MealPlanAccessError();
  await lockMealPlan(tx, visible.householdId);
  await requireMealPlanMembership(tx, visible.householdId);
  const [entry] = await tx.select().from(entries).where(eq(entries.id, id)).for("update");
  if (!entry) throw new MealPlanAccessError();
  return entry;
}

function inCell(householdId: string, cell: Cell) {
  return and(eq(entries.householdId, householdId), eq(entries.day, cell.day), eq(entries.slot, cell.slot));
}

function shiftPositions(tx: AppTransaction, filter: SQL | undefined, delta: number) {
  return tx.update(entries).set({ position: sql`${entries.position} + ${delta}`, updatedAt: sql`now()` }).where(filter);
}

function inRange(householdId: string, from: string, to: string) {
  const range = mealPlanRangeSchema.parse({ from, to });
  return and(eq(entries.householdId, householdId), between(entries.day, range.from, range.to));
}

export function listMealPlan(userId: string, householdId: string, from: string, to: string) {
  return asMealPlanUser(userId, async (tx) => {
    await requireMealPlanMembership(tx, householdId);
    return tx.select({
      id: entries.id,
      day: entries.day,
      slot: entries.slot,
      position: entries.position,
      recipeId: entries.recipeId,
      title: entries.title,
      recipeTitle: recipes.title,
      recipeServings: recipes.servings,
      photoId: recipePhotos.id,
      servings: entries.servings,
      note: entries.note,
      addedToListAt: entries.addedToListAt,
      cookedAt: cookedMeals.cookedAt,
    }).from(entries).leftJoin(recipes, matchingRecipe).leftJoin(recipePhotos, eq(recipePhotos.recipeId, recipes.id))
      .leftJoin(cookedMeals, entryCooking)
      .where(inRange(householdId, from, to))
      .orderBy(entries.day, slotOrder, entries.position);
  });
}

export function addMealPlanEntry(userId: string, householdId: string, input: AddMealPlanEntryInput): Promise<{ id: string }> {
  return asMealPlanUser(userId, async (tx) => {
    await requireMealPlanMembership(tx, householdId);
    const entry = addMealPlanEntrySchema.parse(input);
    await lockMealPlan(tx, householdId);
    return insertEntry(tx, userId, householdId, entry);
  });
}

/** The caller has checked membership and holds the plan's lock. */
async function insertEntry(
  tx: AppTransaction, userId: string, householdId: string, { day, slot, recipeId, title, servings, note, position }: z.output<typeof addMealPlanEntrySchema>,
): Promise<{ id: string }> {
  let recipe: { title: string; servings: number } | undefined;
  if (recipeId) {
    [recipe] = await tx.select({ title: recipes.title, servings: recipes.servings }).from(recipes)
      .where(and(eq(recipes.id, recipeId), eq(recipes.householdId, householdId))).for("key share");
    if (!recipe) throw new MealPlanAccessError();
  }

  const cell = inCell(householdId, { day, slot });
  const size = await tx.$count(entries, cell);
  const index = Math.min(Math.max(position ?? size, 0), size);
  await shiftPositions(tx, and(cell, gte(entries.position, index)), 1);
  const [entry] = await tx.insert(entries).values({
    householdId, day, slot, recipeId, note, position: index, createdByUserId: userId,
    title: mealPlanTitleSchema.parse(recipe?.title ?? title),
    servings: servings ?? recipe?.servings ?? 2,
  }).returning({ id: entries.id });
  return entry;
}

export type MealToFill = { day: string; slot: MealSlot; recipeId: string };
export type FilledMeal = MealToFill & { outcome: "planned" | "already" | "taken" | "gone" };

/**
 * Plans recipes for meals that are still empty; a planned meal is never changed. `already`: this very recipe is there, so a
 * repeated request adds nothing. `taken`: something else is. `gone`: the recipe was deleted.
 */
export function fillEmptyMeals(userId: string, householdId: string, meals: readonly MealToFill[]): Promise<FilledMeal[]> {
  return asMealPlanUser(userId, async (tx) => {
    await requireMealPlanMembership(tx, householdId);
    await lockMealPlan(tx, householdId);
    const result: FilledMeal[] = [];
    for (const meal of meals) {
      const input = addMealPlanEntrySchema.parse(meal);
      const there = await tx.select({ recipeId: entries.recipeId }).from(entries).where(inCell(householdId, input));
      const outcome = there.some(({ recipeId }) => recipeId === meal.recipeId) ? "already" : there.length > 0 ? "taken"
        : await insertEntry(tx, userId, householdId, input).then(() => "planned" as const, (error: unknown) => {
          // Thrown before anything is written, so the others still go in.
          if (error instanceof MealPlanAccessError) return "gone" as const;
          throw error;
        });
      result.push({ ...meal, outcome });
    }
    return result;
  });
}

/** For every recipe ever planned before `before`: on which meals, and the last day of each. */
export function listRecipeUses(userId: string, householdId: string, before: string): Promise<{ recipeId: string; slot: MealSlot; lastDay: string }[]> {
  return asMealPlanUser(userId, async (tx) => {
    await requireMealPlanMembership(tx, householdId);
    return tx.select({ recipeId: sql<string>`${entries.recipeId}`, slot: entries.slot, lastDay: sql<string>`max(${entries.day})::text` }).from(entries)
      .where(and(eq(entries.householdId, householdId), isNotNull(entries.recipeId), lt(entries.day, before)))
      .groupBy(entries.recipeId, entries.slot);
  });
}

export function moveMealPlanEntry(userId: string, input: MoveMealPlanEntryInput): Promise<void> {
  return asMealPlanUser(userId, async (tx) => {
    const { id, day, slot, position } = moveMealPlanEntrySchema.parse(input);
    const entry = await lockEntry(tx, id);
    const source = inCell(entry.householdId, entry);
    const target = and(inCell(entry.householdId, { day, slot }), ne(entries.id, id));
    const size = await tx.$count(entries, target);
    const index = Math.min(Math.max(position, 0), size);
    if (day === entry.day && slot === entry.slot && index === entry.position) return;

    await shiftPositions(tx, and(source, gt(entries.position, entry.position)), -1);
    await shiftPositions(tx, and(target, gte(entries.position, index)), 1);
    const [updated] = await tx.update(entries).set({ day, slot, position: index, updatedAt: sql`now()` })
      .where(eq(entries.id, id)).returning({ id: entries.id });
    if (!updated) throw new MealPlanAccessError();
  });
}

export function updateMealPlanEntry(userId: string, input: UpdateMealPlanEntryInput): Promise<void> {
  return asMealPlanUser(userId, async (tx) => {
    const { id, title, servings, note } = updateMealPlanEntrySchema.parse(input);
    const entry = await lockEntry(tx, id);
    if (entry.recipeId !== null && title !== undefined) {
      throw new z.ZodError([{ code: "custom", path: ["title"], message: "Tytuł pochodzi z przepisu." }]);
    }
    const [updated] = await tx.update(entries).set({ title, servings, note, updatedAt: sql`now()` })
      .where(eq(entries.id, id)).returning({ id: entries.id });
    if (!updated) throw new MealPlanAccessError();
  });
}

export function deleteMealPlanEntry(userId: string, entryId: string): Promise<void> {
  return asMealPlanUser(userId, async (tx) => {
    const id = mealPlanEntryIdSchema.parse(entryId);
    const entry = await lockEntry(tx, id);
    await shiftPositions(tx, and(inCell(entry.householdId, entry), gt(entries.position, entry.position)), -1);
    const [deleted] = await tx.delete(entries).where(eq(entries.id, id)).returning({ id: entries.id });
    if (!deleted) throw new MealPlanAccessError();
  });
}

export function listWeekIngredients(userId: string, householdId: string, from: string, to: string): Promise<WeekEntryIngredients[]> {
  return asMealPlanUser(userId, async (tx) => {
    await requireMealPlanMembership(tx, householdId);
    const rows = await tx.select({
      entryId: entries.id,
      servings: entries.servings,
      recipeServings: recipes.servings,
      addedToListAt: entries.addedToListAt,
      cooked: isNotNull(cookedMeals.id).mapWith(Boolean),
      ingredient: {
        name: recipeIngredients.name,
        shoppingName: recipeIngredients.shoppingName,
        quantity: recipeIngredients.quantity,
        unit: recipeIngredients.unit,
        usuallyAtHome: recipeIngredients.usuallyAtHome,
      },
    }).from(entries).innerJoin(recipes, matchingRecipe).leftJoin(cookedMeals, entryCooking)
      .leftJoin(recipeIngredients, eq(recipeIngredients.recipeId, recipes.id))
      .where(inRange(householdId, from, to))
      .orderBy(entries.day, slotOrder, entries.position, recipeIngredients.position);

    const byEntry = new Map<string, WeekEntryIngredients>();
    for (const { ingredient, ...entry } of rows) {
      const current = byEntry.get(entry.entryId);
      if (!current) byEntry.set(entry.entryId, { ...entry, ingredients: ingredient ? [ingredient] : [] });
      else if (ingredient) current.ingredients.push(ingredient);
    }
    return [...byEntry.values()];
  });
}

export function markEntriesAddedToList(userId: string, householdId: string, entryIds: string[]): Promise<void> {
  return asMealPlanUser(userId, async (tx) => {
    await requireMealPlanMembership(tx, householdId);
    const ids = mealPlanEntryIdsSchema.parse(entryIds);
    if (ids.length === 0) return;
    await lockMealPlan(tx, householdId);
    await tx.update(entries).set({ addedToListAt: sql`now()`, updatedAt: sql`now()` })
      .where(and(eq(entries.householdId, householdId), inArray(entries.id, ids)));
  });
}

export type MealPlanRow = Awaited<ReturnType<typeof listMealPlan>>[number];
