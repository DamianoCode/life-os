import { and, asc, between, count, desc, eq, inArray, ne, or, sql } from "drizzle-orm";
import { asUser, type AppTransaction } from "../../db/database";
import { taskLists, taskSeries, tasks } from "../../db/task-schema";
import { todayInWarsaw } from "../../lib/warsaw-date";
import { repeatLimits } from "../calendar/recurrence";
import {
  TaskAccessError, TaskAssigneeError, TaskConflictError, TaskNoteConflictError, TaskRepeatEndError, TaskTimeError, TaskTurnsError,
} from "./errors";
import { firstDay, repeatFrom, repeatToken, type TaskRepeat } from "./repeat";
import { turnsFrom, whoToken, type TurnPerson } from "./rotation";
import {
  continueSeries, databaseError, isAssigneeViolation, readTurns, removeSeries, resumeInterruptedSeries, rewindSeries, ruleColumns,
  saveTurns, seriesRule, skipOccurrence, withLockedTask,
} from "./series";
import { insertSteps } from "./steps";
import type { DeleteTask, NewTask, SkipTask, TaskStatus, UpdateTask } from "./validation";

export * from "./errors";
export { addSteps, changeStep } from "./steps";
export { handOverTask, moveTask } from "./replan";

export type TaskStep = { id: string; title: string; done: boolean };

export function rethrowTaskWriteError(error: unknown): never {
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
    /** `HH:MM` */
    plannedTime: sql<string | null>`to_char(${tasks.plannedTime}, 'HH24:MI')`,
    reminderMinutes: tasks.reminderMinutes,
    note: tasks.note,
    steps: sql<TaskStep[]>`(select coalesce(json_agg(json_build_object('id', step.id, 'title', step.title, 'done', step.done)
      order by step.position), '[]') from public.task_steps step where step.task_id = ${tasks.id})`,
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
    /** The saved order of turns of an open occurrence, with those who have left. */
    queue: sql<TurnPerson[] | null>`turns.queue`,
  })
    .from(tasks)
    .innerJoin(taskLists, eq(tasks.taskListId, taskLists.id))
    .leftJoin(taskSeries, eq(tasks.seriesId, taskSeries.id))
    .leftJoin(sql`lateral public.read_task_assignee(${tasks.id}) as assignee`, sql`true`)
    .leftJoin(sql`lateral public.read_task_series_last_completion(
      case when ${tasks.status} <> 'DONE' then ${tasks.seriesId} end) as last_done`, sql`true`)
    .leftJoin(sql`lateral (select json_agg(json_build_object('userId', person.user_id, 'name', person.name, 'active', person.is_active)
      order by person.queue_position) as queue from public.read_task_series_people(
      case when ${tasks.status} <> 'DONE' then ${tasks.seriesId} end) as person) as turns`, sql`true`);
}

type SelectedTask = Awaited<ReturnType<typeof selectTasks>>[number];

/**
 * A task with its repeat (`series`, `null` for an ordinary one) and its `turns`: the active people from the one whose turn
 * it is, who is then also the assignee; empty without "na zmianę".
 */
function withSeries({ seriesColumns: columns, queue, ...task }: SelectedTask) {
  const turns = turnsFrom(queue ?? [], task.assignedUserId).map(({ userId, name }) => ({ userId, name }));
  const now = turns.length > 0 ? { assignedUserId: turns[0].userId, assigneeName: turns[0].name, assigneeIsActive: true } : {};
  return { ...task, ...now, turns, series: columns && seriesRule(columns) };
}

/**
 * Tasks in display order: open before done, then by planned day (undated last), within a day those with a time first and by
 * that time, then newest first, and by id when two tasks share a creation time, so the order is total. The calendar and the Pulpit keep it.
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
    .orderBy(sql`(${tasks.status} = 'DONE')`, asc(tasks.plannedFor), asc(tasks.plannedTime), desc(tasks.createdAt), asc(tasks.id)));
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

/** One task the person sees, done ones too, for a link that leads to it; `null` when it is gone or not theirs to see. */
export async function findTask(userId: string, householdId: string | undefined, id: string) {
  if (!uuidPattern.test(id)) return null;
  const [row] = await asUser(userId, (tx) => selectTasks(tx).where(and(visibleLists(userId, householdId), eq(tasks.id, id))));
  return row ? withSeries(row) : null;
}

const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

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

