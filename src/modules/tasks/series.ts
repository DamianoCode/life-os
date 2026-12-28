/**
 * Recurring tasks in the database. Every change of an occurrence locks its series first and the task second, so two
 * people (or a repeated request) take turns; the unique indexes on `tasks` refuse a second open occurrence regardless.
 */
import { and, desc, DrizzleQueryError, eq, isNotNull, isNull, ne, notExists, or, sql } from "drizzle-orm";
import { DatabaseError } from "pg";
import { asUser, type AppTransaction } from "../../db/database";
import { taskLists, taskSeries, taskSeriesPeople, taskSteps, tasks } from "../../db/task-schema";
import { todayInWarsaw } from "../../lib/warsaw-date";
import { maskToWeekdays, weekdaysToMask } from "../calendar/recurrence";
import { TaskAccessError, TaskReopenError } from "./errors";
import { completionFrequencies, dayAfterCompletion, dayAfterSkip, type TaskRepeat, type TaskSeriesRule } from "./repeat";
import { nextTurn, type TurnPerson } from "./rotation";

export type SeriesRow = typeof taskSeries.$inferSelect;
export type TaskRecord = typeof tasks.$inferSelect;

type RuleColumns = Pick<SeriesRow,
  "repeatMode" | "startDay" | "repeatFrequency" | "repeatInterval" | "repeatWeekdays" | "repeatMonthly" | "repeatUntil" | "repeatCount">;

/** The rule kept in a series row; the CHECKs guarantee the shape. */
export function seriesRule(row: RuleColumns): TaskSeriesRule {
  if (row.repeatMode === "calendar" && row.startDay !== null) {
    return {
      mode: "calendar", startDay: row.startDay,
      rule: {
        frequency: row.repeatFrequency, interval: row.repeatInterval,
        weekdays: row.repeatWeekdays === null ? null : maskToWeekdays(row.repeatWeekdays),
        monthlyMode: row.repeatMonthly, until: row.repeatUntil, count: row.repeatCount,
      },
    };
  }
  const frequency = completionFrequencies.find((value) => value === row.repeatFrequency);
  if (!frequency) throw new Error("Unexpected repeat of a task series");
  return { mode: "completion", frequency, interval: row.repeatInterval };
}

/** The columns of a repeat; `startDay` is the first day of a calendar rule. */
export function ruleColumns(repeat: TaskRepeat, startDay: string): RuleColumns {
  if (repeat.mode === "completion") {
    return {
      repeatMode: "completion", startDay: null, repeatFrequency: repeat.frequency, repeatInterval: repeat.interval,
      repeatWeekdays: null, repeatMonthly: null, repeatUntil: null, repeatCount: null,
    };
  }
  const { rule } = repeat;
  return {
    repeatMode: "calendar", startDay, repeatFrequency: rule.frequency, repeatInterval: rule.interval,
    repeatWeekdays: rule.weekdays && weekdaysToMask(rule.weekdays), repeatMonthly: rule.monthlyMode,
    repeatUntil: rule.until, repeatCount: rule.count,
  };
}

/** The task joined or left a series between reading and locking it. */
class SeriesMoved extends Error {}

/** Runs `operation` on the locked task and its series; starts over when the task changed series in between. */
export async function withLockedTask<T>(
  userId: string, id: string, operation: (tx: AppTransaction, task: TaskRecord, series: SeriesRow | null) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await asUser(userId, async (tx) => {
        const [seen] = await tx.select({ seriesId: tasks.seriesId }).from(tasks).where(eq(tasks.id, id));
        if (!seen) throw new TaskAccessError();
        const [series = null] = seen.seriesId === null ? []
          : await tx.select().from(taskSeries).where(eq(taskSeries.id, seen.seriesId)).for("update");
        const [task] = await tx.select().from(tasks).where(eq(tasks.id, id)).for("update");
        if (!task) throw new TaskAccessError();
        if (task.seriesId !== (series?.id ?? null)) throw new SeriesMoved();
        return operation(tx, task, series);
      });
    } catch (error) {
      if (!(error instanceof SeriesMoved) || attempt >= 5) throw error;
    }
  }
}

