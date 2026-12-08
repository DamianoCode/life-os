import { sql } from "drizzle-orm";
import { asUser } from "../../db/database";
import { BudgetAccessError } from "../budget/access";
import { listExpenseCalendarItems } from "../budget/calendar";
import { listMealPlanCalendarItems } from "../meal-plan/calendar";
import { MealPlanAccessError } from "../meal-plan/service";
import { PantryAccessError } from "../pantry/access";
import { listPantryCalendarItems } from "../pantry/calendar";
import { listTaskCalendarItems } from "../tasks/calendar";
import { validateCalendarRange } from "./range";
import { calendarKinds, type CalendarItem, type CalendarKind } from "./types";

export async function listCalendarItems(
  userId: string, householdId: string | undefined, from: string, to: string, kinds?: CalendarKind[],
): Promise<{ items: CalendarItem[]; householdAccessible: boolean }> {
  validateCalendarRange(from, to);
  const selected = new Set(kinds ?? calendarKinds);
  const tasksOnly = async (householdAccessible: boolean) => ({
    items: selected.has("task")
      ? (await listTaskCalendarItems(userId, householdId, from, to)).filter((item) => item.private)
      : [],
    householdAccessible,
  });
  if (!householdId) return tasksOnly(true);

  const member = await asUser(userId, async (tx) => {
    const { rows } = await tx.execute<{ allowed: boolean }>(sql`select public.is_household_member(${householdId}) as allowed`);
    return rows[0]?.allowed === true;
  });
  if (!member) return tasksOnly(false);

  try {
    const items = await Promise.all([
      selected.has("task") ? listTaskCalendarItems(userId, householdId, from, to) : [],
      selected.has("meal") ? listMealPlanCalendarItems(userId, householdId, from, to) : [],
      selected.has("expiry") ? listPantryCalendarItems(userId, householdId, from, to) : [],
      selected.has("expenses") ? listExpenseCalendarItems(userId, householdId, from, to) : [],
    ]);
    return { items: items.flat(), householdAccessible: true };
  } catch (error) {
    // A membership may be removed between the initial check and a source's own check.
    if (error instanceof MealPlanAccessError || error instanceof PantryAccessError || error instanceof BudgetAccessError) {
      return tasksOnly(false);
    }
    throw error;
  }
}
