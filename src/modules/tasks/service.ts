import { and, asc, desc, eq, exists, or, sql } from "drizzle-orm";
import { db } from "../../db/database";
import { taskLists, tasks } from "../../db/task-schema";
import type { NewTask, TaskStatus } from "./validation";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export class TaskAccessError extends Error {}

async function asUser<T>(userId: string, operation: (tx: Transaction) => Promise<T>) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('life_os.user_id', ${userId}, true)`);
    return operation(tx);
  });
}

function memberOf(householdId: string | typeof taskLists.householdId) {
  return sql<boolean>`public.is_household_member(${householdId})`;
}

export async function listTasks(userId: string, householdId?: string) {
  return asUser(userId, (tx) => {
    const personal = eq(taskLists.ownerUserId, userId);
    const shared = householdId && and(eq(taskLists.householdId, householdId), memberOf(taskLists.householdId));
    return tx.select({
      id: tasks.id,
      title: tasks.title,
      status: tasks.status,
      plannedFor: tasks.plannedFor,
      householdId: taskLists.householdId,
    })
      .from(tasks)
      .innerJoin(taskLists, eq(tasks.taskListId, taskLists.id))
      .where(shared ? or(personal, shared) : personal)
      .orderBy(sql`(${tasks.status} = 'DONE')`, asc(tasks.plannedFor), desc(tasks.createdAt), asc(tasks.id));
  });
}

export async function addTask(userId: string, input: NewTask) {
  return asUser(userId, async (tx) => {
    const shared = input.scope === "household";
    if (shared) {
      const result = await tx.execute<{ allowed: boolean }>(sql`select ${memberOf(input.householdId)} as allowed`);
      if (!result.rows[0]?.allowed) throw new TaskAccessError();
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
      taskListId: list.id, title: input.title, plannedFor: input.plannedFor, createdByUserId: userId,
    }).returning({ id: tasks.id });
    return task.id;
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
