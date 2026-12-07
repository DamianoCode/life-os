"use client";

import { useActionState, useRef } from "react";
import { createTaskAction } from "@/app/actions";
import { FormMessage } from "@/app/forms";
import type { Person } from "@/app/person";

/**
 * "Dodaj zadanie": a drawer from the right on wide screens and a bottom sheet on phones, like "Dodaj wydatek".
 * Built on <details>, so it opens and submits without JavaScript as well.
 */
export function AddTaskSheet({ household, people = [], defaultScope = "personal" }: {
  household?: { id: string; name: string };
  people?: readonly Person[];
  defaultScope?: "personal" | "household";
}) {
  const [state, action, pending] = useActionState(createTaskAction, {});
  const sheetRef = useRef<HTMLDetailsElement>(null);

  function close() {
    if (!sheetRef.current) return;
    sheetRef.current.open = false;
    sheetRef.current.querySelector("summary")?.focus({ preventScroll: true });
  }

  return (
    <details ref={sheetRef} className="expense-entry expense-sheet task-add" onToggle={(event) => {
      if (event.currentTarget.open) event.currentTarget.querySelector<HTMLInputElement>("input[name=title]")?.focus();
    }} onKeyDown={(event) => {
      if (event.key === "Escape" && sheetRef.current?.open) {
        event.preventDefault();
        close();
      }
    }}>
      <summary className="primary task-add-button">
        <svg className="icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"
          fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
        <span>Dodaj zadanie</span>
      </summary>
      <div className="sheet-backdrop" aria-hidden="true" onClick={close} />
      <form className="form-panel field-stack task-add-form" action={action} aria-label="Dodaj zadanie">
        <div className="sheet-header">
          <span className="sheet-handle" aria-hidden="true" />
          <h2>Nowe zadanie</h2>
          <button type="button" className="quiet sheet-close" onClick={close}>Zamknij</button>
        </div>
        <fieldset className="field-stack expense-fields" disabled={pending}>
          <label>Nazwa zadania<input name="title" maxLength={160} placeholder="np. Odebrać paczkę" required /></label>
          <label>Zaplanowany dzień <span className="optional">(opcjonalnie)</span><input name="plannedFor" type="date" /></label>
          {household ? (
            <>
              <input type="hidden" name="householdId" value={household.id} />
              <label>Widoczność
                <select name="scope" defaultValue={defaultScope}>
                  <option value="personal">Prywatne · tylko ja</option>
                  <option value="household">Wspólne · {household.name}</option>
                </select>
              </label>
              {/* Hidden by CSS while the task is private; the action ignores it for private tasks anyway. */}
              <label className="task-assignee-field">Osoba <span className="optional">(dla zadań wspólnych)</span>
                <select name="assignedUserId" defaultValue="">
                  <option value="">Bez osoby</option>
                  {people.map(({ userId, name }) => <option key={userId} value={userId}>{name}</option>)}
                </select>
              </label>
            </>
          ) : <input type="hidden" name="scope" value="personal" />}
        </fieldset>
        <FormMessage state={state} />
        <button className="primary" disabled={pending}>{pending ? "Zapisywanie…" : "Zapisz zadanie"}</button>
      </form>
    </details>
  );
}
