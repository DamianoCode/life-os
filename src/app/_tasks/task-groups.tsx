import { groupTasks, type TaskGroupId } from "@/modules/tasks/grouping";
import type { Person } from "@/app/person";
import { taskCount, taskDateLabel } from "./task-dates";
import { TaskRow, type TaskRowData } from "./task-row";

/** Groups whose heading already names the day, so rows there do not repeat it. */
const headingNamesDay = new Set<TaskGroupId>(["today", "tomorrow"]);

export function TaskRows({ rows, today, people, markShared, group }: {
  rows: readonly TaskRowData[];
  today: string;
  people: readonly Person[];
  markShared: boolean;
  group?: TaskGroupId;
}) {
  return (
    <ul className="task-list">
      {rows.map((task) => (
        <TaskRow key={task.id} task={task} people={people} shared={markShared && task.householdId !== null}
          overdue={task.status !== "DONE" && task.plannedFor !== null && task.plannedFor < today}
          date={task.plannedFor && !(group && headingNamesDay.has(group)) ? taskDateLabel(task.plannedFor, today) : undefined} />
      ))}
    </ul>
  );
}

/**
 * The full task list in agenda sections (Zaległe … Ukończone), each with its own heading.
 * Empty sections are left out; finished tasks sit folded at the end with their count.
 */
export function TaskGroups({ rows, today, people, markShared, empty }: {
  rows: readonly TaskRowData[];
  /** Household calendar day, ISO `YYYY-MM-DD`. */
  today: string;
  people: readonly Person[];
  /** Show a "Wspólne" marker on shared tasks (views mixing private and shared ones). */
  markShared: boolean;
  empty: string;
}) {
  const groups = groupTasks(rows, today);
  if (groups.length === 0) return <p className="task-empty">{empty}</p>;
  const open = groups.filter(({ id }) => id !== "done");
  const done = groups.find(({ id }) => id === "done");

  return (
    <>
      {open.length === 0 && <p className="task-empty">Wszystko zrobione. Nowe zadania pojawią się tutaj.</p>}
      {open.map((group) => (
        <section key={group.id} className="task-group" data-group={group.id} aria-labelledby={`task-group-${group.id}`}>
          <div className="task-group-heading">
            <h2 id={`task-group-${group.id}`}>{group.label}</h2>
            <span>{taskCount(group.tasks.length)}</span>
          </div>
          <TaskRows rows={group.tasks} today={today} people={people} markShared={markShared} group={group.id} />
        </section>
      ))}
      {done && (
        <details className="task-group task-group-done" data-group="done">
          <summary className="task-group-heading">
            <h2>{done.label}</h2>
            <span>{taskCount(done.tasks.length)}</span>
            <svg className="icon task-row-chevron" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"
              fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
          </summary>
          <TaskRows rows={done.tasks} today={today} people={people} markShared={markShared} group="done" />
        </details>
      )}
    </>
  );
}
