import { and, asc, between, count, desc, eq, inArray, ne, or, sql } from "drizzle-orm";
import { asUser, type AppTransaction } from "../../db/database";
import { taskLists, taskSeries, tasks } from "../../db/task-schema";
import { todayInWarsaw } from "../../lib/warsaw-date";
import { repeatLimits } from "../calendar/recurrence";
import { TaskAccessError, TaskAssigneeError, TaskConflictError, TaskRepeatEndError } from "./errors";
import { firstDay, repeatFrom, repeatToken, type TaskRepeat } from "./repeat";
import {
  continueSeries, databaseError, isAssigneeViolation, removeSeries, resumeInterruptedSeries, rewindSeries, ruleColumns, seriesRule,
  skipOccurrence, withLockedTask,
} from "./series";
import type { DeleteTask, NewTask, SkipTask, TaskStatus, UpdateTask } from "./validation";

export * from "./errors";

function rethrowTaskWriteError(error: unknown): never {
  if (isAssigneeViolation(error)) throw new TaskAssigneeError();
  if (databaseError(error)?.code === "42501") throw new TaskAccessError();
  throw error;
}

function memberOf(householdId: string | typeof taskLists.householdId) {
  return sql<boolean>`public.is_household_member(${householdId})`;
}

export async function listHouseholdPeople(userId: string, householdId: string): Promise<{ userId: string; name: string }[]> {
  return asUser(userId, async (tx) => {
    const { rows } = await tx.execute<{ userId: string; name: string }>(sql`
      select user_id as "userId", name from public.budget_household_members(${householdId})
    `);
    return rows.sort((a, b) => a.name.localeCompare(b.name, "pl") || a.userId.localeCompare(b.userId));
  });
}

/** The person's private list and, with a household they belong to, its shared one. */
function visibleLists(userId: string, householdId?: string) {
  const personal = eq(taskLists.ownerUserId, userId);
  return householdId ? or(personal, sharedList(householdId)) : personal;
}

function sharedList(householdId: string) {
  return and(eq(taskLists.householdId, householdId), memberOf(taskLists.householdId));
}

/** The repeat's columns; all empty for an ordinary task. */
const seriesColumns = {
  repeatMode: taskSeries.repeatMode, startDay: taskSeries.startDay, repeatFrequency: taskSeries.repeatFrequency,
  repeatInterval: taskSeries.repeatInterval, repeatWeekdays: taskSeries.repeatWeekdays, repeatMonthly: taskSeries.repeatMonthly,
  repeatUntil: taskSeries.repeatUntil, repeatCount: taskSeries.repeatCount,
};

function selectTasks(tx: AppTransaction) {
  return tx.select({
    id: tasks.id,
    title: tasks.title,
    status: tasks.status,
    plannedFor: tasks.plannedFor,
    householdId: taskLists.householdId,
    assignedUserId: tasks.assignedUserId,
    assigneeName: sql<string | null>`assignee.name`,
    assigneeIsActive: sql<boolean>`coalesce(assignee.is_active, false)`,
    seriesDay: tasks.seriesDay,
    seriesColumns,
    /** The series' last completion (its day in Warsaw), for open occurrences only. */
    lastDoneOn: sql<string | null>`to_char(last_done.completed_at at time zone 'Europe/Warsaw', 'YYYY-MM-DD')`,
    /** Who completed it, in a household and while they belong to it. */
    lastDoneBy: sql<string | null>`last_done.name`,
  })
    .from(tasks)
    .innerJoin(taskLists, eq(tasks.taskListId, taskLists.id))
    .leftJoin(taskSeries, eq(tasks.seriesId, taskSeries.id))
    .leftJoin(sql`lateral public.read_task_assignee(${tasks.id}) as assignee`, sql`true`)
    .leftJoin(sql`lateral public.read_task_series_last_completion(
      case when ${tasks.status} <> 'DONE' then ${tasks.seriesId} end) as last_done`, sql`true`);
}

type SelectedTask = Awaited<ReturnType<typeof selectTasks>>[number];

/** A task with its repeat (`series`, `null` for an ordinary one). */
const withSeries = ({ seriesColumns: columns, ...task }: SelectedTask) => ({ ...task, series: columns && seriesRule(columns) });

/**
 * Tasks in display order: open before done, then by planned day (undated last), newest first within a day,
 * and by id when two tasks share a creation time, so the order is total. The calendar and the Pulpit keep it.
 * Order among same-day tasks follows created_at (the database's now()), so it can flip only if the database
 * clock steps backwards between two inserts (seen with a drifting Docker/WSL2 test container).
 *
 * `range` reads the planned days between two dates, done tasks included (the calendar). `openOnly` reads every task
 * still to do and no done ones, whose number only grows: those come in pages from `listCompletedTasks`.
 */
