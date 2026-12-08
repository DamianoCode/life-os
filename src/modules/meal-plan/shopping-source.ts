import { cache } from "react";
import { listPantryItems, PantryAccessError } from "../pantry/service";
import { listWeekIngredients, MealPlanAccessError, type WeekEntryIngredients } from "./service";
import type { PantryLike } from "./shopping-plan";
import { weekRange } from "./week";

export type WeekShoppingSource = { week: string; entries: WeekEntryIngredients[]; pantry: PantryLike[] };

export const getWeekShoppingSource = cache(async (
  userId: string, householdId: string, week: string,
): Promise<WeekShoppingSource | null> => {
  const { from, to } = weekRange(week);
  try {
    const [entries, pantry] = await Promise.all([
      listWeekIngredients(userId, householdId, from, to),
      listPantryItems(userId, householdId),
    ]);
    return { week, entries, pantry: pantry.map(({ name, unit, quantity }) => ({ name, unit, quantity })) };
  } catch (error) {
    if (error instanceof MealPlanAccessError || error instanceof PantryAccessError) return null;
    throw error;
  }
});
