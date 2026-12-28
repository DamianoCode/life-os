"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import type { Person } from "@/app/person";
import { PersonBadge } from "@/app/person";
import { taskRepeatLabel } from "@/app/_tasks/repeat-text";
import { CheckIcon, ChevronIcon } from "@/app/_tasks/task-icons";
import { taskDateLabel } from "@/app/_tasks/task-dates";
import { RepeatIcon } from "@/app/icons";
import { decideTaskAction, type TaskDecisionsState } from "@/modules/week-review/actions";
import type { TaskSeriesRule } from "@/modules/tasks/repeat";
import { dayLabel, dayNumber } from "../_meal-plan/plan-text";
import { useOnlineAction } from "../_shopping/use-online-action";
import { reviewOffline, StepBar, type StepContext } from "./review-bar";

export type ReviewTask = {
  id: string; title: string; plannedFor: string | null; plannedTime: string | null; shared: boolean;
  assignedUserId: string | null; assigneeName: string | null; turns: Person[]; series: TaskSeriesRule | null;
};
/** A day a task can go to, with how much is on it. */
export type TargetDay = { day: string; count: number; full: boolean; past: boolean };

type Decisions = { state: TaskDecisionsState; decide: (form: FormData) => void; days: readonly TargetDay[]; people: readonly Person[]; today: string };
const DecisionsContext = createContext<Decisions | null>(null);
const useDecisions = () => useContext(DecisionsContext)!;

/**
 * A step in which tasks are decided about, one tap each and saved at once. One state for the whole step: the answer is said
 * in the bar at the bottom, also when the task has moved to another place on the screen meanwhile.
 */
export function DecisionStep({ context, days, people, today, children }: {
  context: StepContext; days: readonly TargetDay[]; people: readonly Person[]; today: string; children: ReactNode;
}) {
  const [state, decide] = useOnlineAction<TaskDecisionsState>(decideTaskAction, { results: {} },
    ({ results }) => ({ results, error: reviewOffline }));
  return (
    <DecisionsContext value={{ state, decide, days, people, today }}>
      {children}
      <StepBar context={context} message={state} />
    </DecisionsContext>
  );
}

function TaskFields({ task }: { task: ReviewTask }) {
  const result = useDecisions().state.results[task.id];
  return (
    <>
      <input type="hidden" name="id" value={task.id} />
      <input type="hidden" name="title" value={task.title} />
      <input type="hidden" name="seenDay" value={result?.day ?? task.plannedFor ?? ""} />
    </>
  );
}

/** Short enough for seven in a row at 320 px. */
const tileDays = ["pn", "wt", "śr", "czw", "pt", "sob", "nd"];

/** Seven days, one tap: the task goes there. The one it is on is marked, so a slip is corrected by tapping another. */
function DayTiles({ task }: { task: ReviewTask }) {
  const { state, decide, days } = useDecisions();
  const [tapped, setTapped] = useState<{ day: string; before: TaskDecisionsState } | null>(null);
  const waiting = tapped?.before === state ? tapped.day : null;
  const current = waiting ?? state.results[task.id]?.day ?? task.plannedFor;
  return (
    <form action={decide} className="review-days" aria-label={`Dzień dla zadania ${task.title}`}>
      <TaskFields task={task} />
      <input type="hidden" name="op" value="move" />
      {days.map(({ day, count, full, past }, index) => (
        <button key={day} name="day" value={day} disabled={past} aria-pressed={current === day} data-full={full || undefined}
          aria-label={`${dayLabel(day)}, ${count === 0 ? "wolny" : full ? `pełny dzień, na liście ${count}` : `na liście ${count}`}`}
          onClick={() => setTapped({ day, before: state })}>
          <small>{tileDays[index]}</small>
          <span>{dayNumber(day)}</span>
          <span className="review-day-dots" aria-hidden="true">{Array.from({ length: Math.min(count, 5) }, (_, index) => <i key={index} />)}</span>
        </button>
      ))}
    </form>
  );
}

/** Giving away, skipping and deleting: a tap further, because they are rarer. */
function MoreDecisions({ task }: { task: ReviewTask }) {
  const { state, decide, people } = useDecisions();
  const result = state.results[task.id];
  const now = result?.person ?? task.turns[0]?.userId ?? task.assignedUserId;
  const others = (task.turns.length > 0 ? task.turns : people).filter(({ userId }) => userId !== now);
  return (
    <details className="review-more">
      <summary className="quiet">Więcej<span className="sr-only"> o zadaniu {task.title}</span><ChevronIcon /></summary>
      <div className="review-more-body">
        {task.shared && others.length > 0 && (
          <form action={decide} className="review-give" aria-label={`Oddaj zadanie ${task.title}`}>
            <TaskFields task={task} />
            <input type="hidden" name="op" value="give" />
            <input type="hidden" name="seenPerson" value={now ?? ""} />
            <span>Oddaj:</span>
            {others.map(({ userId, name }) => (
              <button key={userId} className="secondary" name="person" value={userId}><PersonBadge people={people} userId={userId} name={name} size="sm" />{name}</button>
            ))}
          </form>
        )}
        {task.series && (
          <form action={decide} aria-label={`Pomiń zadanie ${task.title}`}>
            <TaskFields task={task} />
            <button className="secondary" name="op" value="skip">Pomiń tym razem</button>
          </form>
        )}
        <details className="review-delete">
          <summary className="quiet">Usuń</summary>
          <form action={decide} aria-label={`Potwierdź usunięcie zadania ${task.title}`}>
            <TaskFields task={task} />
            <input type="hidden" name="op" value="delete" />
            {task.series && <input type="hidden" name="series" value="1" />}
            <p>{task.series ? "Usunąć całe powtarzanie? Ukończone zostają." : "Usunąć to zadanie? Tego nie można cofnąć."}</p>
            <button className="danger">Tak, usuń</button>
          </form>
        </details>
      </div>
    </details>
  );
}

