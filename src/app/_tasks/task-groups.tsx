import Link from "next/link";
import { groupTasks, taskGroupLabels, type TaskGroupId } from "@/modules/tasks/grouping";
import { timeInWarsaw } from "@/lib/warsaw-date";
import type { Person } from "@/app/person";
import { taskCount, taskDateLabel } from "./task-dates";
import { TaskRow, type TaskRowData } from "./task-row";

/** Groups whose heading already names the day, so rows there do not repeat it. */
const headingNamesDay = new Set<TaskGroupId>(["today", "tomorrow"]);

export function TaskRows({ rows, today, people, markShared, group, openId, fitFrom }: {
  rows: readonly TaskRowData[];
  today: string;
  people: readonly Person[];
  markShared: boolean;
  group?: TaskGroupId;
  /** The task a link leads to: unfolded from the start, also without JavaScript. */
  openId?: string;
  /** In a card of the Pulpit: the place of the first row among all rows of the card. */
  fitFrom?: number;
}) {
  const now = timeInWarsaw();
  return (
    <ul className="task-list">
      {rows.map((task, index) => (
        <TaskRow key={task.id} task={task} fitIndex={fitFrom === undefined ? undefined : fitFrom + index} startOpen={task.id === openId} people={people} today={today} shared={markShared && task.householdId !== null}
          overdue={task.status !== "DONE" && task.plannedFor !== null && task.plannedFor < today}
          late={task.status !== "DONE" && task.plannedFor === today && task.plannedTime !== null && task.plannedTime < now}
          date={task.plannedFor && !(group && headingNamesDay.has(group)) ? taskDateLabel(task.plannedFor, today) : undefined} />
      ))}
    </ul>
  );
}

/** What can wait: on a wide screen these stand beside what is due. */
const laterGroups = new Set<TaskGroupId>(["later", "unscheduled"]);

/**
 * The full task list in agenda sections (Zaległe … Ukończone), each with its own heading. A wide screen has two columns, up to
 * the end of this week and the rest, in the same order.
 * Empty sections are left out; finished tasks sit folded at the end with their full count, newest first, a page at a time.
 */
export function TaskGroups({ rows, completed, today, people, markShared, empty, openId }: {
  /** Every open task of the view. */
  rows: readonly TaskRowData[];
  /** Household calendar day, ISO `YYYY-MM-DD`. */
  today: string;
  people: readonly Person[];
  /** Show a "Wspólne" marker on shared tasks (views mixing private and shared ones). */
  markShared: boolean;
  empty: string;
  openId?: string;
  completed: {
    /** The most recently completed ones, out of `total`. */
    rows: readonly TaskRowData[];
    total: number;
    /** Start unfolded, e.g. after "Pokaż starsze". */
    open: boolean;
    olderHref: string;
  };
}) {
  const open = groupTasks(rows, today);
  if (open.length === 0 && completed.total === 0) return <p className="task-empty">{empty}</p>;

  const section = (group: (typeof open)[number]) => (
    <section key={group.id} className="task-group" data-group={group.id} aria-labelledby={`task-group-${group.id}`}>
      <div className="task-group-heading">
        <h2 id={`task-group-${group.id}`}>{group.label}</h2>
        <span>{taskCount(group.tasks.length)}</span>
      </div>
      <TaskRows rows={group.tasks} today={today} people={people} markShared={markShared} group={group.id} openId={openId} />
    </section>
  );
  const due = open.filter(({ id }) => !laterGroups.has(id));
  const later = open.filter(({ id }) => laterGroups.has(id));

  return (
    <div className="task-columns">
      <div>
        {open.length === 0 ? <p className="task-empty">Wszystko zrobione. Nowe zadania pojawią się tutaj.</p>
          : due.length === 0 && <p className="task-empty task-empty-due">Na ten tydzień nic nie zostało.</p>}
        {due.map(section)}
      </div>
      {(later.length > 0 || completed.total > 0) && (
        <div>
          {later.map(section)}
          {completed.total > 0 && (
            <details className="task-group task-group-done" data-group="done" open={completed.open}>
              <summary className="task-group-heading">
                <h2>{taskGroupLabels.done}</h2>
                <span>{taskCount(completed.total)}</span>
                <svg className="icon task-row-chevron" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"
                  fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
              </summary>
              <TaskRows rows={completed.rows} today={today} people={people} markShared={markShared} group="done" />
              {completed.total > completed.rows.length && (
                <p className="task-done-more">
                  <span>Pokazano {completed.rows.length} z {completed.total}</span>
                  <Link className="secondary" href={completed.olderHref} scroll={false}>Pokaż starsze</Link>
                </p>
              )}
            </details>
          )}
        </div>
      )}
    </div>
  );
}