export function databaseError(error: unknown): DatabaseError | null {
  const cause = error instanceof DrizzleQueryError ? error.cause : error;
  return cause instanceof DatabaseError ? cause : null;
}

export const isAssigneeViolation = (error: unknown) => {
  const cause = databaseError(error);
  return cause?.code === "23514" && cause.constraint === "task_assignee_active_household_member";
};

/** The saved order of turns, with those who have left; empty when the series has one person or none. */
export async function readTurns(tx: AppTransaction, seriesId: string): Promise<TurnPerson[]> {
  const { rows } = await tx.execute<TurnPerson>(sql`
    select user_id as "userId", name, is_active as active from public.read_task_series_people(${seriesId})`);
  return rows;
}

export async function saveTurns(tx: AppTransaction, seriesId: string, userIds: readonly string[]) {
  await tx.delete(taskSeriesPeople).where(eq(taskSeriesPeople.seriesId, seriesId));
  if (userIds.length > 0) await tx.insert(taskSeriesPeople).values(userIds.map((userId, position) => ({ seriesId, userId, position })));
}

/**
 * Who gets the occurrence after `task`: with turns the next person, otherwise the same one.
 * The time, the note and the steps are copied by the database (triggers `task_details` and `task_steps_continue`).
 */
async function nextAssignee(tx: AppTransaction, series: SeriesRow, task: TaskRecord) {
  const queue = await readTurns(tx, series.id);
  return queue.length > 0 ? nextTurn(queue, task.assignedUserId) : task.assignedUserId;
}

/** After `task` was completed: its next occurrence, or the end of the series when the rule has no further day. */
export async function continueSeries(
  tx: AppTransaction, userId: string, series: SeriesRow, task: TaskRecord, doneOn: string, today = doneOn,
) {
  const rule = seriesRule(series);
  const next = dayAfterCompletion(rule, task, doneOn, today);
  if (next === null) {
    await tx.update(taskSeries).set({ endedAt: sql`now()` }).where(eq(taskSeries.id, series.id));
    return;
  }
  const insert = (target: AppTransaction, assignedUserId: string | null) => target.insert(tasks).values({
    taskListId: task.taskListId, title: task.title, plannedFor: next, assignedUserId, createdByUserId: userId,
    seriesId: series.id, seriesDay: rule.mode === "calendar" ? next : null, previousTaskId: task.id,
  });
  // Someone may have left the household, also a moment ago, and completing must still work. With turns the order read again
  // already passes over them; the single person of a task is simply gone.
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const assignee = await nextAssignee(tx, series, task);
    try {
      return void await tx.transaction((savepoint) => insert(savepoint, assignee));
    } catch (error) {
      if (!isAssigneeViolation(error)) throw error;
    }
  }
  await insert(tx, null);
}

/**
 * Makes room for a completed occurrence to be open again: takes away the next one, if nobody touched it since it was
 * created. Otherwise the series has gone on and the completion stays (`TaskReopenError`).
 */
export async function rewindSeries(tx: AppTransaction, series: SeriesRow, task: TaskRecord) {
  const later = await tx.select({
    id: tasks.id, status: tasks.status, plannedFor: tasks.plannedFor, previousTaskId: tasks.previousTaskId,
    untouched: sql<boolean>`${tasks.updatedAt} = ${tasks.createdAt}`,
  }).from(tasks).where(and(
    eq(tasks.seriesId, series.id), ne(tasks.id, task.id),
    or(ne(tasks.status, "DONE"), sql`${tasks.completedAt} > (select done.completed_at from public.tasks done where done.id = ${task.id})`),
  ));
  if (later.length > 0) {
    const [next] = later;
    const open = later.find(({ status }) => status !== "DONE");
    if (later.length > 1 || !open || next.previousTaskId !== task.id) throw new TaskReopenError("newer", open?.plannedFor ?? null);
    if (!next.untouched) throw new TaskReopenError("changed", next.plannedFor);
    await tx.delete(tasks).where(eq(tasks.id, next.id));
  }
  await tx.update(taskSeries).set({ endedAt: null }).where(eq(taskSeries.id, series.id));
}

