import { todayInWarsaw } from "../../lib/warsaw-date";
import { validateCalendarRange } from "../calendar/range";
import type { CalendarItem } from "../calendar/types";
import { forecastDays } from "./repeat";
import { listOpenCalendarSeries, listTasks, type TaskRow } from "./service";

type TaskItem = Extract<CalendarItem, { kind: "task" }>;

/**
 * Tasks planned in the range, and the coming days of tasks repeating by the calendar as forecasts (`forecast`): they
 * are computed, not stored, and lead to the open occurrence. After "po wykonaniu" the next day is not known yet.
 */
export async function listTaskCalendarItems(
  userId: string, householdId: string | undefined, from: string, to: string, today = todayInWarsaw(),
): Promise<TaskItem[]> {
  validateCalendarRange(from, to);
  const [rows, series] = await Promise.all([
    listTasks(userId, householdId, { range: { from, to } }),
    // Nothing is forecast before tomorrow.
    to > today ? listOpenCalendarSeries(userId, householdId) : [],
  ]);
  const href = householdId ? `/zadania?dom=${encodeURIComponent(householdId)}` : "/zadania";
  const item = (row: TaskRow, date: string, forecast: boolean): TaskItem => {
    const shared = row.householdId !== null;
    return {
      kind: "task", id: row.id, date, time: row.plannedTime, title: row.title, href: forecast ? `${href}#zadanie-${row.id}` : href,
      private: !shared, done: row.status === "DONE", shared, assigneeName: row.assigneeName,
      repeats: row.series !== null, forecast,
    };
  };
  return [
    ...rows.flatMap((row) => row.plannedFor === null ? [] : [item(row, row.plannedFor, false)]),
    ...series.flatMap((row) => row.series
      ? forecastDays(row.series, row, today, from, to).map((day) => item(row, day, true)) : []),
  ];
}
