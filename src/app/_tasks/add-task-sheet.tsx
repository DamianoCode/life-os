"use client";

import { startTransition, useActionState, useCallback, useEffect, useRef, useState } from "react";
import { CaptureSwitch } from "@/app/_capture/capture-trigger";
import { useModuleAdd } from "@/app/_capture/module-add";
import { createTaskAction, type TaskFormState } from "@/app/actions";
import { reminderValue } from "@/app/_notifications/reminder-field";
import { FormMessage } from "@/app/forms";
import { currentOpener } from "@/app/opener";
import type { Person } from "@/app/person";
import { taskLimits } from "@/modules/tasks/details";
import { newTaskScope } from "@/modules/tasks/scope";
import { todayInWarsaw } from "@/lib/warsaw-date";
import { useHydrated } from "../use-hydrated";
import { ScopeToggle } from "./scope-toggle";
import { ChevronIcon, NoteIcon } from "./task-icons";
import { TaskPeopleField } from "./task-people-field";
import { TaskRepeatFields } from "./task-repeat-fields";
import { TaskWhenFields } from "./task-when-fields";

/**
 * "Dodaj zadanie": a drawer from the right on wide screens and a bottom sheet on phones, like "Dodaj wydatek".
 * There the bar's "Dodaj" opens it. Built on <details>, so it opens and submits without JavaScript as well.
 */
export function AddTaskSheet({ household, people = [], privateView = false }: {
  household?: { id: string; name: string };
  people?: readonly Person[];
  /** Added while only private tasks are shown. */
  privateView?: boolean;
}) {
  const [state, action, pending] = useActionState<TaskFormState, FormData>(createTaskAction, {});
  // The browser would refuse a wrong number in folded or hidden repeat fields without saying where; the server names the field.
  const hydrated = useHydrated();
  const [added, setAdded] = useState(0);
  // A page answering a form sent without JavaScript shows the sheet with its message. Fixed for the page's life, so
  // an answer arriving after "Zamknij" does not open the sheet again.
  const [answered] = useState(() => Boolean(state.error || state.notice) || undefined);
  const sheetRef = useRef<HTMLDetailsElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  useModuleAdd("Dodaj zadanie", useCallback(() => { if (sheetRef.current) sheetRef.current.open = true; }, []));

  // A saved task empties the form for the next one; a refused one stays as typed.
  useEffect(() => {
    if (state.notice) setAdded((count) => count + 1);
  }, [state]);

  function close() {
    if (!sheetRef.current) return;
    sheetRef.current.open = false;
    (openerRef.current ?? sheetRef.current.querySelector("summary"))?.focus({ preventScroll: true });
  }

  return (
    <details ref={sheetRef} className="expense-entry expense-sheet task-add"
      open={answered} onToggle={(event) => {
      if (!event.currentTarget.open) return;
      openerRef.current = currentOpener();
      event.currentTarget.querySelector<HTMLInputElement>("input[name=title]")?.focus();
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
      <form className="form-panel field-stack task-add-form" action={action} aria-label="Dodaj zadanie" noValidate={hydrated}
        onSubmit={(submit) => {
          // Not React's form action: it resets the form afterwards, also a refused one. Without JavaScript the browser posts it.
          submit.preventDefault();
          const data = new FormData(submit.currentTarget);
          startTransition(() => action(data));
        }}>
        <div className="sheet-header">
          <span className="sheet-handle" aria-hidden="true" />
          <h2>Nowe zadanie</h2>
          <button type="button" className="quiet sheet-close" onClick={close}>Zamknij</button>
        </div>
        <CaptureSwitch householdId={household?.id} beforeOpen={close} />
        <fieldset className="field-stack expense-fields" disabled={pending}>
          <TaskFields key={added} state={state} household={household} people={people} privateView={privateView} />
        </fieldset>
        <FormMessage state={state} />
        <button className="primary" disabled={pending}>{pending ? "Zapisywanie…" : "Zapisz zadanie"}</button>
      </form>
    </details>
  );
}

function TaskFields({ state, household, people, privateView }: {
  state: TaskFormState;
  household?: { id: string; name: string };
  people: readonly Person[];
  privateView: boolean;
}) {
  const sent = state.values;
  const firstScope = newTaskScope({ household: household !== undefined, privateView });
  const [{ day, time }, setWhen] = useState({ day: sent?.plannedFor ?? "", time: sent?.plannedTime ?? "" });
  return (
    <>
      <label>Nazwa zadania<input name="title" maxLength={160} placeholder="np. Odebrać paczkę" required defaultValue={sent?.title} /></label>
      {household ? (
        <>
          <input type="hidden" name="householdId" value={household.id} />
          {/* Another view of the list starts its own way. */}
          <ScopeToggle key={firstScope} name="scope" scope={sent?.scope === "personal" || sent?.scope === "household" ? sent.scope : firstScope}
            householdName={household.name} showLegend />
        </>
      ) : <input type="hidden" name="scope" value={firstScope} />}
      <TaskWhenFields dayLabel="Zaplanowany dzień" day={day} time={time}
        reminder={sent?.reminder || reminderValue("task", null)} onChange={(nextDay, nextTime) => setWhen({ day: nextDay, time: nextTime })} />
      {/* Hidden by CSS while the task is private; the action ignores it for private tasks anyway. */}
      {household && <TaskPeopleField people={people} optional="(dla zadań wspólnych)" sent={sent} />}
      <TaskRepeatFields repeat={null} day={day} today={todayInWarsaw()} sent={sent} errors={state.repeatErrors} />
      <details className="task-repeat task-more" open={Boolean(sent?.note || sent?.steps)}>
        <summary><NoteIcon size={18} /><span>Notatka i podpunkty</span><ChevronIcon /></summary>
        <div className="task-repeat-body">
          <label>Notatka
            <textarea name="note" rows={3} maxLength={taskLimits.note} defaultValue={sent?.note} />
          </label>
          <label>Podpunkty <span className="optional">(każdy w osobnej linii)</span>
            <textarea name="steps" rows={3} maxLength={10_000} defaultValue={sent?.steps} />
          </label>
        </div>
      </details>
    </>
  );
}
