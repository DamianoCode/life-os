"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";

export function RequestResetForm({ loginPath, resetPath }: { loginPath: string; resetPath: string }) {
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setSent(false);
    setError("");

    try {
      const { error } = await authClient.requestPasswordReset({
        email: String(form.get("email")).trim(),
        redirectTo: resetPath,
      });
      if (error) {
        setError("Nie udało się przyjąć prośby. Spróbuj ponownie za chwilę.");
        return;
      }
      setSent(true);
    } catch {
      setError("Nie udało się połączyć z aplikacją. Spróbuj ponownie.");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <h1>Odzyskaj dostęp</h1>
      <form className="field-stack" method="post" onSubmit={submit}>
        <label>Adres e-mail konta<input name="email" type="email" autoComplete="email" required disabled={pending} /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        {sent && <p className="form-notice" role="status">Jeśli pod tym adresem istnieje konto, wyślemy link do ustawienia nowego hasła. Sprawdź skrzynkę odbiorczą i spam.</p>}
        <button className="primary" disabled={pending}>{pending ? "Wysyłanie…" : "Wyślij link do resetu hasła"}</button>
      </form>
      <Link className="section-link login-switch" href={loginPath}>Wróć do logowania</Link>
    </>
  );
}
