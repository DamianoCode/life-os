/**
 * One decision about an open task at a time: another day, another person. Unlike the edit form they say only what changes and
 * what the person saw, so a repeated request changes nothing again and a different decision made meanwhile is a conflict.
 */
import { eq, sql } from "drizzle-orm";
import { tasks } from "../../db/task-schema";
import { TaskAssigneeError, TaskConflictError } from "./errors";
import { turnsFrom } from "./rotation";
import { readTurns, withLockedTask } from "./series";
import { rethrowTaskWriteError } from "./service";
import type { HandOverTask, MoveTask } from "./validation";

/** Moves only this occurrence of a repeating task; its time, if any, stays. */
export function moveTask(userId: string, { id, day, seenDay }: MoveTask): Promise<void> {
  return withLockedTask(userId, id, async (tx, task) => {
    if (task.status === "DONE") throw new TaskConflictError();
    if (task.plannedFor === day) return;
    if (task.plannedFor !== seenDay) throw new TaskConflictError();
    await tx.update(tasks).set({ plannedFor: day, updatedAt: sql`now()` }).where(eq(tasks.id, id));
  });
}

/** Gives a shared task to a member. With "na zmianę" it passes the turn, within those who take turns; the order stays. */
export function handOverTask(userId: string, { id, person, seenPerson }: HandOverTask): Promise<void> {
  return withLockedTask(userId, id, async (tx, task, series) => {
    if (task.status === "DONE") throw new TaskConflictError();
    const turns = series ? turnsFrom(await readTurns(tx, series.id), task.assignedUserId) : [];
    const now = turns[0]?.userId ?? task.assignedUserId;
    if (now === person) return;
    if (now !== seenPerson) throw new TaskConflictError();
    if (turns.length > 0 && !turns.some(({ userId: member }) => member === person)) throw new TaskAssigneeError();
    await tx.update(tasks).set({ assignedUserId: person, updatedAt: sql`now()` }).where(eq(tasks.id, id));
  }).catch(rethrowTaskWriteError);
}
