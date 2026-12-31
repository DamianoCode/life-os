"use client";

import { useActionState } from "react";
import { createTaskAction } from "@/app/actions";
import { FormMessage } from "@/app/forms";

/** A compact add form (title, private or shared) for a day already chosen, e.g. the calendar's day panel. */
export function QuickAddTask({ household, plannedFor, defaultScope = "personal", label = "Szybkie dodawanie zadania" }: {
  household?: { id: string; name: string };
  plannedFor: string;
  /** The visibility shown first. */
  defaultScope?: "personal" | "household";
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
          <fieldset className="task-scope-toggle">
            <legend className="sr-only">Widoczność</legend>
            <input type="hidden" name="householdId" value={household.id} />
            <label><input type="radio" name="scope" value="personal" defaultChecked={defaultScope === "personal"} /><span>Prywatne</span></label>
            <label><input type="radio" name="scope" value="household" defaultChecked={defaultScope === "household"} /><span>Wspólne</span></label>
          </fieldset>
        ) : <input type="hidden" name="scope" value="personal" />}
        <button className="primary" disabled={pending}>{pending ? "Dodawanie…" : "Dodaj"}</button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
