"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { signUpAction } from "../../actions";
import { finishSignUp } from "../../sign-up-client";

export function StartAccountForm({ token, email }: { token: string; email: string }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [expired, setExpired] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password"));
    setPending(true);
    setError("");
    try {
      const result = await signUpAction({ name: String(form.get("name")), password, startToken: token });
      if (!result.ok && result.reason === "denied") {
        // The link ran out (or was used) while the form was open.
        setExpired(true);
        return;
      }
      setError(await finishSignUp(result, password, "/gospodarstwo") ?? "");
    } catch {
      setError("Połączenie z aplikacją zostało przerwane. Spróbuj ponownie.");
    } finally {
      setPending(false);
    }
  }

  if (expired) {
    return (
      <>
        <h1>Załóż konto</h1>
        <p role="alert">Link wygasł albo został już użyty.</p>
        <Link className="login-switch section-link" href="/logowanie/pierwsze-konto">Wyślij nowy link</Link>
      </>
    );
  }

  return (
    <>
      <h1>Załóż konto</h1>
      <form className="field-stack" method="post" onSubmit={submit}>
        <label>Imię<input name="name" autoComplete="given-name" maxLength={64} required /></label>
        <label>Adres e-mail<input name="email" type="email" autoComplete="email" value={email} readOnly /></label>
        <label>
          Hasło
          <input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required />
          <small>Minimum 12 znaków</small>
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary" disabled={pending}>Utwórz konto</button>
      </form>
    </>
  );
}
