import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { cookedMealItems, cookedMeals } from "../../db/cooking-schema";
import type { AppTransaction } from "../../db/database";
import { recipeIngredients, recipes } from "../../db/kitchen-schema";
import { mealPlanEntries } from "../../db/meal-plan-schema";
import { pantryItems } from "../../db/pantry-schema";
import type { PackageSize } from "../kitchen/amounts";
import { matchKey } from "../kitchen/match-key";
import { lockMealPlan } from "../meal-plan/service";
import { asPantryUser, PantryAccessError, requirePantryMembership } from "../pantry/access";
import { sortBatchesFefo } from "../pantry/group";
import { applyAdd, lockPantry, lockPantryRows, touched } from "../pantry/write";
import { planCooking, planPantryUse, planUndo, type CookingIngredient, type RowChoice } from "./plan";
import { cookingIdSchema, cookSchema, type CookingSource, type CookInput } from "./validation";

/** The dish, the recipe or the cooking is gone, or this person has no access to it. */
export class CookingAccessError extends PantryAccessError {}

const asCook = <T>(userId: string, operation: (tx: AppTransaction) => Promise<T>) => asPantryUser(userId, operation).catch((error: unknown) => {
  throw error instanceof PantryAccessError ? new CookingAccessError() : error;
});

export type CookingDish = {
  householdId: string;
  recipeId: string | null;
  /** `null` for a recipe cooked on its own. */
  entry: { id: string; day: string } | null;
  title: string;
  /** Servings to cook, and the ones the ingredients are written for. */
  servings: number;
  recipeServings: number;
  ingredients: CookingIngredient[];
};

function readRecipe(tx: AppTransaction, id: string, lock: boolean) {
  const query = tx.select({ id: recipes.id, householdId: recipes.householdId, title: recipes.title, servings: recipes.servings }).from(recipes).where(eq(recipes.id, id));
  return lock ? query.for("key share") : query;
}

/** What is to be cooked. `lock`: the recipe stays until the end of the transaction. */
async function readDish(tx: AppTransaction, source: CookingSource, { lock = false } = {}): Promise<CookingDish> {
  const [entry] = "entryId" in source ? await tx.select().from(mealPlanEntries).where(eq(mealPlanEntries.id, source.entryId)) : [];
  if ("entryId" in source && !entry) throw new CookingAccessError();
  const recipeId = "recipeId" in source ? source.recipeId : entry.recipeId;
  const [recipe] = recipeId === null ? [] : await readRecipe(tx, recipeId, lock);
  const householdId = entry?.householdId ?? recipe?.householdId;
  if (!householdId) throw new CookingAccessError();

  const ingredients = recipe ? await tx.select({
    id: recipeIngredients.id, name: recipeIngredients.name, shoppingName: recipeIngredients.shoppingName, quantity: recipeIngredients.quantity,
    unit: recipeIngredients.unit, usuallyAtHome: recipeIngredients.usuallyAtHome,
  }).from(recipeIngredients).where(eq(recipeIngredients.recipeId, recipe.id)).orderBy(asc(recipeIngredients.position)) : [];
  const servings = entry?.servings ?? recipe.servings;
  return {
    householdId, recipeId: recipe?.id ?? null, entry: entry ? { id: entry.id, day: entry.day } : null,
    title: recipe?.title ?? entry.title, servings, recipeServings: recipe?.servings ?? servings, ingredients,
  };
}

/** The dish for the sheet. The pantry comes separately, from the page's own snapshot. */
export function getCookingDish(userId: string, source: CookingSource): Promise<CookingDish> {
  return asCook(userId, (tx) => readDish(tx, source));
}

const activeCookingOf = (entryId: string) => and(eq(cookedMeals.mealPlanEntryId, entryId), isNull(cookedMeals.undoneAt));

export type CookResult =
  /** `again`: this very form was already saved, and nothing was taken now. */
  | { status: "saved"; id: string; again: boolean }
  /** Somebody else marked this planned dish first. */
  | { status: "cooked"; id: string }
  /** The recipe or a batch the plan uses is not what the sheet showed. Nothing was saved. */
  | { status: "stale"; what: "recipe" | "pantry" }
  /** Ticked ingredients nobody gave an amount for. Nothing was saved. */
  | { status: "unclear"; names: string[] };

/**
 * Takes a dish's ingredients from the pantry and remembers what went from where, all or nothing. The plan is made here, from
 * what is stored; the form brings only the person's choices. Locks: meal plan, then pantry (the order of the whole kitchen).
 */