/** What was completed on the days from `from` to `to` (Warsaw), newest first. */
export async function listTasksDoneBetween(userId: string, householdId: string | undefined, from: string, to: string): Promise<{ id: string; title: string }[]> {
  return asUser(userId, (tx) => tx.select({ id: tasks.id, title: tasks.title }).from(tasks)
    .innerJoin(taskLists, eq(tasks.taskListId, taskLists.id))
    .where(and(
      visibleLists(userId, householdId), eq(tasks.status, "DONE"),
      sql`${tasks.completedAt} >= (${from}::date)::timestamp at time zone 'Europe/Warsaw'`,
      sql`${tasks.completedAt} < (${to}::date + 1)::timestamp at time zone 'Europe/Warsaw'`,
    )).orderBy(desc(tasks.completedAt), asc(tasks.id)), { accessMode: "read only" });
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

/** Turns need a repeat and at least two people. */
function checkTurns(turns: readonly string[], repeats: boolean) {
  if (!repeats) throw new TaskTurnsError("repeat");
  if (turns.length < 2) throw new TaskTurnsError("people");
}

/** A repeating task without a day starts today; a calendar rule starts on its first day from the one given. */
export function addTask(userId: string, input: NewTask, today = todayInWarsaw()) {
  return asUser(userId, (tx) => addTaskInTx(tx, userId, input, today)).catch(rethrowTaskWriteError);
}

/** `addTask` inside the caller's transaction (which set the user); its caller passes failures through `rethrowTaskWriteError`. */
export async function addTaskInTx(tx: AppTransaction, userId: string, input: NewTask, today = todayInWarsaw()) {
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
  if (input.plannedTime && !plannedFor) throw new TaskTimeError();
  const turns = shared ? distinct(input.turns) : undefined;
  if (turns) checkTurns(turns, repeat !== null);
  const seriesId = repeat && plannedFor ? await createSeries(tx, userId, list.id, repeat, plannedFor) : null;
  if (turns && seriesId) await saveTurns(tx, seriesId, turns);
  const [task] = await tx.insert(tasks).values({
    taskListId: list.id, title: input.title, plannedFor, plannedTime: input.plannedTime, reminderMinutes: input.reminder, note: input.note,
    assignedUserId: turns?.[0] ?? (shared ? input.assignedUserId : null),
    createdByUserId: userId, seriesId, seriesDay: repeat?.mode === "calendar" ? plannedFor : null,
  }).returning({ id: tasks.id });
  await insertSteps(tx, task.id, input.steps ?? []);
  return task.id;
}

const distinct = (userIds: readonly string[] | undefined) => userIds && [...new Set(userIds)];

/**
 * Title, time, note, people and repeat hold from this occurrence on: the next one copies them. A new day alone moves only
 * this occurrence. The `seen…` fields are what the form was opened with: a field left alone never overwrites what someone
 * else has changed since, and two different changes of the repeat, the note or the people are a conflict.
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
    const change: Partial<typeof tasks.$inferInsert> = {};
    if (input.title !== input.seenTitle) change.title = input.title;
    const savedTime = task.plannedTime?.slice(0, 5) ?? null;
    if (input.plannedTime !== undefined && input.plannedTime !== (input.seenTime === undefined ? savedTime : input.seenTime)) {
      change.plannedTime = input.plannedTime;
    }
    if (input.reminder !== undefined && input.reminder !== input.seenReminder) change.reminderMinutes = input.reminder;
    if (input.note !== undefined && input.note !== (input.seenNote === undefined ? task.note : input.seenNote)) {
      if (input.seenNote !== undefined && input.seenNote !== task.note && input.note !== task.note) throw new TaskNoteConflictError(task.note);
      change.note = input.note;
    }

    // A completed occurrence has the person who had the turn; the order belongs to the open one.
    const queue = series && !done ? await readTurns(tx, series.id) : [];
    const savedTurns = turnsFrom(queue, task.assignedUserId).map(({ userId: person }) => person);
    const savedWho = whoToken(savedTurns, task.assignedUserId);
    const turns = distinct(input.turns);
    const who = turns || input.assignedUserId !== undefined ? whoToken(turns ?? [], input.assignedUserId ?? null) : savedWho;
    const seenWho = input.seenWho ?? savedWho;
    const whoChanged = who !== seenWho && who !== savedWho;
    if (whoChanged && seenWho !== savedWho) throw new TaskConflictError();
    if (whoChanged) {
      if (turns) checkTurns(turns, repeat !== null && !done);
      change.assignedUserId = turns ? turns[0] : input.assignedUserId;
    } else if (repeatChanged && !repeat && savedTurns.length > 0) {
      // The order goes with the repeat; the task stays with the person whose turn it is.
      change.assignedUserId = savedTurns[0];
    }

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
    if (change.plannedTime && (change.plannedFor === undefined ? task.plannedFor : change.plannedFor) === null) throw new TaskTimeError();
    const seriesId = change.seriesId === undefined ? series?.id : change.seriesId;
    if (whoChanged && seriesId && !done) await saveTurns(tx, seriesId, turns ?? []);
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

/**
 * Deletes a task for good; `scope: "series"` stops the whole repeat and keeps its completed occurrences. With `seenDay` an
 * open task planned otherwise by now, or completed, stays: a conflict.
 */
export async function deleteTask(userId: string, input: DeleteTask) {
  return withLockedTask(userId, input.id, async (tx, task, series) => {
    if (input.seenDay !== undefined && (task.status === "DONE" || input.seenDay !== task.plannedFor)) throw new TaskConflictError();
    if (input.scope === "series" && series) return removeSeries(tx, series);
    // Without the question answered (a page from before the task began to repeat) nothing of a live series is deleted.
    if (series && task.status !== "DONE") throw new TaskConflictError();
    await tx.delete(tasks).where(eq(tasks.id, task.id));
  });
}

/**
 * Completing an occurrence creates the next one, restoring it takes the next one back; repeating either does nothing.
 * `seenDay`: the day the person saw (in a notification). Another one means it was moved or skipped since: a conflict.
 */
export async function setTaskStatus(userId: string, input: TaskStatus & { seenDay?: string | null }, today = todayInWarsaw()) {
  return withLockedTask(userId, input.id, async (tx, task, series) => {
    const completing = input.status === "DONE";
    if (completing === (task.status === "DONE")) return;
    if (input.seenDay !== undefined && input.seenDay !== task.plannedFor) throw new TaskConflictError();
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
