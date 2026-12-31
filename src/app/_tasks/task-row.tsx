"use client";

import { useActionState, useRef, useState } from "react";
import {
  addStepsAction, changeStepAction, deleteTaskAction, setTaskStatusAction, skipTaskAction, updateTaskAction, type StepFormState, type TaskFormState,
} from "@/app/actions";
import { useRowsOver } from "@/app/_pulpit/fit-rows";
import { FormMessage } from "@/app/forms";
import { RepeatIcon } from "@/app/icons";
import { PersonBadge, type Person } from "@/app/person";
import type { TaskSeriesRule } from "@/modules/tasks/repeat";
import { taskRepeatLabel, taskRepeatSummary } from "./repeat-text";
import { taskDateLabel } from "./task-dates";
import { TaskEdit, type TaskEditState } from "./task-edit";
import { CheckIcon, ChevronIcon, NoteIcon, StepsIcon } from "./task-icons";
import { MoveTask, useMoveTask } from "./task-move";
import { TaskNote } from "./task-note";
import { TaskSteps, type StepForm, type TaskStepData } from "./task-steps";

export type TaskRowData = {
  id: string;
  title: string;
  status: "TODO" | "IN_PROGRESS" | "DONE";
  plannedFor: string | null;
  /** Local time, `HH:MM`. */
  plannedTime: string | null;
  /** Minutes before the time; `null` = the default. */
  reminderMinutes: number | null;
  note: string | null;
  steps: TaskStepData[];
  householdId: string | null;
  assignedUserId: string | null;
  assigneeName: string | null;
  assigneeIsActive: boolean;
  /** "Na zmianę": the people in order from the one whose turn it is (also the assignee); empty otherwise. */
  turns: Person[];
  /** How the task repeats, and the rule's day of this occurrence (by the calendar). */
  series: TaskSeriesRule | null;
  seriesDay: string | null;
  /** The series' last completion; the name only of someone who is in the household. */
  lastDoneOn: string | null;
  lastDoneBy: string | null;
};

// Open rows survive the re-render after a save, even when the task moves to another group.
const openRows = new Set<string>();

/**
 * One task: a round toggle that completes or restores it, and a disclosure with its note, steps and, one level
 * deeper, the edit form. Everything is a plain form posting a server action, so it works before hydration too.
 */
export function TaskRow({ task, people, today, date, overdue = false, late = false, shared = false, startOpen = false, fitIndex }: {
  task: TaskRowData;
  /** Active household members, in the order that gives each one their colour. */
  people: readonly Person[];
  /** Household calendar day, ISO `YYYY-MM-DD`. */
  today: string;
  /** Human label of the planned day, when the group heading does not already say it. */
  date?: string;
  overdue?: boolean;
  /** Planned for today at a time that has passed. */
  late?: boolean;
  /** Mark the task as shared (in views that mix private and shared tasks). */
  shared?: boolean;
  /** Unfolded when first shown. */
  startOpen?: boolean;
  /** Its place in a card of the Pulpit, which shows only as many rows as fit. */
  fitIndex?: number;
}) {
  const done = task.status === "DONE";
  const over = useRowsOver();
  const [statusState, statusAction, statusPending] = useActionState(setTaskStatusAction, {});
  const edit = useActionState<TaskFormState, FormData>(updateTaskAction, {});
  const steps = useActionState<StepFormState, FormData>(changeStepAction, {});
  const add = useActionState<StepFormState, FormData>(addStepsAction, {});
  const move = useMoveTask();
  // Without JavaScript the page after a refused edit, a move or a ticked step comes back with its row open.
  const [open, setOpen] = useState(() => startOpen || openRows.has(task.id) || Boolean(edit[0].error || steps[0].keepOpen || add[0].keepOpen
    || move.posted.error || move.posted.notice));
  const former = task.assignedUserId !== null && !task.assigneeIsActive;
  const assignee = task.assignedUserId ? (task.assigneeName ?? "Nieznana osoba") : null;
  const shownDone = statusPending ? !done : done;
  const stepsDone = task.steps.filter((step) => step.done).length;
  const when = [date, task.plannedTime].filter(Boolean).join(", ");

  return (
    <li id={`zadanie-${task.id}`} className="task-row" data-done={shownDone || undefined} data-over={over(fitIndex)}>
      <form action={statusAction} className="task-toggle-form">
        <input type="hidden" name="id" value={task.id} />
        <input type="hidden" name="status" value={done ? "TODO" : "DONE"} />
        <button className="task-toggle" disabled={statusPending}
          aria-label={`${done ? "Przywróć" : "Ukończ"} zadanie ${task.title}`}>
          <span><CheckIcon /></span>
        </button>
      </form>
      <details className="task-row-details" open={open} onToggle={(event) => {
        const next = event.currentTarget.open;
        if (next) openRows.add(task.id);
        else openRows.delete(task.id);
        setOpen(next);
      }}>
        <summary>
          <span className="task-row-text">
            <span className="task-row-title">{task.title}</span>
            {(when || shared || former || task.series || task.note || task.steps.length > 0) && (
              <span className="task-row-meta">
                {when && task.plannedFor && (
                  <time dateTime={task.plannedTime ? `${task.plannedFor}T${task.plannedTime}` : task.plannedFor}
                    className={overdue ? "task-row-overdue" : late ? "task-row-late" : undefined}>
                    {when}{late && <span className="sr-only"> (ta godzina już minęła)</span>}
                  </time>
                )}
                {task.steps.length > 0 && (
                  <span className="task-repeat-label"><StepsIcon />
                    <span aria-hidden="true">{stepsDone}/{task.steps.length}</span>
                    <span className="sr-only">Podpunkty: {stepsDone} z {task.steps.length}</span>
                  </span>
                )}
                {task.note && <span className="task-repeat-label"><NoteIcon /><span className="sr-only">Ma notatkę</span></span>}
                {task.series && (
                  <span className="task-repeat-label">
                    <RepeatIcon size={14} /><span className="sr-only">Powtarza się: </span>{taskRepeatLabel(task.series)}
                  </span>
                )}
                {task.turns.length > 0 && <span className="task-turn">Kolej: {task.turns[0].name}</span>}
                {shared && <span className="task-shared">Wspólne</span>}
                {former && <span className="task-former">{assignee} · nie jest już domownikiem</span>}
              </span>
            )}
          </span>
          {assignee && (
            <span className="task-row-person">
              <PersonBadge people={people} userId={former ? null : task.assignedUserId} name={assignee} size="sm" />
              {!former && task.turns.length === 0 && <span className="sr-only">Przypisane: {assignee}</span>}
            </span>
          )}
          <ChevronIcon />
        </summary>
        <TaskPanel task={task} people={people} former={former} today={today} edit={edit} steps={steps} add={add} move={move} />
      </details>
      {statusState.error && <div className="task-row-message"><FormMessage state={statusState} /></div>}
    </li>
  );
}

