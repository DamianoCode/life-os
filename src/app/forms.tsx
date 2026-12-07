"use client";

import { useActionState, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { createHouseholdAction } from "./actions";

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
