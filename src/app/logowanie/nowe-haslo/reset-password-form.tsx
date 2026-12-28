"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";
import type { recoveryPaths } from "../recovery-paths";

export function ResetPasswordForm({ token, paths }: {
  token?: string;
  paths: ReturnType<typeof recoveryPaths>;
}) {
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<"ready" | "invalid" | "saved">(token ? "ready" : "invalid");
  const [error, setError] = useState("");
  const [mismatch, setMismatch] = useState(false);
  const [calendarDisabled, setCalendarDisabled] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const newPassword = String(form.get("password"));
    setError("");
    if (newPassword !== form.get("confirmation")) {
      setMismatch(true);
      formElement.querySelector<HTMLInputElement>('[name="confirmation"]')?.focus();
      return;
    }
    setMismatch(false);
    setPending(true);

    try {
      const { data, error } = await authClient.resetPassword({ token, newPassword });
      if (error?.code === "INVALID_TOKEN" || error?.code === "USER_NOT_FOUND") {
        setStatus("invalid");
      } else if (error) {
        setError("Nie udało się zapisać hasła. Spróbuj ponownie.");
      } else {
        window.history.replaceState(null, "", paths.reset);
        // Added to Better Auth's answer in `src/lib/auth.ts`.
        setCalendarDisabled((data as { calendarDisabled?: boolean } | null)?.calendarDisabled === true);
        setStatus("saved");
      }
    } catch {
      setError("Nie udało się połączyć z aplikacją. Spróbuj ponownie.");
    } finally {
      setPending(false);
    }
  }

  if (status === "invalid") {
    return (
      <>
        <h1>Link nie jest ważny</h1>
        <p className="form-error" role="alert">Link wygasł lub został już użyty. Poproś o nowy link do resetu hasła.</p>
        <Link className="section-link login-switch" href={paths.request}>Poproś o nowy link</Link>
      </>
    );
  }

  if (status === "saved") {
    return (
      <>
        <h1>Hasło zmienione</h1>
        <p className="form-notice" role="status">Zaloguj się nowym hasłem.</p>
        {calendarDisabled && (
          <p className="login-signup-note">
            Link kalendarza też przestał działać. Jeśli oglądasz wydarzenia z Life OS w innym kalendarzu, po zalogowaniu
            utwórz nowy link w Kalendarzu („Subskrybuj w innym kalendarzu”) i dodaj kalendarz od nowa.
          </p>
        )}
        <Link className="section-link login-switch" href={paths.login}>Wróć do logowania</Link>
      </>
    );
  }

  return (
    <>
      <h1>Ustaw nowe hasło</h1>
      <form className="field-stack" method="post" onSubmit={submit}>
        <div>
          <label htmlFor="new-password">Nowe hasło</label>
          <input id="new-password" name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128}
            aria-describedby="new-password-rules" required disabled={pending} onChange={() => setMismatch(false)} />
          <small id="new-password-rules">Minimum 12 znaków</small>
        </div>
        <div>
          <label htmlFor="password-confirmation">Powtórz nowe hasło</label>
          <input id="password-confirmation" name="confirmation" type="password" autoComplete="new-password" maxLength={128} required disabled={pending}
            aria-invalid={mismatch || undefined} aria-describedby={mismatch ? "password-mismatch" : undefined}
            onChange={() => setMismatch(false)} />
          {mismatch && <span id="password-mismatch" className="form-error" role="alert">Hasła się różnią.</span>}
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary" disabled={pending}>{pending ? "Zapisywanie…" : "Zapisz nowe hasło"}</button>
      </form>
      <Link className="section-link login-switch" href={paths.login}>Wróć do logowania</Link>
    </>
  );
}