export async function listTasks(userId: string, householdId?: string, { range, openOnly = false }: {
  range?: { from: string; to: string }; openOnly?: boolean;
} = {}) {
  const rows = await asUser(userId, (tx) => selectTasks(tx)
    .where(and(
      visibleLists(userId, householdId),
      range && between(tasks.plannedFor, range.from, range.to),
      openOnly ? ne(tasks.status, "DONE") : undefined,
    ))
    .orderBy(sql`(${tasks.status} = 'DONE')`, asc(tasks.plannedFor), desc(tasks.createdAt), asc(tasks.id)));
  return rows.map(withSeries);
}

/** Open occurrences of series that repeat by the calendar, whatever their day, for the calendar's forecasts. */
export async function listOpenCalendarSeries(userId: string, householdId?: string) {
  const rows = await asUser(userId, (tx) => selectTasks(tx).where(and(
    visibleLists(userId, householdId), ne(tasks.status, "DONE"), eq(taskSeries.repeatMode, "calendar"),
  )).orderBy(desc(tasks.createdAt), asc(tasks.id)));
  return rows.map(withSeries);
}

/** Gives a next occurrence to series an older app version left without one (see `resumeInterruptedSeries`). */
export function resumeSeries(userId: string, householdId?: string) {
  return resumeInterruptedSeries(userId, visibleLists(userId, householdId));
}

/** Which lists a view shows: both, the private one or the household's. */
export type TaskScope = "all" | "personal" | "household";

/** The most recently completed tasks of the scope, newest first, and how many there are in all. */
export async function listCompletedTasks(userId: string, { householdId, scope, limit }: {
  householdId?: string; scope: TaskScope; limit: number;
}) {
  if (scope === "household" && !householdId) return { rows: [], total: 0 };
  const lists = scope === "personal" || !householdId ? visibleLists(userId)
    : scope === "household" ? sharedList(householdId) : visibleLists(userId, householdId);
  const completed = and(lists, eq(tasks.status, "DONE"));
  return asUser(userId, async (tx) => {
    const [{ total }] = await tx.select({ total: count() }).from(tasks)
      .innerJoin(taskLists, eq(tasks.taskListId, taskLists.id)).where(completed);
    // The page is cut before the assignee lookup, which would otherwise run for every completed task.
    const newest = tx.select({ id: tasks.id }).from(tasks)
      .innerJoin(taskLists, eq(tasks.taskListId, taskLists.id)).where(completed)
      .orderBy(desc(tasks.completedAt), asc(tasks.id)).limit(limit);
    const rows = await selectTasks(tx).where(inArray(tasks.id, newest)).orderBy(desc(tasks.completedAt), asc(tasks.id));
    return { rows: rows.map(withSeries), total };
  });
}

/** The first day of a calendar repeat starting on `day`; refuses an end before it. */
function startOf(repeat: TaskRepeat, day: string): string {
  if (repeat.mode === "completion") return day;
  const start = firstDay(day, repeat.rule);
  if (start > repeatLimits.lastDay || (repeat.rule.until !== null && repeat.rule.until < start)) throw new TaskRepeatEndError();
  return start;
}

async function createSeries(tx: AppTransaction, userId: string, taskListId: string, repeat: TaskRepeat, start: string) {
  const [series] = await tx.insert(taskSeries).values({ ...ruleColumns(repeat, start), taskListId, createdByUserId: userId })
    .returning({ id: taskSeries.id });
  return series.id;
}

/** A repeating task without a day starts today; a calendar rule starts on its first day from the one given. */
export async function addTask(userId: string, input: NewTask, today = todayInWarsaw()) {
  return asUser(userId, async (tx) => {
    const shared = input.scope === "household";
    if (shared) {
      const result = await tx.execute<{ allowed: boolean }>(sql`select ${memberOf(input.householdId)} as allowed`);
      if (!result.rows[0]?.allowed) throw new TaskAccessError();
    } else if ("assignedUserId" in input && input.assignedUserId != null) {
      throw new TaskAssigneeError();
    }

    const owner = shared
      ? { householdId: input.householdId, title: "Wspólne" }
      : { ownerUserId: userId, title: "Prywatne" };
    await tx.insert(taskLists).values({ ...owner, createdByUserId: userId }).onConflictDoNothing();

    const [list] = await tx.select({ id: taskLists.id }).from(taskLists).where(shared
      ? and(eq(taskLists.householdId, input.householdId), memberOf(taskLists.householdId))
      : eq(taskLists.ownerUserId, userId));

    if (!list) throw new TaskAccessError();
    const repeat = input.repeat ?? null;
    const plannedFor = repeat ? startOf(repeat, input.plannedFor ?? today) : input.plannedFor;
    const seriesId = repeat && plannedFor ? await createSeries(tx, userId, list.id, repeat, plannedFor) : null;
    const [task] = await tx.insert(tasks).values({
      taskListId: list.id, title: input.title, plannedFor,
      assignedUserId: shared ? input.assignedUserId : null,
      createdByUserId: userId, seriesId, seriesDay: repeat?.mode === "calendar" ? plannedFor : null,
    }).returning({ id: tasks.id });
    return task.id;
  }).catch(rethrowTaskWriteError);
}

