"use client";

import { useActionState, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { createHouseholdAction, createTaskAction, setTaskStatusAction } from "./actions";

export function FormMessage({ state }: { state: { error?: string; notice?: string } }) {
  if (state.error) return <p role="alert" className="form-error">{state.error}</p>;
  if (state.notice) return <p role="status" className="form-notice">{state.notice}</p>;
  return null;
}

export function LogOutButton({ returnTo = "/logowanie" }: { returnTo?: string }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  return (
    <div>
      <button type="button" className="quiet" disabled={pending} onClick={async () => {
        setPending(true);
        setError("");
        try {
          const result = await authClient.signOut();
          if (result.error) throw new Error();
          window.location.assign(returnTo);
        } catch {
          setError("Nie udało się wylogować. Spróbuj ponownie.");
          setPending(false);
        }
      }}>Wyloguj</button>
      {error && <p role="alert" className="form-error">{error}</p>}
    </div>
  );
}

export function CreateHouseholdForm() {
  const [state, action, pending] = useActionState(createHouseholdAction, {});
  return (
    <form action={action} className="field-stack">
      <label>Nazwa gospodarstwa<input name="name" minLength={2} maxLength={64} required /></label>
      <FormMessage state={state} />
      <button className="secondary" disabled={pending}>Utwórz gospodarstwo</button>
    </form>
  );
}

export function TaskForm({ household }: { household?: { id: string; name: string } }) {
  const [state, action, pending] = useActionState(createTaskAction, {});
  return (
    <form action={action} className="field-stack">
      <label>Nazwa zadania<input name="title" maxLength={160} placeholder="np. Odebrać paczkę" required /></label>
      <label>
        Widoczność
        <select name="scope" defaultValue="personal">
          <option value="personal">Prywatne · tylko ja</option>
          {household && <option value="household">Wspólne · {household.name}</option>}
        </select>
      </label>
      {household && <input type="hidden" name="householdId" value={household.id} />}
      <label>Zaplanowany dzień <span className="optional">(opcjonalnie)</span><input name="plannedFor" type="date" /></label>
      <FormMessage state={state} />
      <button className="primary" disabled={pending}>Dodaj zadanie</button>
    </form>
  );
}

export function TaskStatusForm({ id, title, done }: { id: string; title: string; done: boolean }) {
  const [state, action, pending] = useActionState(setTaskStatusAction, {});
  return (
    <form action={action} className="status-form">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value={done ? "TODO" : "DONE"} />
      <button className="quiet" disabled={pending} aria-label={`${done ? "Przywróć" : "Ukończ"} zadanie ${title}`}>
        {done ? "Przywróć" : "Ukończ"}
      </button>
      <FormMessage state={state} />
    </form>
  );
}
