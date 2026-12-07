"use client";

import { useActionState, useRef, useState } from "react";
import { deleteTaskAction, setTaskStatusAction, updateTaskAction } from "@/app/actions";
import { FormMessage } from "@/app/forms";
import { PersonBadge, type Person } from "@/app/person";

export type TaskRowData = {
  id: string;
  title: string;
  status: "TODO" | "IN_PROGRESS" | "DONE";
  plannedFor: string | null;
  householdId: string | null;
  assignedUserId: string | null;
  assigneeName: string | null;
  assigneeIsActive: boolean;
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
export function TaskRow({ task, people, date, overdue = false, shared = false }: {
  task: TaskRowData;
  /** Active household members, in the order that gives each one their colour. */
  people: readonly Person[];
  /** Human label of the planned day, when the group heading does not already say it. */
  date?: string;
  overdue?: boolean;
  /** Mark the task as shared (in views that mix private and shared tasks). */
  shared?: boolean;
}) {
  const done = task.status === "DONE";
  const [statusState, statusAction, statusPending] = useActionState(setTaskStatusAction, {});
  const [open, setOpen] = useState(() => openRows.has(task.id));
  const former = task.assignedUserId !== null && !task.assigneeIsActive;
  const assignee = task.assignedUserId ? (task.assigneeName ?? "Nieznana osoba") : null;
  const shownDone = statusPending ? !done : done;

  return (
    <li className="task-row" data-done={shownDone || undefined}>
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
            {(date || shared || former) && (
              <span className="task-row-meta">
                {date && task.plannedFor && (
                  <time dateTime={task.plannedFor} className={overdue ? "task-row-overdue" : undefined}>{date}</time>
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
        <TaskEditPanel task={task} people={people} former={former} />
      </details>
      {statusState.error && <div className="task-row-message"><FormMessage state={statusState} /></div>}
    </li>
  );
}

function TaskEditPanel({ task, people, former }: { task: TaskRowData; people: readonly Person[]; former: boolean }) {
  const [state, action, pending] = useActionState(updateTaskAction, {});
  const [deleteState, deleteAction, deleting] = useActionState(deleteTaskAction, {});
  const confirmRef = useRef<HTMLDetailsElement>(null);
  const fieldId = `task-${task.id}`;

  return (
    <div className="task-row-panel">
      <form action={action} className="field-stack task-edit-form" aria-label={`Edytuj zadanie ${task.title}`}
        key={`${task.title}|${task.plannedFor}|${task.assignedUserId}`}>
        <input type="hidden" name="id" value={task.id} />
        <label>Nazwa zadania
          <input name="title" maxLength={160} required defaultValue={task.title} />
        </label>
        <label>Dzień <span className="optional">(opcjonalnie)</span>
          <input name="plannedFor" type="date" defaultValue={task.plannedFor ?? ""} />
        </label>
        {task.householdId ? (
          <label htmlFor={`${fieldId}-assignee`}>Osoba
            <select id={`${fieldId}-assignee`} name="assignedUserId" defaultValue={task.assignedUserId ?? ""}>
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
        <FormMessage state={state} />
        <div className="task-edit-actions">
          <button className="primary" disabled={pending}>{pending ? "Zapisywanie…" : "Zapisz zmiany"}</button>
        </div>
      </form>
      <details ref={confirmRef} className="task-delete">
        <summary className="quiet task-delete-start">Usuń zadanie</summary>
        <form action={deleteAction} className="task-delete-confirm" aria-label={`Potwierdź usunięcie zadania ${task.title}`}>
          <input type="hidden" name="id" value={task.id} />
          <p>Usunąć to zadanie? Tego nie można cofnąć.</p>
          <div className="task-edit-actions">
            <button className="danger" disabled={deleting}>{deleting ? "Usuwanie…" : "Tak, usuń"}</button>
            <button type="button" className="quiet" onClick={() => {
              if (!confirmRef.current) return;
              confirmRef.current.open = false;
              confirmRef.current.querySelector("summary")?.focus();
            }}>Anuluj</button>
          </div>
          <FormMessage state={deleteState} />
        </form>
      </details>
    </div>
  );
}
