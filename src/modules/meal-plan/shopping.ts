import { and, between, eq, inArray, sql } from "drizzle-orm";
import { mealPlanEntries as entries } from "../../db/meal-plan-schema";
import { lockShoppingList, mergeShoppingItemsInTx } from "../kitchen/shopping";
import { asMealPlanUser, lockMealPlan, MealPlanAccessError, requireMealPlanMembership } from "./service";
import { addWeekToShoppingSchema, type AddWeekToShoppingInput } from "./validation";
import { weekRange } from "./week";

export function addWeekToShopping(
  userId: string, householdId: string, input: AddWeekToShoppingInput,
): Promise<{ added: number; alreadyAdded: boolean }> {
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
      return { added: 0, alreadyAdded: true };
    }

    if (items.length > 0) await mergeShoppingItemsInTx(tx, userId, householdId, items);
    const result = await tx.update(entries).set({ addedToListAt: sql`now()`, updatedAt: sql`now()` }).where(filter);
    if (result.rowCount !== entryIds.length) throw new MealPlanAccessError();
    return { added: items.length, alreadyAdded: false };
  });
}
