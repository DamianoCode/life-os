import { sql } from "drizzle-orm";
import { asUser } from "../../db/database";
import { BudgetAccessError } from "../budget/access";
import { listBillCalendarItems } from "../budget/bills/calendar";
import { listExpenseCalendarItems } from "../budget/calendar";
import { listMealPlanCalendarItems } from "../meal-plan/calendar";
import { MealPlanAccessError } from "../meal-plan/service";
import { PantryAccessError } from "../pantry/access";
import { listPantryCalendarItems } from "../pantry/calendar";
import { listTaskCalendarItems } from "../tasks/calendar";
import { loadEventCalendarItems } from "./events";
import { sortCalendarItems } from "./group";
import { validateCalendarRange } from "./range";
import { calendarKinds, type CalendarItem, type CalendarKind } from "./types";

export async function listCalendarItems(
  userId: string, householdId: string | undefined, from: string, to: string, kinds?: CalendarKind[],
): Promise<{ items: CalendarItem[]; householdAccessible: boolean; truncated: boolean }> {
  validateCalendarRange(from, to);
  // Events past `maxOccurrencesPerRange` are cut (in calendar order); the screen says so.
  let truncated = false;
  const events = async () => {
    const result = await loadEventCalendarItems(userId, householdId, from, to);
    truncated = result.truncated;
    return result.items;
  };
  const selected = new Set(kinds ?? calendarKinds);
  const personalOnly = async (householdAccessible: boolean) => {
    const items = await Promise.all([
      selected.has("event") ? events() : [],
      selected.has("task") ? listTaskCalendarItems(userId, householdId, from, to) : [],
    ]);
    return { items: sortCalendarItems(items.flat().filter((item) => item.private)), householdAccessible, truncated };
  };
  if (!householdId) return personalOnly(true);

  const member = await asUser(userId, async (tx) => {
    const { rows } = await tx.execute<{ allowed: boolean }>(sql`select public.is_household_member(${householdId}) as allowed`);
    return rows[0]?.allowed === true;
  });
  if (!member) return personalOnly(false);

  try {
    const items = await Promise.all([
      selected.has("event") ? events() : [],
      selected.has("task") ? listTaskCalendarItems(userId, householdId, from, to) : [],
      selected.has("bill") ? listBillCalendarItems(userId, householdId, from, to) : [],
      selected.has("meal") ? listMealPlanCalendarItems(userId, householdId, from, to) : [],
      selected.has("expiry") ? listPantryCalendarItems(userId, householdId, from, to) : [],
      selected.has("expenses") ? listExpenseCalendarItems(userId, householdId, from, to) : [],
    ]);
    return { items: sortCalendarItems(items.flat()), householdAccessible: true, truncated };
  } catch (error) {
    // A membership may be removed between the initial check and a source's own check.
    if (error instanceof MealPlanAccessError || error instanceof PantryAccessError || error instanceof BudgetAccessError) {
      return personalOnly(false);
    }
    throw error;
  }
}