function TaskMeta({ task, late = false }: { task: ReviewTask; late?: boolean }) {
  const { state, people, today } = useDecisions();
  const result = state.results[task.id];
  const person = result?.person ? people.find(({ userId }) => userId === result.person)?.name : task.turns[0]?.name ?? task.assigneeName;
  const day = result?.day ?? task.plannedFor;
  const parts = [day && taskDateLabel(day, today), task.plannedTime, task.shared ? person ?? "Wspólne" : null].filter(Boolean);
  return (
    <span className="review-task-meta">
      <span data-late={(late && !result?.day) || undefined}>{parts.join(" · ")}</span>
      {task.series && <span className="task-repeat-label"><RepeatIcon size={14} /><span className="sr-only">Powtarza się: </span>{taskRepeatLabel(task.series)}</span>}
    </span>
  );
}

const ended = { done: "Zrobione", skip: "Pominięte tym razem", delete: "Usunięte" } as const;

function TaskItem({ task, late }: { task: ReviewTask; late: boolean }) {
  const { state, decide } = useDecisions();
  const op = state.results[task.id]?.op;
  if (op === "done" || op === "skip" || op === "delete") {
    return (
      <li className="review-task" data-ended={op}>
        <span className="review-task-check" aria-hidden="true"><CheckIcon size={16} /></span>
        <p className="review-task-title">{task.title}<span className="review-task-meta">{ended[op]}</span></p>
      </li>
    );
  }
  return (
    <li className="review-task" data-moved={op === "move" || undefined}>
      <form action={decide} className="task-toggle-form">
        <TaskFields task={task} />
        <button className="task-toggle" name="op" value="done" aria-label={`Ukończ zadanie ${task.title}`}><span><CheckIcon /></span></button>
      </form>
      <p className="review-task-title">{task.title}<TaskMeta task={task} late={late} /></p>
      <MoreDecisions task={task} />
      <DayTiles task={task} />
    </li>
  );
}

const firstShown = 6;

/**
 * Tasks to place on days. One decided about stays where it was for the rest of the visit, so the list does not jump under
 * the thumb; one that somebody else has dealt with goes with the next refresh.
 */
export function TaskDecisionList({ tasks, late = false, label }: { tasks: readonly ReviewTask[]; late?: boolean; label: string }) {
  const { results } = useDecisions().state;
  const [seen, setSeen] = useState(tasks);
  const fresh = tasks.filter(({ id }) => !seen.some((task) => task.id === id));
  if (fresh.length > 0) setSeen([...seen, ...fresh]);
  const current = new Map(tasks.map((task) => [task.id, task]));
  const rows = [...seen, ...fresh].flatMap((task) => current.get(task.id) ?? (results[task.id] ? [task] : []));
  const list = (items: readonly ReviewTask[]) => (
    <ul className="review-tasks" aria-label={label}>{items.map((task) => <TaskItem key={task.id} task={task} late={late} />)}</ul>
  );
  return (
    <>
      {list(rows.slice(0, firstShown))}
      {rows.length > firstShown && (
        <details className="review-rest">
          <summary className="quiet">Pokaż jeszcze {rows.length - firstShown}</summary>
          {list(rows.slice(firstShown))}
        </details>
      )}
    </>
  );
}

/** An open task within its day: folded, with the days under it. */
export function DayTask({ task }: { task: ReviewTask }) {
  return (
    <details className="review-day-task" data-kind="task">
      <summary>
        <span className="cal-entry-icon" aria-hidden="true"><CheckIcon size={16} /></span>
        <span className="cal-entry-text"><span className="cal-entry-title">{task.title}</span>
          <span className="cal-entry-meta">{[task.plannedTime, task.shared ? task.turns[0]?.name ?? task.assigneeName ?? "Wspólne" : "Prywatne"].filter(Boolean).join(" · ")}</span></span>
        <span className="review-day-task-hint">Przełóż<ChevronIcon /></span>
      </summary>
      <DayTiles task={task} />
    </details>
  );
}
