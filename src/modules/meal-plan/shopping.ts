import { and, between, eq, inArray, sql } from "drizzle-orm";
import { cookedMeals } from "../../db/cooking-schema";
import { mealPlanEntries as entries } from "../../db/meal-plan-schema";
import { lockShoppingList, mergeShoppingItemsInTx } from "../kitchen/shopping";
import { asMealPlanUser, entryCooking, lockMealPlan, MealPlanAccessError, requireMealPlanMembership } from "./service";
import { addWeekToShoppingSchema, type AddWeekToShoppingInput } from "./validation";
import { weekRange } from "./week";

export const weekCooked = "Ktoś oznaczył w międzyczasie danie z tego tygodnia jako ugotowane. Nic nie dodano. Sprawdź ilości i dodaj jeszcze raz.";

export function addWeekToShopping(
  userId: string, householdId: string, input: AddWeekToShoppingInput,
): Promise<{ added: number; alreadyAdded: boolean; cooked: boolean }> {
  return asMealPlanUser(userId, async (tx) => {
    await requireMealPlanMembership(tx, householdId);
    const { week, entryIds, items, includeAlreadyAdded } = addWeekToShoppingSchema.parse(input);
    const { from, to } = weekRange(week);

    // Global advisory lock order: meal plan → shopping list → pantry.
    await lockMealPlan(tx, householdId);
    await lockShoppingList(tx, householdId);

    const filter = and(
      eq(entries.householdId, householdId), between(entries.day, from, to), inArray(entries.id, entryIds),
    );
    const current = await tx.select({ addedToListAt: entries.addedToListAt })
      .from(entries).where(filter).for("update");
    if (current.length !== entryIds.length) throw new MealPlanAccessError();
    if (!includeAlreadyAdded && current.some(({ addedToListAt }) => addedToListAt !== null)) {
      return { added: 0, alreadyAdded: true, cooked: false };
    }
    // Cooked since the sheet was opened: its amounts still count that dish.
    const cooked = await tx.select({ id: entries.id }).from(entries).innerJoin(cookedMeals, entryCooking).where(filter).limit(1);
    if (cooked.length > 0) return { added: 0, alreadyAdded: false, cooked: true };

    if (items.length > 0) await mergeShoppingItemsInTx(tx, userId, householdId, items);
    const result = await tx.update(entries).set({ addedToListAt: sql`now()`, updatedAt: sql`now()` }).where(filter);
    if (result.rowCount !== entryIds.length) throw new MealPlanAccessError();
    return { added: items.length, alreadyAdded: false, cooked: false };
  });
}
