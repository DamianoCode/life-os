/** What notifications read about tasks, as the person they are for (RLS): every list they see, in every household. */
import { and, asc, between, eq, isNotNull, lte, ne, sql, type SQL } from "drizzle-orm";
import { asUser } from "../../db/database";
import { taskLists, tasks } from "../../db/task-schema";
import { turnsFrom, type TurnPerson } from "./rotation";

export type TaskNotice = {
  id: string; title: string; householdId: string | null;
  /** ISO day and `HH:MM`. */
  plannedFor: string | null; plannedTime: string | null;
  reminderMinutes: number | null; scheduledAt: Date | null;
  assignedAt: Date | null; assignedByUserId: string | null;
  /** The person goes by turns, and it is theirs now. */
  turn: boolean;
};

/**
 * Open tasks that are this person's to do: their private ones, and shared ones given to them or to nobody. A task left
 * with someone who is no longer a member counts as nobody's; with turns it is the next active person's.
 */
async function myOpenTasks(userId: string, which: SQL | undefined): Promise<TaskNotice[]> {
  const rows = await asUser(userId, (tx) => tx.select({
    id: tasks.id, title: tasks.title, householdId: taskLists.householdId, plannedFor: tasks.plannedFor,
    plannedTime: sql<string | null>`to_char(${tasks.plannedTime}, 'HH24:MI')`,
    reminderMinutes: tasks.reminderMinutes, scheduledAt: tasks.scheduledAt,
    assignedUserId: tasks.assignedUserId, assignedAt: tasks.assignedAt, assignedByUserId: tasks.assignedByUserId,
    assigneeIsActive: sql<boolean>`coalesce(assignee.is_active, false)`,
    queue: sql<TurnPerson[] | null>`(select json_agg(json_build_object('userId', person.user_id, 'name', person.name, 'active', person.is_active)
      order by person.queue_position) from public.read_task_series_people(${tasks.seriesId}) as person)`,
  }).from(tasks)
    .innerJoin(taskLists, eq(tasks.taskListId, taskLists.id))
    .leftJoin(sql`lateral public.read_task_assignee(${tasks.id}) as assignee`, sql`true`)
    .where(and(ne(tasks.status, "DONE"), which))
    .orderBy(asc(tasks.plannedFor), asc(tasks.plannedTime), asc(tasks.createdAt), asc(tasks.id)), { accessMode: "read only" });
  return rows.flatMap(({ assignedUserId, assigneeIsActive, queue, ...task }) => {
    const [now] = turnsFrom(queue ?? [], assignedUserId);
    const person = now?.userId ?? (assigneeIsActive ? assignedUserId : null);
    return person === null || person === userId ? [{ ...task, turn: now?.userId === userId }] : [];
  });
}

/** With a time, planned between two days. */
export const listTimedTasks = (userId: string, from: string, to: string) =>
  myOpenTasks(userId, and(isNotNull(tasks.plannedTime), between(tasks.plannedFor, from, to)));

/** Planned for `today` or earlier. */
export const listDueTasks = (userId: string, today: string) => myOpenTasks(userId, lte(tasks.plannedFor, today));

/** Given to the person by someone else since `since`. */
export const listAssignedTasks = (userId: string, since: Date) => myOpenTasks(userId, and(
  eq(tasks.assignedUserId, userId), ne(tasks.assignedByUserId, userId), sql`${tasks.assignedAt} >= ${since.toISOString()}`,
));
