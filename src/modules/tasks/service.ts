import { and, asc, between, count, desc, DrizzleQueryError, eq, exists, inArray, ne, or, sql } from "drizzle-orm";
import { DatabaseError } from "pg";
import { asUser, type AppTransaction } from "../../db/database";
import { taskLists, tasks } from "../../db/task-schema";
import type { DeleteTask, NewTask, TaskStatus, UpdateTask } from "./validation";

export class TaskAccessError extends Error {}
export class TaskAssigneeError extends Error {}

function rethrowTaskWriteError(error: unknown): never {
  const cause = error instanceof DrizzleQueryError ? error.cause : error;
  if (cause instanceof DatabaseError) {
    if (cause.code === "23514" && cause.constraint === "task_assignee_active_household_member") {
      throw new TaskAssigneeError();
    }
    if (cause.code === "42501") throw new TaskAccessError();
  }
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
  })
    .from(tasks)
    .innerJoin(taskLists, eq(tasks.taskListId, taskLists.id))
    .leftJoin(sql`lateral public.read_task_assignee(${tasks.id}) as assignee`, sql`true`);
}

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
  return asUser(userId, (tx) => selectTasks(tx)
    .where(and(
      visibleLists(userId, householdId),
      range && between(tasks.plannedFor, range.from, range.to),
      openOnly ? ne(tasks.status, "DONE") : undefined,
    ))
    .orderBy(sql`(${tasks.status} = 'DONE')`, asc(tasks.plannedFor), desc(tasks.createdAt), asc(tasks.id)));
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
    return { rows, total };
  });
}

export async function addTask(userId: string, input: NewTask) {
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
    const [task] = await tx.insert(tasks).values({
      taskListId: list.id, title: input.title, plannedFor: input.plannedFor,
      assignedUserId: shared ? input.assignedUserId : null,
      createdByUserId: userId,
    }).returning({ id: tasks.id });
    return task.id;
  }).catch(rethrowTaskWriteError);
}

export async function updateTask(userId: string, input: UpdateTask) {
  return asUser(userId, async (tx) => {
    const [updated] = await tx.update(tasks).set({
      title: input.title,
      plannedFor: input.plannedFor,
      assignedUserId: input.assignedUserId,
      updatedAt: sql`now()`,
    }).where(eq(tasks.id, input.id)).returning({ id: tasks.id });

    if (!updated) throw new TaskAccessError();
  }).catch(rethrowTaskWriteError);
}

export async function deleteTask(userId: string, input: DeleteTask) {
  return asUser(userId, async (tx) => {
    const [deleted] = await tx.delete(tasks).where(eq(tasks.id, input.id)).returning({ id: tasks.id });
    if (!deleted) throw new TaskAccessError();
  });
}

export async function setTaskStatus(userId: string, input: TaskStatus) {
  return asUser(userId, async (tx) => {
    const accessibleList = tx.select({ id: taskLists.id }).from(taskLists).where(and(
      eq(taskLists.id, tasks.taskListId),
      or(eq(taskLists.ownerUserId, userId), memberOf(taskLists.householdId)),
    ));
    const [updated] = await tx.update(tasks).set({
      status: input.status,
      completedAt: input.status === "DONE" ? sql`coalesce(${tasks.completedAt}, now())` : null,
      updatedAt: sql`now()`,
    }).where(and(eq(tasks.id, input.id), exists(accessibleList))).returning({ id: tasks.id });

    if (!updated) throw new TaskAccessError();
  });
}

export type TaskRow = Awaited<ReturnType<typeof listTasks>>[number];
