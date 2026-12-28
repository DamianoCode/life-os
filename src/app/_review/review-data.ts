import { cache } from "react";
import { addDays } from "@/lib/iso-day";
import { listExpenseCalendarItems } from "@/modules/budget/calendar";
import { BudgetAccessError } from "@/modules/budget/access";
import { getBudgetSnapshot } from "@/modules/budget/snapshot";
import { groupByDay } from "@/modules/calendar/group";
import { listCalendarItems } from "@/modules/calendar/service";
import type { CalendarItem } from "@/modules/calendar/types";
import { groupTasks } from "@/modules/tasks/grouping";
import { listTasksDoneBetween, type TaskRow } from "@/modules/tasks/service";
import { getOpenTaskSnapshot } from "@/modules/tasks/snapshot";
import { dayLoad } from "@/modules/week-review/load";
import { readKitchenFacts } from "@/modules/week-review/service";
import { daysOf } from "@/modules/week-review/week";
import type { ReviewTask, TargetDay } from "./task-decisions";

export type Household = { id: string; name: string };

/** The week's events, tasks and bills by day, and its meals for the summary. */
export const readWeek = cache(async (userId: string, householdId: string | undefined, monday: string, today: string) => {
  const days = daysOf(monday);
  const { items } = await listCalendarItems(userId, householdId, days[0], days[6], ["event", "task", "bill", "meal"]);
  const byDay = groupByDay(items, days);
  const targets: TargetDay[] = days.map((day) => {
    const { count, full } = dayLoad(byDay.get(day) ?? []);
    return { day, count, full, past: day < today };
  });
  return { days, byDay, targets };
});

/** The money of the past week, and of its month against the limit. */
async function readMoney(userId: string, householdId: string, from: string, to: string, today: string) {
  const month = (to < today ? to : today).slice(0, 7);
  try {
    const [items, budget] = await Promise.all([
      listExpenseCalendarItems(userId, householdId, from, to), getBudgetSnapshot(userId, householdId, month, today.slice(0, 7)),
    ]);
    if (!budget) return null;
    const { totalSpent, totalLimit } = budget.overview.totals;
    return { month, week: items.reduce((sum, { totalMinor }) => sum + BigInt(totalMinor), 0n), spent: totalSpent, limit: totalLimit };
  } catch (error) {
    if (error instanceof BudgetAccessError) return null;
    throw error;
  }
}

/** What the steps are chosen by, and the past week itself. */
export async function readOverview(userId: string, householdId: string | undefined, monday: string, today: string) {
  const from = addDays(monday, -7);
  const to = addDays(monday, -1);
  const [{ rows, people }, done, money, kitchen] = await Promise.all([
    getOpenTaskSnapshot(userId, householdId),
    listTasksDoneBetween(userId, householdId, from, to),
    householdId ? readMoney(userId, householdId, from, to, today) : null,
    householdId ? readKitchenFacts(userId, householdId, monday, addDays(monday, 6)) : null,
  ]);
  const groups = groupTasks(rows, today);
  const tasksOf = (group: string) => groups.find(({ id }) => id === group)?.tasks ?? [];
  const overdue = tasksOf("overdue");
  return {
    pastDays: daysOf(from), rows, people, done, money, overdue, undated: tasksOf("unscheduled"),
    facts: {
      household: householdId !== undefined,
      past: done.length > 0 || overdue.length > 0 || (money !== null && (money.week > 0n || money.limit > 0n)),
      meals: Boolean(kitchen?.recipes || kitchen?.dishes),
      shopping: Boolean(kitchen?.recipes || kitchen?.dishes || kitchen?.list || kitchen?.pantry),
    },
  };
}
export type Overview = Awaited<ReturnType<typeof readOverview>>;

export const reviewTask = (task: TaskRow): ReviewTask => ({
  id: task.id, title: task.title, plannedFor: task.plannedFor, plannedTime: task.plannedTime, shared: task.householdId !== null,
  assignedUserId: task.assignedUserId, assigneeName: task.assigneeIsActive ? task.assigneeName : null, turns: task.turns, series: task.series,
});

/** An open task that can still be moved; the rest of a day is for reading. */
export const isOpenTask = (item: CalendarItem) => item.kind === "task" && !item.done && !item.forecast;