/** "Pomiń tym razem": the open occurrence moves to the next day with its steps to do again and the same person; after the last one the series ends without it. */
export async function skipOccurrence(tx: AppTransaction, series: SeriesRow, task: TaskRecord, today: string): Promise<"skipped" | "ended"> {
  const rule = seriesRule(series);
  const next = dayAfterSkip(rule, task, today);
  if (next !== null) {
    await tx.update(tasks).set({ plannedFor: next, seriesDay: rule.mode === "calendar" ? next : null, updatedAt: sql`now()` })
      .where(eq(tasks.id, task.id));
    await tx.update(taskSteps).set({ done: false }).where(eq(taskSteps.taskId, task.id));
    return "skipped";
  }
  await tx.delete(tasks).where(eq(tasks.id, task.id));
  const [history] = await tx.select({ id: tasks.id }).from(tasks).where(eq(tasks.seriesId, series.id)).limit(1);
  if (history) await tx.update(taskSeries).set({ endedAt: sql`now()` }).where(eq(taskSeries.id, series.id));
  else await tx.delete(taskSeries).where(eq(taskSeries.id, series.id));
  return "ended";
}

/** "Całe powtarzanie": the open occurrence and the rule go; completed ones stay as ordinary tasks (the foreign key). */
export async function removeSeries(tx: AppTransaction, series: SeriesRow) {
  await tx.delete(tasks).where(and(eq(tasks.seriesId, series.id), ne(tasks.status, "DONE")));
  await tx.delete(taskSeries).where(eq(taskSeries.id, series.id));
}

/**
 * An app version from before recurring tasks (a rolled back deployment) completes an occurrence without creating the
 * next one. This version finds such a series on its next read and continues it from that completion.
 */
export async function resumeInterruptedSeries(userId: string, lists: ReturnType<typeof or>, today = todayInWarsaw()) {
  const hasOpenTask = (tx: AppTransaction) => tx.select({ id: tasks.id }).from(tasks)
    .where(and(eq(tasks.seriesId, taskSeries.id), ne(tasks.status, "DONE")));
  const interrupted = await asUser(userId, (tx) => tx.select({ id: taskSeries.id }).from(taskSeries)
    .innerJoin(taskLists, eq(taskSeries.taskListId, taskLists.id))
    .where(and(lists, isNull(taskSeries.endedAt), notExists(hasOpenTask(tx)))));
  for (const { id } of interrupted) {
    await asUser(userId, async (tx) => {
      const [series] = await tx.select().from(taskSeries).where(eq(taskSeries.id, id)).for("update");
      if (!series || series.endedAt !== null || (await hasOpenTaskIn(tx, id))) return;
      const [last] = await tx.select().from(tasks)
        .where(and(eq(tasks.seriesId, id), isNotNull(tasks.completedAt))).orderBy(desc(tasks.completedAt)).limit(1);
      if (!last?.completedAt) await tx.delete(taskSeries).where(eq(taskSeries.id, id));
      else await continueSeries(tx, userId, series, last, todayInWarsaw(last.completedAt), today);
    });
  }
}

async function hasOpenTaskIn(tx: AppTransaction, seriesId: string) {
  const rows = await tx.select({ id: tasks.id }).from(tasks)
    .where(and(eq(tasks.seriesId, seriesId), ne(tasks.status, "DONE"))).limit(1);
  return rows.length > 0;
}
