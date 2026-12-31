"use client";

import { useActionState } from "react";
import { createTaskAction } from "@/app/actions";
import { FormMessage } from "@/app/forms";
import { newTaskScope } from "@/modules/tasks/scope";
import { ScopeToggle } from "./scope-toggle";

/** A compact add form (title, private or shared) for a day already chosen, e.g. the calendar's day panel. */
export function QuickAddTask({ household, plannedFor, label = "Szybkie dodawanie zadania" }: {
  household?: { id: string; name: string };
  plannedFor: string;
  label?: string;
}) {
  const [state, action, pending] = useActionState(createTaskAction, {});
  return (
    <form action={action} className="task-quick-add" aria-label={label}>
      <input type="hidden" name="plannedFor" value={plannedFor} />
      <label className="task-quick-add-title">
        <span className="sr-only">Nazwa zadania</span>
        <input name="title" maxLength={160} placeholder="Nowe zadanie…" required />
      </label>
      <div className="task-quick-add-end">
        {household ? (
          <>
            <input type="hidden" name="householdId" value={household.id} />
            <ScopeToggle name="scope" scope={newTaskScope({ household: true })} householdName={household.name} />
          </>
        ) : <input type="hidden" name="scope" value="personal" />}
        <button className="primary" disabled={pending}>{pending ? "Dodawanie…" : "Dodaj"}</button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
