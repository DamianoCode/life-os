/**
 * Pure grouping of tasks into agenda sections. No UI, no DB.
 *
 * Dates are ISO calendar days (`YYYY-MM-DD`). `today` must already be the household's
 * calendar day (see `todayInWarsaw`); all arithmetic here is on UTC midnights, so the
 * machine's local time zone and DST never affect the result.
 */

export type TaskStatus = "TODO" | "IN_PROGRESS" | "DONE";

export interface GroupableTask {
  status: TaskStatus;
  plannedFor: string | null;
}

export const taskGroupIds = ["overdue", "today", "tomorrow", "week", "later", "unscheduled", "done"] as const;
export type TaskGroupId = (typeof taskGroupIds)[number];

export const taskGroupLabels: Record<TaskGroupId, string> = {
  overdue: "Zaległe",
  today: "Dziś",
  tomorrow: "Jutro",
  week: "Ten tydzień",
  later: "Później",
  unscheduled: "Bez terminu",
  done: "Ukończone",
};

export interface TaskGroup<T> {
  id: TaskGroupId;
  label: string;
  tasks: T[];
}

const isoDate = /^\d{4}-\d{2}-\d{2}$/;

function parseIsoDay(day: string): Date {
  if (!isoDate.test(day)) throw new RangeError(`Expected ISO date YYYY-MM-DD, got ${JSON.stringify(day)}`);
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== day) {
    throw new RangeError(`Invalid calendar date ${JSON.stringify(day)}`);
  }
  return date;
}

/** Adds whole days to an ISO calendar day using UTC arithmetic. */
export function addDays(day: string, days: number): string {
  const date = parseIsoDay(day);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Sunday that ends the ISO (Monday-start) week containing `day`. */
export function endOfIsoWeek(day: string): string {
  const isoWeekday = parseIsoDay(day).getUTCDay() || 7; // Mon=1 … Sun=7
  return addDays(day, 7 - isoWeekday);
}

function classifier(today: string) {
  parseIsoDay(today);
  const tomorrow = addDays(today, 1);
  const weekEnd = endOfIsoWeek(today);
  return (task: GroupableTask): TaskGroupId => {
    if (task.status === "DONE") return "done";
    const planned = task.plannedFor;
    if (planned === null) return "unscheduled";
    // ISO `YYYY-MM-DD` strings compare lexicographically in calendar order.
    if (planned < today) return "overdue";
    if (planned === today) return "today";
    if (planned === tomorrow) return "tomorrow";
    if (planned <= weekEnd) return "week";
    return "later";
  };
}

/** Which agenda section a single task belongs to. */
export function taskGroupOf(task: GroupableTask, today: string): TaskGroupId {
  return classifier(today)(task);
}

/**
 * Groups tasks into ordered agenda sections:
 * Zaległe → Dziś → Jutro → Ten tydzień → Później → Bez terminu → Ukończone.
 *
 * - DONE tasks always land in "done", whatever their date; IN_PROGRESS counts as not done.
 * - "week" covers days after tomorrow up to and including Sunday of the current ISO week,
 *   so it is always empty when today is Saturday or Sunday.
 * - Within a group the input order is preserved (the service already sorts rows).
 * - Empty groups are omitted from the result.
 */
export function groupTasks<T extends GroupableTask>(rows: readonly T[], today: string): TaskGroup<T>[] {
  const classify = classifier(today);
  const buckets = new Map<TaskGroupId, T[]>(taskGroupIds.map((id) => [id, []]));
  for (const row of rows) buckets.get(classify(row))!.push(row);
  return taskGroupIds
    .map((id) => ({ id, label: taskGroupLabels[id], tasks: buckets.get(id)! }))
    .filter((group) => group.tasks.length > 0);
}

/**
 * Tasks for the Pulpit agenda: not-done tasks that are overdue or planned for today,
 * overdue first, each part in input order. `limit` caps the total count.
 */
export function agendaTasks<T extends GroupableTask>(rows: readonly T[], today: string, limit?: number): T[] {
  const classify = classifier(today);
  const overdue: T[] = [];
  const dueToday: T[] = [];
  for (const row of rows) {
    const group = classify(row);
    if (group === "overdue") overdue.push(row);
    else if (group === "today") dueToday.push(row);
  }
  const agenda = [...overdue, ...dueToday];
  return limit === undefined ? agenda : agenda.slice(0, Math.max(0, limit));
}