function TaskPanel({ task, people, former, today, edit, steps, add, move }: {
  task: TaskRowData; people: readonly Person[]; former: boolean; today: string; edit: TaskEditState; steps: StepForm; add: StepForm;
  move: ReturnType<typeof useMoveTask>;
}) {
  // A completed occurrence is history: its repeat and its steps are changed on the open one.
  const open = task.status !== "DONE";
  const series = open ? task.series : null;
  return (
    <div className="task-row-panel">
      {open && <MoveTask task={task} today={today} move={move} />}
      {series && (
        <div className="task-series-info">
          <p className="task-repeat-label"><RepeatIcon size={16} />{taskRepeatSummary(series)}</p>
          {task.turns.length > 0 && <p>Kolej: {task.turns.map(({ name }) => name).join(" → ")}</p>}
          <p>{task.lastDoneOn
            ? `Ostatnio wykonane: ${taskDateLabel(task.lastDoneOn, today)}${task.lastDoneBy ? ` · ${task.lastDoneBy}` : ""}`
            : "Jeszcze nie wykonane."}</p>
        </div>
      )}
      {task.note && <TaskNote note={task.note} />}
      {open ? <TaskSteps taskId={task.id} title={task.title} steps={task.steps} change={steps} add={add} />
        : task.steps.length > 0 && (
          <ul className="task-step-list" aria-label={`Podpunkty zadania ${task.title}`}>
            {task.steps.map(({ id, title, done }) => (
              <li key={id} className="task-step" data-done={done || undefined}>
                <span className="task-step-box"><CheckIcon size={14} /></span><span>{title}{done && <span className="sr-only"> (zrobione)</span>}</span>
              </li>
            ))}
          </ul>
        )}
      <div className="task-row-actions">
        <TaskEdit task={task} people={people} former={former} today={today} edit={edit} />
        {series && <SkipTask task={task} />}
        <DeleteTask task={task} repeats={series !== null} />
      </div>
    </div>
  );
}

/** Moves the open occurrence to its next day without recording it as done. */
function SkipTask({ task }: { task: TaskRowData }) {
  const [state, action, pending] = useActionState(skipTaskAction, {});
  return (
    <form action={action} className="task-skip" aria-label={`Pomiń zadanie ${task.title}`}>
      <input type="hidden" name="id" value={task.id} />
      <input type="hidden" name="seenDay" value={task.plannedFor ?? ""} />
      <button className="secondary" disabled={pending}>{pending ? "Pomijanie…" : "Pomiń tym razem"}</button>
      <FormMessage state={state} />
    </form>
  );
}

function DeleteTask({ task, repeats }: { task: TaskRowData; repeats: boolean }) {
  const [state, action, pending] = useActionState(deleteTaskAction, {});
  const confirmRef = useRef<HTMLDetailsElement>(null);
  return (
    <details ref={confirmRef} className="task-delete">
      <summary className="quiet task-delete-start">Usuń zadanie</summary>
      <form action={action} className="task-delete-confirm" aria-label={`Potwierdź usunięcie zadania ${task.title}`}>
        <input type="hidden" name="id" value={task.id} />
        {repeats ? (
          <fieldset className="cal-scope">
            <legend>To zadanie się powtarza. Co usunąć?</legend>
            <input type="hidden" name="seenDay" value={task.plannedFor ?? ""} />
            <label className="cal-check"><input type="radio" name="scope" value="only" defaultChecked />
              <span>Tylko to (przejdzie na następny termin)</span></label>
            <label className="cal-check"><input type="radio" name="scope" value="series" />
              <span>Całe powtarzanie (ukończone zostają)</span></label>
          </fieldset>
        ) : <p>Usunąć to zadanie? Tego nie można cofnąć.</p>}
        <div className="task-edit-actions">
          <button className="danger" disabled={pending}>{pending ? "Usuwanie…" : "Tak, usuń"}</button>
          <button type="button" className="quiet" onClick={() => {
            if (!confirmRef.current) return;
            confirmRef.current.open = false;
            confirmRef.current.querySelector("summary")?.focus();
          }}>Anuluj</button>
        </div>
        <FormMessage state={state} />
      </form>
    </details>
  );
}
