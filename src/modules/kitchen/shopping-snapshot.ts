import { cache } from "react";
import { KitchenAccessError, listShoppingItems, type ShoppingItem } from "./shopping";

/**
 * The household's shopping list for one request, e.g. for the Pulpit widget.
 * `null` without access to the household.
 */
export const getShoppingSnapshot = cache(async (userId: string, householdId: string): Promise<ShoppingItem[] | null> => {
  try {
    return await listShoppingItems(userId, householdId);
  } catch (error) {
    if (error instanceof KitchenAccessError) return null;
    throw error;
  }
});
