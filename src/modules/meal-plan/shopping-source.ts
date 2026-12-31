import { cache } from "react";
import { KitchenAccessError, listShoppingItems } from "../kitchen/shopping";
import { listPantryItems, PantryAccessError } from "../pantry/service";
import { listWeekIngredients, MealPlanAccessError, type WeekEntryIngredients } from "./service";
import type { ListLike, PantryLike } from "./shopping-plan";
import { weekRange } from "./week";

export type WeekShoppingSource = { week: string; entries: WeekEntryIngredients[]; pantry: PantryLike[]; list: ListLike[] };

export const getWeekShoppingSource = cache(async (
  userId: string, householdId: string, week: string,
): Promise<WeekShoppingSource | null> => {
  const { from, to } = weekRange(week);
  try {
    const [entries, pantry, list] = await Promise.all([
      listWeekIngredients(userId, householdId, from, to),
      listPantryItems(userId, householdId),
      listShoppingItems(userId, householdId),
    ]);
    return {
      week, entries, pantry: pantry.map(({ name, unit, quantity, packageQuantity, packageUnit }) => ({ name, unit, quantity, packageQuantity, packageUnit })),
      // The items a new one joins (`mergeShoppingItemsInTx`).
      list: list.filter(({ checked, transferredAt }) => !checked && transferredAt === null).map(({ name, unit }) => ({ name, unit })),
    };
  } catch (error) {
    if (error instanceof MealPlanAccessError || error instanceof PantryAccessError || error instanceof KitchenAccessError) return null;
    throw error;
  }
});
