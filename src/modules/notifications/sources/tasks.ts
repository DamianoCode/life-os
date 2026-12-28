import { addDays } from "../../../lib/iso-day";
import { todayInWarsaw, warsawInstant } from "../../../lib/warsaw-date";
import { listAssignedTasks, listTimedTasks, type TaskNotice } from "../../tasks/notices";
import type { Message } from "../message";
import { afterQuiet } from "../quiet";
import { reminderLead } from "../reminder";
import type { NoticeSource } from "./source";
import { reminderWindow, whenText } from "./when";

/** Zadania with the task open; the page finds it by `zadanie`. */
export function taskPath({ id, householdId }: Pick<TaskNotice, "id" | "householdId">): string {
  const params = new URLSearchParams(householdId ? { dom: householdId } : {});
  params.set("zadanie", id);
  return `/zadania?${params}`;
}

const message = (task: TaskNotice, title: string, body: string): Message =>
  ({ title, body, path: taskPath(task), task: { id: task.id, day: task.plannedFor } });

/** A task with a time: at that time, or as long before it as the task says. */
export const taskReminders: NoticeSource = {
  kind: "task",
  timed: true,
  async find({ userId, now }) {
    const today = todayInWarsaw(now);
    // From yesterday (a reminder from before midnight) to the day after tomorrow (the longest lead is a day).
    const tasks = await listTimedTasks(userId, addDays(today, -1), addDays(today, 2));
    return tasks.flatMap((task) => {
      const lead = reminderLead("task", task.reminderMinutes);
      if (lead === null || !task.plannedFor || !task.plannedTime) return [];
      const window = reminderWindow(warsawInstant(task.plannedFor, task.plannedTime), lead);
      if (task.scheduledAt && window.due < task.scheduledAt) return [];
      return [{
        key: `task:${task.id}:${window.due.toISOString()}`, ...window,
        message: () => message(task, task.title, whenText(task.plannedFor!, task.plannedTime, now)),
      }];
    });
  },
};

/** Time to take a slip back: a wrong person, "Ukończ" pressed by mistake. */
const settleMs = 60_000;
const assignedLateMs = 24 * 60 * 60_000;

/** Someone else gave the person a task, or completed one and passed the turn to them. */
export const assignedTasks: NoticeSource = {
  kind: "assigned",
  timed: false,
  async find({ userId, now, settings }) {
    const tasks = await listAssignedTasks(userId, new Date(now.getTime() - 2 * assignedLateMs));
    return tasks.flatMap((task) => {
      if (!task.assignedAt) return [];
      const due = afterQuiet(new Date(task.assignedAt.getTime() + settleMs), settings.quiet);
      return [{
        key: `assigned:${task.id}:${task.assignedAt.toISOString()}`, due, expires: new Date(due.getTime() + assignedLateMs),
        message: () => message(task, task.turn ? "Twoja kolej" : "Nowe zadanie dla Ciebie",
          task.plannedFor ? `${task.title}\n${whenText(task.plannedFor, task.plannedTime, now)}` : task.title),
      }];
    });
  },
};
