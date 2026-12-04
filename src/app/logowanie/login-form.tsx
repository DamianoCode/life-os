"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";

export function LoginForm({ returnTo, fromInvitation, recoveryPath }: {
  returnTo: string;
  fromInvitation: boolean;
  recoveryPath: string;
}) {
  const [signup, setSignup] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email")).trim();
    const password = String(form.get("password"));
    setPending(true);
    setError("");

    try {
      const result = signup
        ? await authClient.signUp.email({ email, password, name: String(form.get("name")).trim() })
        : await authClient.signIn.email({ email, password });

      if (!result.error) {
        window.location.assign(returnTo);
        return;
      }

      setError(signup ? "Sprawdź dane i spróbuj ponownie." : "Sprawdź adres e-mail i hasło.");
    } catch {
      setError("Połączenie z aplikacją zostało przerwane. Spróbuj ponownie.");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <h1>{signup ? "Utwórz konto" : "Zaloguj się"}</h1>
      {fromInvitation && <p className="invitation-copy">Użyj adresu e-mail, na który wysłano zaproszenie.</p>}
      <form className="field-stack" method="post" onSubmit={submit}>
        {signup && <label>Imię<input name="name" autoComplete="given-name" maxLength={64} required /></label>}
        <label>Adres e-mail<input name="email" type="email" autoComplete="email" required /></label>
        <label>
          Hasło
          <input name="password" type="password" autoComplete={signup ? "new-password" : "current-password"}
            minLength={signup ? 12 : undefined} required />
          {signup && <small>Minimum 12 znaków</small>}
        </label>
        {!signup && <Link className="login-recovery-link section-link" href={recoveryPath}>Nie pamiętam hasła</Link>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary" disabled={pending}>{signup ? "Utwórz konto" : "Zaloguj się"}</button>
      </form>
      <button type="button" className="quiet login-switch" disabled={pending} onClick={() => {
        setSignup(!signup);
        setError("");
      }}>
        {signup ? "Mam już konto" : "Utwórz konto"}
      </button>
    </>
  );
}
