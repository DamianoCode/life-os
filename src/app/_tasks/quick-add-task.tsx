"use client";

import { useActionState } from "react";
import { createTaskAction } from "@/app/actions";
import { FormMessage } from "@/app/forms";

/** A compact add form (title, optional day, private or shared) for places other than the Tasks screen. */
export function QuickAddTask({ household }: { household?: { id: string; name: string } }) {
  const [state, action, pending] = useActionState(createTaskAction, {});
  return (
    <form action={action} className="task-quick-add" aria-label="Szybkie dodawanie zadania">
      <div className="task-quick-add-fields">
        <label className="task-quick-add-title">
          <span className="sr-only">Nazwa zadania</span>
          <input name="title" maxLength={160} placeholder="Nowe zadanie…" required />
        </label>
        <label>
          <span className="sr-only">Zaplanowany dzień (opcjonalnie)</span>
          <input name="plannedFor" type="date" />
        </label>
        <button className="primary" disabled={pending}>{pending ? "Dodawanie…" : "Dodaj"}</button>
      </div>
      {household ? (
        <fieldset className="task-scope-toggle">
          <legend className="sr-only">Widoczność</legend>
          <input type="hidden" name="householdId" value={household.id} />
          <label><input type="radio" name="scope" value="personal" defaultChecked /><span>Prywatne</span></label>
          <label><input type="radio" name="scope" value="household" /><span>Wspólne</span></label>
        </fieldset>
      ) : <input type="hidden" name="scope" value="personal" />}
      <FormMessage state={state} />
    </form>
  );
}
