import { cache } from "react";
import { BudgetAccessError, readBudgetPlan, type BudgetPlan } from "./service";
import { budgetOverview } from "./summary";

export const getBudgetSnapshot = cache(async (
  userId: string,
  householdId: string,
  month: string,
  currentMonth: string,
): Promise<{ budget: BudgetPlan; overview: ReturnType<typeof budgetOverview> } | null> => {
  try {
    const budget = await readBudgetPlan(userId, { householdId, month, currentMonth });
    return { budget, overview: budgetOverview(budget) };
  } catch (error) {
    if (error instanceof BudgetAccessError) return null;
    throw error;
  }
});
