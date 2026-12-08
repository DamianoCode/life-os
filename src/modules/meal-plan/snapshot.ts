import { cache } from "react";
import { listMealPlan, MealPlanAccessError, type MealPlanRow } from "./service";
import { weekDays, weekRange } from "./week";

export const getMealPlanSnapshot = cache(async (
  userId: string, householdId: string, week: string,
): Promise<{ week: string; days: string[]; entries: MealPlanRow[] } | null> => {
  const { from, to } = weekRange(week);
  try {
    const entries = await listMealPlan(userId, householdId, from, to);
    return { week, days: weekDays(week), entries };
  } catch (error) {
    if (error instanceof MealPlanAccessError) return null;
    throw error;
  }
});
