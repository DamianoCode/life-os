import { cache } from "react";
import { listPantryItems, PantryAccessError, type PantryItemRow } from "./service";

export const getPantrySnapshot = cache(async (
  userId: string, householdId: string,
): Promise<{ rows: PantryItemRow[] } | null> => {
  try {
    return { rows: await listPantryItems(userId, householdId) };
  } catch (error) {
    if (error instanceof PantryAccessError) return null;
    throw error;
  }
});
