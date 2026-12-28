"use client";

import { startTransition, useActionState, useRef, useState } from "react";
import { deleteTaskAction, setTaskStatusAction, skipTaskAction, updateTaskAction, type TaskFormState } from "@/app/actions";
import { FormMessage } from "@/app/forms";
import { RepeatIcon } from "@/app/icons";
import { PersonBadge, type Person } from "@/app/person";
import { useHydrated } from "@/app/use-hydrated";
import { repeatFrom, repeatToken, type TaskSeriesRule } from "@/modules/tasks/repeat";
import { taskRepeatLabel, taskRepeatSummary } from "./repeat-text";
import { taskDateLabel } from "./task-dates";
import { TaskRepeatFields } from "./task-repeat-fields";

export type TaskRowData = {
  id: string;
  title: string;
  status: "TODO" | "IN_PROGRESS" | "DONE";
  plannedFor: string | null;
  householdId: string | null;
  assignedUserId: string | null;
  assigneeName: string | null;
  assigneeIsActive: boolean;
  /** How the task repeats, and the rule's day of this occurrence (by the calendar). */
  series: TaskSeriesRule | null;
  seriesDay: string | null;
  /** The series' last completion; the name only of someone who is in the household. */
  lastDoneOn: string | null;
  lastDoneBy: string | null;
};

// Open rows survive the re-render after a save, even when the task moves to another group.
const openRows = new Set<string>();

function CheckIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"
      fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="m5.5 12.5 4 4 9-9" />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg className="icon task-row-chevron" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"
      fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

/**
 * One task: a round toggle that completes or restores it, and a disclosure that opens the edit form.
 * Everything is a plain form posting a server action, so it works before hydration too.
 */
export function TaskRow({ task, people, today, date, overdue = false, shared = false }: {
  task: TaskRowData;
  /** Active household members, in the order that gives each one their colour. */
  people: readonly Person[];
  /** Household calendar day, ISO `YYYY-MM-DD`. */
  today: string;
  /** Human label of the planned day, when the group heading does not already say it. */
  date?: string;
  overdue?: boolean;
  /** Mark the task as shared (in views that mix private and shared tasks). */
  shared?: boolean;
}) {
  const done = task.status === "DONE";
  const [statusState, statusAction, statusPending] = useActionState(setTaskStatusAction, {});
  const edit = useActionState<TaskFormState, FormData>(updateTaskAction, {});
  // Without JavaScript a refused edit comes back with its row open, so its message can be read.
  const [open, setOpen] = useState(() => openRows.has(task.id) || Boolean(edit[0].error));
  const former = task.assignedUserId !== null && !task.assigneeIsActive;
  const assignee = task.assignedUserId ? (task.assigneeName ?? "Nieznana osoba") : null;
  const shownDone = statusPending ? !done : done;

  return (
    <li id={`zadanie-${task.id}`} className="task-row" data-done={shownDone || undefined}>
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
            {(date || shared || former || task.series) && (
              <span className="task-row-meta">
                {date && task.plannedFor && (
                  <time dateTime={task.plannedFor} className={overdue ? "task-row-overdue" : undefined}>{date}</time>
                )}
                {task.series && (
                  <span className="task-repeat-label">
                    <RepeatIcon size={14} /><span className="sr-only">Powtarza się: </span>{taskRepeatLabel(task.series)}
                  </span>
                )}
                {shared && <span className="task-shared">Wspólne</span>}
                {former && <span className="task-former">{assignee} · nie jest już domownikiem</span>}
              </span>
            )}
          </span>
          {assignee && (
            <span className="task-row-person">
              <PersonBadge people={people} userId={former ? null : task.assignedUserId} name={assignee} size="sm" />
              {!former && <span className="sr-only">Przypisane: {assignee}</span>}
            </span>
          )}
          <ChevronIcon />
        </summary>
        <TaskEditPanel task={task} people={people} former={former} today={today} edit={edit} />
      </details>
      {statusState.error && <div className="task-row-message"><FormMessage state={statusState} /></div>}
    </li>
  );
}