export function cook(userId: string, input: CookInput): Promise<CookResult> {
  return asCook(userId, async (tx) => {
    const { requestKey, source, servings, rows, sizes, seen } = cookSchema.parse(input);
    const { householdId } = await readDish(tx, source);
    await requirePantryMembership(tx, householdId);
    await lockMealPlan(tx, householdId);
    await lockPantry(tx, householdId);

    const [saved] = await tx.select({ id: cookedMeals.id, householdId: cookedMeals.householdId }).from(cookedMeals).where(eq(cookedMeals.id, requestKey));
    if (saved) {
      if (saved.householdId !== householdId) throw new CookingAccessError();
      return { status: "saved", id: saved.id, again: true };
    }
    // Read again: before the lock somebody may have changed or removed it.
    const dish = await readDish(tx, source, { lock: true });
    if (dish.entry) {
      const [cooked] = await tx.select({ id: cookedMeals.id }).from(cookedMeals).where(activeCookingOf(dish.entry.id));
      if (cooked) return { status: "cooked", id: cooked.id };
    }
    const choices = new Map(rows.map(({ id, include, amount }): [string, RowChoice] => [id, { include, amount }]));
    if (choices.size !== dish.ingredients.length || dish.ingredients.some(({ id }) => !choices.has(id))) return { status: "stale", what: "recipe" };

    const stored = await lockPantryRows(tx, householdId);
    const plan = planCooking({
      ingredients: dish.ingredients, recipeServings: dish.recipeServings, servings, batches: sortBatchesFefo(stored), choices,
      sizes: new Map(sizes.map(({ batchId, ...size }): [string, PackageSize] => [batchId, size])),
    });
    if (changedSince(seen, stored, plan)) return { status: "stale", what: "pantry" };
    const unclear = plan.rows.filter((row) => row.unclear);
    if (unclear.length > 0) return { status: "unclear", names: unclear.map(({ name }) => name) };

    const { updates, deletes } = planPantryUse(stored, plan.taken);
    const quantities = new Map(updates.map(({ id, quantity }) => [id, quantity]));
    // A package size somebody gave stays with its batch, also after undoing: it is about the package, not about the dish.
    const asked = new Set(plan.rows.flatMap(({ askSizes }) => askSizes.map(({ id }) => id)));
    const used = new Set(plan.rows.filter(({ include }) => include).flatMap(({ stock }) => stock.map(({ id }) => id)));
    const answered = new Map(sizes.filter(({ batchId }) => asked.has(batchId) && used.has(batchId))
      .map(({ batchId, quantity, unit }) => [batchId, { packageQuantity: quantity, packageUnit: unit }]));
    for (const id of new Set([...quantities.keys(), ...answered.keys()])) {
      if (deletes.includes(id)) continue;
      const quantity = quantities.get(id);
      await tx.update(pantryItems).set({
        ...answered.get(id), ...(quantity === undefined ? {} : { quantity }),
        // An emptied product keeps one placeholder row, which no longer expires.
        ...(quantity === 0 ? { expiresOn: null } : {}),
        ...touched(),
      }).where(eq(pantryItems.id, id));
    }
    if (deletes.length > 0) await tx.delete(pantryItems).where(inArray(pantryItems.id, deletes));

    const [created] = await tx.insert(cookedMeals).values({
      id: requestKey, householdId, recipeId: dish.recipeId, mealPlanEntryId: dish.entry?.id ?? null, title: dish.title, servings, cookedByUserId: userId,
    }).onConflictDoNothing({ target: cookedMeals.id }).returning({ id: cookedMeals.id });
    // The key is somebody else's, in a household this person cannot see.
    if (!created) throw new CookingAccessError();
    if (plan.taken.length > 0) {
      await tx.insert(cookedMealItems).values(plan.taken.map(({ batch, quantity }, position) => ({
        cookedMealId: requestKey, position, householdId, batchId: batch.id, name: batch.name, quantity, unit: batch.unit,
        packageQuantity: batch.packageQuantity, packageUnit: batch.packageUnit, location: batch.location, expiresOn: batch.expiresOn,
      })));
    }
    return { status: "saved", id: requestKey, again: false };
  });
}

/**
 * Whether the plan on the screen was another one: a batch it could have used was changed or is gone, or one it did not show
 * would be used now. A new purchase that would only wait its turn does not matter.
 */
