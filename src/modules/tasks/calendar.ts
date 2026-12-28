import { validateCalendarRange } from "../calendar/range";
import type { CalendarItem } from "../calendar/types";
import { listTasks } from "./service";

export async function listTaskCalendarItems(
  userId: string, householdId: string | undefined, from: string, to: string,
): Promise<Extract<CalendarItem, { kind: "task" }>[]> {
  validateCalendarRange(from, to);
  const rows = await listTasks(userId, householdId, { range: { from, to } });
  const href = householdId ? `/zadania?dom=${encodeURIComponent(householdId)}` : "/zadania";
  return rows.flatMap(({ id, plannedFor, title, status, householdId: listHousehold, assigneeName }) => {
    if (plannedFor === null) return [];
    const shared = listHousehold !== null;
    return [{
      kind: "task", id, date: plannedFor, time: null, title, href,
      private: !shared, done: status === "DONE", shared, assigneeName,
    }];
  });
}
