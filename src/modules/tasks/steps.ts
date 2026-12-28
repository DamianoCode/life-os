/**
 * Steps of a task ("podpunkty") in the database. Every change locks the task (and its series), so it has a definite order
 * with completing it, and marks the task as touched, so an undone completion never throws the change away.
 */
import { and, asc, eq, gt, inArray, max, sql } from "drizzle-orm";
import type { AppTransaction } from "../../db/database";
import { taskSteps, tasks } from "../../db/task-schema";
import { taskLimits } from "./details";
import { TaskDoneError, TaskStepError, TaskStepLimitError } from "./errors";
import { withLockedTask, type TaskRecord } from "./series";
import type { ChangeStep, NewSteps } from "./validation";

export async function insertSteps(tx: AppTransaction, taskId: string, titles: readonly string[], from = 0) {
  if (from + titles.length > taskLimits.steps) throw new TaskStepLimitError(taskLimits.steps - from);
  if (titles.length > 0) await tx.insert(taskSteps).values(titles.map((title, index) => ({ taskId, title, position: from + index })));
}

/** A completed task keeps its steps as they were. */
async function touch(tx: AppTransaction, task: TaskRecord) {
  if (task.status === "DONE") throw new TaskDoneError();
  await tx.update(tasks).set({ updatedAt: sql`now()` }).where(eq(tasks.id, task.id));
}

export async function addSteps(userId: string, input: NewSteps) {
  return withLockedTask(userId, input.taskId, async (tx, task) => {
    await touch(tx, task);
    const [{ last }] = await tx.select({ last: max(taskSteps.position) }).from(taskSteps).where(eq(taskSteps.taskId, task.id));
    await insertSteps(tx, task.id, input.steps, last === null ? 0 : last + 1);
  });
}

/**
 * One change of one step. `title` goes with every operation of the edit view, so a name typed just before pressing an arrow is
 * saved too; it is written only when it differs from `seenTitle`, the name the form was opened with.
 */
export async function changeStep(userId: string, input: ChangeStep) {
  return withLockedTask(userId, input.taskId, async (tx, task) => {
    const [step] = await tx.select().from(taskSteps).where(and(eq(taskSteps.id, input.id), eq(taskSteps.taskId, task.id)));
    if (!step) {
      if (input.op === "delete") return;
      throw new TaskStepError();
    }
    await touch(tx, task);
    if (input.op === "delete") {
      await tx.delete(taskSteps).where(eq(taskSteps.id, step.id));
      await tx.update(taskSteps).set({ position: sql`${taskSteps.position} - 1` })
        .where(and(eq(taskSteps.taskId, task.id), gt(taskSteps.position, step.position)));
      return;
    }
    if (input.op === "done" || input.op === "todo") {
      await tx.update(taskSteps).set({ done: input.op === "done" }).where(eq(taskSteps.id, step.id));
      return;
    }
    if (input.title !== undefined && input.title !== input.seenTitle) {
      await tx.update(taskSteps).set({ title: input.title }).where(eq(taskSteps.id, step.id));
    }
    if (input.op === "rename") return;
    const other = step.position + (input.op === "up" ? -1 : 1);
    const pair = await tx.select({ id: taskSteps.id }).from(taskSteps)
      .where(and(eq(taskSteps.taskId, task.id), inArray(taskSteps.position, [step.position, other]))).orderBy(asc(taskSteps.position));
    if (pair.length < 2) return; // Already first or last.
    await tx.update(taskSteps).set({ position: sql`${step.position + other} - ${taskSteps.position}` })
      .where(inArray(taskSteps.id, pair.map(({ id }) => id)));
  });
}