function changedSince(
  seen: readonly { id: string; revision: number }[], stored: readonly (typeof pantryItems.$inferSelect)[], { rows, taken }: ReturnType<typeof planCooking>,
): boolean {
  const now = new Map(stored.map((batch) => [batch.id, batch]));
  const shown = new Set(seen.map(({ id }) => id));
  const products = new Set(rows.filter(({ include }) => include).flatMap(({ stock }) => stock.map(({ name }) => matchKey(name))));
  return taken.some(({ batch }) => !shown.has(batch.id)) || seen.some(({ id, revision }) => {
    const batch = now.get(id);
    return !batch || (batch.revision !== revision && (batch.quantity <= 0 || products.has(matchKey(batch.name))));
  });
}

/** Gives back what a cooking took. A second time it does nothing; `false` then. */
export function undoCooking(userId: string, cookingId: string): Promise<boolean> {
  return asCook(userId, async (tx) => {
    const id = cookingIdSchema.parse(cookingId);
    const [visible] = await tx.select({ householdId: cookedMeals.householdId }).from(cookedMeals).where(eq(cookedMeals.id, id));
    if (!visible) throw new CookingAccessError();
    const { householdId } = visible;
    await requirePantryMembership(tx, householdId);
    await lockMealPlan(tx, householdId);
    await lockPantry(tx, householdId);

    const [undone] = await tx.update(cookedMeals).set({ undoneByUserId: userId, undoneAt: sql`now()` })
      .where(and(eq(cookedMeals.id, id), isNull(cookedMeals.undoneAt))).returning({ id: cookedMeals.id });
    if (!undone) return false;
    const taken = await tx.select().from(cookedMealItems).where(eq(cookedMealItems.cookedMealId, id)).orderBy(asc(cookedMealItems.position));
    if (taken.length > 0) {
      const plan = planUndo(await lockPantryRows(tx, householdId), taken.map(({ batchId, name, quantity, unit, packageQuantity, packageUnit, location, expiresOn }) =>
        ({ batchId, name, quantity, unit, packageQuantity, packageUnit, location, expiresOn })));
      await applyAdd(tx, userId, householdId, plan);
    }
    return true;
  });
}

/** One cooking with what it took. `cookedBy` is `null` for somebody who has left the household. */
export function getCooking(userId: string, cookingId: string) {
  return asCook(userId, async (tx) => {
    const [cooking] = await tx.select({
      id: cookedMeals.id, householdId: cookedMeals.householdId, recipeId: cookedMeals.recipeId, entryId: cookedMeals.mealPlanEntryId,
      title: cookedMeals.title, servings: cookedMeals.servings, cookedAt: cookedMeals.cookedAt, undoneAt: cookedMeals.undoneAt,
      cookedBy: sql<string | null>`(select name from public.budget_household_members(${cookedMeals.householdId}) where user_id = ${cookedMeals.cookedByUserId})`,
    }).from(cookedMeals).where(eq(cookedMeals.id, cookingId));
    if (!cooking) throw new CookingAccessError();
    const taken = await tx.select({
      name: cookedMealItems.name, quantity: cookedMealItems.quantity, unit: cookedMealItems.unit,
      packageQuantity: cookedMealItems.packageQuantity, packageUnit: cookedMealItems.packageUnit, expiresOn: cookedMealItems.expiresOn,
    }).from(cookedMealItems).where(eq(cookedMealItems.cookedMealId, cookingId)).orderBy(asc(cookedMealItems.position));
    return { ...cooking, taken };
  });
}
export type Cooking = Awaited<ReturnType<typeof getCooking>>;

/** The planned dish's cooking that has not been undone. */
export function findEntryCooking(userId: string, entryId: string): Promise<string | null> {
  return asCook(userId, async (tx) => {
    const [cooked] = await tx.select({ id: cookedMeals.id }).from(cookedMeals).where(activeCookingOf(entryId));
    return cooked?.id ?? null;
  });
}

/** When the recipe was last cooked, on its own or from the meal plan. */
export function findLastCooking(userId: string, { id, householdId }: { id: string; householdId: string }): Promise<{ id: string; cookedAt: Date } | null> {
  return asCook(userId, async (tx) => {
    const [last] = await tx.select({ id: cookedMeals.id, cookedAt: cookedMeals.cookedAt }).from(cookedMeals)
      .where(and(eq(cookedMeals.householdId, householdId), eq(cookedMeals.recipeId, id), isNull(cookedMeals.undoneAt)))
      .orderBy(desc(cookedMeals.cookedAt)).limit(1);
    return last ?? null;
  });
}