function TaskEditPanel({ task, people, former, today, edit: [state, action, pending] }: {
  task: TaskRowData; people: readonly Person[]; former: boolean; today: string;
  edit: [TaskFormState, (form: FormData) => void, boolean];
}) {
  // A completed occurrence is history: its repeat is changed on the open one.
  const series = task.status === "DONE" ? null : task.series;
  return (
    <div className="task-row-panel">
      {series && (
        <div className="task-series-info">
          <p className="task-repeat-label"><RepeatIcon size={16} />{taskRepeatSummary(series)}</p>
          <p>{task.lastDoneOn
            ? `Ostatnio wykonane: ${taskDateLabel(task.lastDoneOn, today)}${task.lastDoneBy ? ` · ${task.lastDoneBy}` : ""}`
            : "Jeszcze nie wykonane."}</p>
        </div>
      )}
      <TaskEditForm key={`${task.title}|${task.plannedFor}|${task.assignedUserId}|${task.status}|${task.seriesDay}|${JSON.stringify(task.series)}`}
        task={task} people={people} former={former} today={today} state={state} action={action} pending={pending} />
      {series && <SkipTask task={task} />}
      <DeleteTask task={task} repeats={series !== null} />
    </div>
  );
}

function TaskEditForm({ task, people, former, today, state, action, pending }: {
  task: TaskRowData; people: readonly Person[]; former: boolean; today: string;
  state: TaskFormState; action: (form: FormData) => void; pending: boolean;
}) {
  const sent = state.values;
  const [day, setDay] = useState(sent?.plannedFor ?? task.plannedFor ?? "");
  const hydrated = useHydrated(); // As in the add form: the server names a wrong field, also a folded one.
  const fieldId = `task-${task.id}`;
  const open = task.status !== "DONE";
  const repeat = task.series && repeatFrom(task.series, task.seriesDay);

  return (
    <form action={action} className="field-stack task-edit-form" aria-label={`Edytuj zadanie ${task.title}`} noValidate={hydrated}
      onSubmit={(submit) => {
        // Not React's form action: it resets the form afterwards, also a refused one. Without JavaScript the browser posts it.
        submit.preventDefault();
        const data = new FormData(submit.currentTarget);
        startTransition(() => action(data));
      }}>
      <input type="hidden" name="id" value={task.id} />
      <label>Nazwa zadania
        <input name="title" maxLength={160} required defaultValue={sent?.title ?? task.title} />
      </label>
      <label>Dzień <span className="optional">(opcjonalnie)</span>
        <input name="plannedFor" type="date" value={day} onChange={(change) => setDay(change.target.value)} />
      </label>
      {task.householdId ? (
        <label htmlFor={`${fieldId}-assignee`}>Osoba
          <select id={`${fieldId}-assignee`} name="assignedUserId" defaultValue={sent?.assignedUserId ?? task.assignedUserId ?? ""}>
            <option value="">Bez osoby</option>
            {people.map(({ userId, name }) => <option key={userId} value={userId}>{name}</option>)}
            {former && task.assignedUserId && (
              <option value={task.assignedUserId} className="task-former-option">
                {task.assigneeName ?? "Nieznana osoba"} (nie jest już domownikiem)
              </option>
            )}
          </select>
        </label>
      ) : <input type="hidden" name="assignedUserId" value="" />}
      {open && (
        <>
          <input type="hidden" name="seenRepeat" value={repeatToken(repeat)} />
          <input type="hidden" name="seenDay" value={task.plannedFor ?? ""} />
          <TaskRepeatFields repeat={repeat} day={day} savedDay={task.plannedFor} ruleDay={task.seriesDay} today={today}
            sent={sent} errors={state.repeatErrors} />
        </>
      )}
      {open && task.series && (
        <p className="cal-hint">
          Nazwa, osoba i powtarzanie zmienią się od tego razu na stałe. Zmiana samej daty przesuwa tylko ten jeden raz.
        </p>
      )}
      <FormMessage state={state} />
      <div className="task-edit-actions">
        <button className="primary" disabled={pending}>{pending ? "Zapisywanie…" : "Zapisz zmiany"}</button>
      </div>
    </form>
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
