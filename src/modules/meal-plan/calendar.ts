import { validateCalendarRange } from "../calendar/range";
import type { CalendarItem } from "../calendar/types";
import { listMealPlan } from "./service";
import { weekOf } from "./week";

export async function listMealPlanCalendarItems(
  userId: string, householdId: string, from: string, to: string,
): Promise<Extract<CalendarItem, { kind: "meal" }>[]> {
  validateCalendarRange(from, to);
  const rows = await listMealPlan(userId, householdId, from, to);
  const dom = encodeURIComponent(householdId);
  return rows.map(({ id, day, slot, recipeId, recipeTitle, title, servings }) => ({
    kind: "meal", id, date: day, time: null, title: recipeTitle ?? title, private: false,
    href: recipeId ? `/przepisy/${recipeId}?dom=${dom}` : `/jadlospis?dom=${dom}&tydzien=${weekOf(day)}`,
    slot, recipeId, servings,
  }));
}
