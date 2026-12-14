"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { requestStartLinkAction } from "../actions";

export const startLinkNotice = "Jeśli ten adres może założyć pierwsze konto, wyślemy na niego link. Sprawdź skrzynkę odbiorczą i spam.";

export function StartLinkForm() {
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email"));
    setPending(true);
    setSent(false);
    setError("");
    try {
      const { ok } = await requestStartLinkAction(email);
      if (ok) setSent(true);
      else setError("Sprawdź adres e-mail.");
    } catch {
      setError("Nie udało się połączyć z aplikacją. Spróbuj ponownie.");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <h1>Pierwsze konto</h1>
      <p className="invitation-copy">Dla adresu administratora ustawionego przy wdrożeniu (ADMIN_EMAILS). Pozostałe osoby zakładają konto z zaproszenia.</p>
      <form className="field-stack" method="post" onSubmit={submit}>
        <label>Adres e-mail<input name="email" type="email" autoComplete="email" required disabled={pending} /></label>
        {sent && <p role="status">{startLinkNotice}</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary" disabled={pending}>{pending ? "Wysyłanie…" : "Wyślij link do założenia konta"}</button>
      </form>
      <Link className="login-switch section-link" href="/logowanie">Wróć do logowania</Link>
    </>
  );
}
