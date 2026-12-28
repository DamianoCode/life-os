import { cache } from "react";
import { BudgetAccessError } from "../access";
import { listBills } from "./service";

/** One load of the household's bills per request, for every screen and card that shows them; `null` without access. */
export const getBills = cache(async (userId: string, householdId: string) => {
  try {
    return await listBills(userId, householdId);
  } catch (error) {
    if (error instanceof BudgetAccessError) return null;
    throw error;
  }
});