/**
 * Title, person and repeat hold from this occurrence on: the next one copies them. A new day alone moves only this
 * occurrence. `seenRepeat` and `seenDay` are what the form was opened with: a field left alone never overwrites what
 * someone else has changed since, and two different changes of the repeat are a conflict.
 */
export async function updateTask(userId: string, input: UpdateTask, today = todayInWarsaw()) {
  return withLockedTask(userId, input.id, async (tx, task, series) => {
    const saved = series && repeatFrom(seriesRule(series), task.seriesDay);
    const seenRepeat = input.seenRepeat ?? repeatToken(saved);
    const repeat = input.repeat === undefined ? saved : input.repeat;
    const repeatChanged = input.repeat !== undefined && (repeatToken(repeat) !== seenRepeat || (input.restart === true && repeat !== null));
    const done = task.status === "DONE";
    if (done && input.repeat !== undefined && (series || repeat)) throw new TaskConflictError();
    if (repeatChanged && seenRepeat !== repeatToken(saved)) throw new TaskConflictError();

    const seenDay = input.seenDay === undefined ? task.plannedFor : input.seenDay;
    const dayChanged = input.plannedFor !== seenDay;
    const change: Partial<typeof tasks.$inferInsert> = { title: input.title, assignedUserId: input.assignedUserId };
    if (!repeatChanged) {
      if (!series || done) change.plannedFor = input.plannedFor;
      else if (dayChanged) change.plannedFor = input.plannedFor ?? today;
    } else if (!repeat) {
      Object.assign(change, { plannedFor: input.plannedFor, seriesId: null, seriesDay: null });
    } else {
      const day = input.plannedFor ?? today;
      const fromField = !series || dayChanged || input.restart === true;
      const start = startOf(repeat, fromField ? day : task.seriesDay ?? day);
      // Only the rule's details changed (its end, its interval): an occurrence moved on its own stays where it was.
      const keepsDay = !fromField && start === task.seriesDay;
      change.plannedFor = repeat.mode === "calendar" && !keepsDay ? start : day;
      change.seriesDay = repeat.mode === "calendar" ? start : null;
      if (series) {
        await tx.update(taskSeries).set({ ...ruleColumns(repeat, start), endedAt: null, updatedAt: sql`now()` })
          .where(eq(taskSeries.id, series.id));
      } else change.seriesId = await createSeries(tx, userId, task.taskListId, repeat, start);
    }
    await tx.update(tasks).set({ ...change, updatedAt: sql`now()` }).where(eq(tasks.id, task.id));
    // The task has left the series, so this deletes only the rule; completed occurrences become ordinary tasks.
    if (repeatChanged && !repeat && series) await tx.delete(taskSeries).where(eq(taskSeries.id, series.id));
  }).catch(rethrowTaskWriteError);
}

export type SkipOutcome = "skipped" | "ended" | "unchanged";

/** "Pomiń tym razem". `seenDay` is the day skipped: a repeated request finds another one and changes nothing. */
export async function skipTask(userId: string, input: SkipTask, today = todayInWarsaw()): Promise<SkipOutcome> {
  return withLockedTask(userId, input.id, async (tx, task, series) => {
    if (!series || task.status === "DONE" || (input.seenDay !== undefined && input.seenDay !== task.plannedFor)) return "unchanged";
    return skipOccurrence(tx, series, task, today);
  });
}

/** Deletes a task for good; `scope: "series"` stops the whole repeat and keeps its completed occurrences. */
export async function deleteTask(userId: string, input: DeleteTask) {
  return withLockedTask(userId, input.id, async (tx, task, series) => {
    if (input.scope === "series" && series) return removeSeries(tx, series);
    // Without the question answered (a page from before the task began to repeat) nothing of a live series is deleted.
    if (series && task.status !== "DONE") throw new TaskConflictError();
    await tx.delete(tasks).where(eq(tasks.id, task.id));
  });
}

/** Completing an occurrence creates the next one, restoring it takes the next one back; repeating either does nothing. */
export async function setTaskStatus(userId: string, input: TaskStatus, today = todayInWarsaw()) {
  return withLockedTask(userId, input.id, async (tx, task, series) => {
    const completing = input.status === "DONE";
    if (completing === (task.status === "DONE")) return;
    if (series && !completing) await rewindSeries(tx, series, task);
    await tx.update(tasks).set({
      status: input.status,
      completedAt: completing ? sql`now()` : null,
      updatedAt: sql`now()`,
    }).where(eq(tasks.id, task.id));
    if (series && completing) await continueSeries(tx, userId, series, task, today);
  });
}

export type TaskRow = Awaited<ReturnType<typeof listTasks>>[number];
