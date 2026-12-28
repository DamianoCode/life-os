"use client";

import { startTransition, useEffect, useRef, useState } from "react";
import type { TaskFormState } from "@/app/actions";
import { FormMessage } from "@/app/forms";
import { reminderValue } from "@/app/_notifications/reminder-field";
import type { Person } from "@/app/person";
import { useHydrated } from "@/app/use-hydrated";
import { taskLimits } from "@/modules/tasks/details";
import { repeatFrom, repeatToken } from "@/modules/tasks/repeat";
import { whoToken } from "@/modules/tasks/rotation";
import { TaskNote } from "./task-note";
import { TaskPeopleField } from "./task-people-field";
import { TaskRepeatFields } from "./task-repeat-fields";
import type { TaskRowData } from "./task-row";
import { TaskWhenFields } from "./task-when-fields";

export type TaskEditState = [TaskFormState, (form: FormData) => void, boolean];
type Props = { task: TaskRowData; people: readonly Person[]; former: boolean; today: string; edit: TaskEditState };

/** "Edytuj zadanie", folded under what the task says, so reading and ticking come first. A saved edit folds it again. */
export function TaskEdit({ task, people, former, today, edit }: Props) {
  const [state] = edit;
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const answered = useRef(state);
  // The form follows the task (a skipped day, someone else's change) until somebody types in it; then it waits for a save.
  const saved = JSON.stringify([
    task.title, task.plannedFor, task.plannedTime, task.reminderMinutes, task.note, task.assignedUserId, task.turns, task.status, task.seriesDay, task.series,
  ]);
  const [typedOver, setTypedOver] = useState<string>();

  useEffect(() => {
    if (state === answered.current) return;
    answered.current = state;
    if (!state.notice) return;
    setTypedOver(undefined);
    if (!detailsRef.current) return;
    detailsRef.current.open = false;
    detailsRef.current.querySelector("summary")?.focus({ preventScroll: true });
  }, [state]);

  return (
    <>
      <details ref={detailsRef} className="task-edit" open={Boolean(state.error) || undefined}>
        <summary className="secondary">Edytuj zadanie</summary>
        <TaskEditForm key={typedOver ?? saved} task={task} people={people} former={former} today={today} edit={edit}
          onTyped={() => setTypedOver((current) => current ?? saved)} />
      </details>
      {state.notice && <FormMessage state={state} />}
    </>
  );
}

function TaskEditForm({ task, people, former, today, edit: [state, action, pending], onTyped }: Props & { onTyped: () => void }) {
  const sent = state.values;
  const open = task.status !== "DONE";
  const [{ day, time }, setWhen] = useState({ day: sent?.plannedFor ?? task.plannedFor ?? "", time: sent?.plannedTime ?? task.plannedTime ?? "" });
  // What the fields started from, kept while the page behind them is refreshed: the server compares it with what is saved now.
  const [seen] = useState(() => {
    const repeat = task.series && repeatFrom(task.series, task.seriesDay);
    const turns = open ? task.turns.map(({ userId }) => userId) : [];
    return { task, repeat, turns, who: whoToken(turns, task.assignedUserId) };
  });
  const hydrated = useHydrated(); // As in the add form: the server names a wrong field, also a folded one.

  return (
    <form action={action} className="field-stack task-edit-form" aria-label={`Edytuj zadanie ${task.title}`} noValidate={hydrated}
      onInput={onTyped} onClick={(click) => {
        // Moving a person changes the form without an input event.
        if ((click.target as Element).closest("[data-move]")) onTyped();
      }}
      onSubmit={(submit) => {
        // Not React's form action: it resets the form afterwards, also a refused one. Without JavaScript the browser posts it.
        submit.preventDefault();
        const data = new FormData(submit.currentTarget);
        startTransition(() => action(data));
      }}>
      <input type="hidden" name="id" value={task.id} />
      <input type="hidden" name="seenTitle" value={seen.task.title} />
      <input type="hidden" name="seenDay" value={seen.task.plannedFor ?? ""} />
      <input type="hidden" name="seenTime" value={seen.task.plannedTime ?? ""} />
      <input type="hidden" name="seenReminder" value={reminderValue("task", seen.task.reminderMinutes)} />
      <input type="hidden" name="seenNote" value={sent?.seenNote ?? seen.task.note ?? ""} />
      <input type="hidden" name="seenWho" value={seen.who} />
      <label>Nazwa zadania
        <input name="title" maxLength={160} required defaultValue={sent?.title ?? task.title} />
      </label>
      <TaskWhenFields dayLabel="Dzień" day={day} time={time}
        reminder={sent?.reminder || reminderValue("task", seen.task.reminderMinutes)} onChange={(nextDay, nextTime) => setWhen({ day: nextDay, time: nextTime })} />
      {task.householdId ? (
        <TaskPeopleField people={people} assignedUserId={task.assignedUserId ?? ""} turns={seen.turns} sent={sent}
          former={former && task.assignedUserId ? { userId: task.assignedUserId, name: task.assigneeName ?? "Nieznana osoba" } : undefined} />
      ) : <input type="hidden" name="assignedUserId" value="" />}
      {state.otherNote !== undefined && (
        <div className="task-other-note">
          <strong>{state.otherNote ? "Notatka zapisana przez drugą osobę:" : "Druga osoba usunęła notatkę."}</strong>
          {state.otherNote && <TaskNote note={state.otherNote} />}
        </div>
      )}
      <label>Notatka <span className="optional">(opcjonalnie)</span>
        <textarea name="note" rows={3} maxLength={taskLimits.note} defaultValue={sent?.note ?? task.note ?? ""} />
      </label>
      {open && (
        <>
          <input type="hidden" name="seenRepeat" value={repeatToken(seen.repeat)} />
          <TaskRepeatFields repeat={seen.repeat} day={day} savedDay={seen.task.plannedFor} ruleDay={seen.task.seriesDay} today={today}
            sent={sent} errors={state.repeatErrors} />
        </>
      )}
      {open && task.series && (
        <p className="cal-hint">Zmiany zostają na następne razy. Tylko zmiana samej daty przesuwa ten jeden raz.</p>
      )}
      {state.error && <FormMessage state={state} />}
      <div className="task-edit-actions">
        <button className="primary" disabled={pending}>{pending ? "Zapisywanie…" : "Zapisz zmiany"}</button>
      </div>
    </form>
  );
}
