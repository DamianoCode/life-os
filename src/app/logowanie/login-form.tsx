"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";
import { signUpAction } from "./actions";
import { finishSignUp } from "./sign-up-client";

export function LoginForm({ returnTo, invitationId, invitedEmail, openRegistration, startListSet, recoveryPath }: {
  returnTo: string;
  /** From `?zaproszenie=`: the proof the server needs to create an account. */
  invitationId?: string;
  /** Set only while that invitation is pending: the account is created for this address. */
  invitedEmail?: string;
  openRegistration: boolean;
  startListSet: boolean;
  recoveryPath: string;
}) {
  const signupAvailable = openRegistration || Boolean(invitedEmail);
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
      if (signup) {
        const name = String(form.get("name"));
        // From an invitation the address comes from the invitation, not from this field.
        const result = await signUpAction(invitedEmail ? { name, password, invitationId } : { name, password, email });
        setError(await finishSignUp(result, password, returnTo) ?? "");
        return;
      }
      const result = await authClient.signIn.email({ email, password });
      if (!result.error) {
        window.location.assign(returnTo);
        return;
      }
      setError("Sprawdź adres e-mail i hasło.");
    } catch {
      setError("Połączenie z aplikacją zostało przerwane. Spróbuj ponownie.");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <h1>{signup ? "Utwórz konto" : "Zaloguj się"}</h1>
      {invitationId && <p className="invitation-copy">Użyj adresu e-mail, na który wysłano zaproszenie.</p>}
      <form className="field-stack" method="post" onSubmit={submit}>
        {signup && <label>Imię<input name="name" autoComplete="given-name" maxLength={64} required /></label>}
        <label>Adres e-mail<input key={signup && invitedEmail ? "invited" : "any"} name="email" type="email" autoComplete="email"
          defaultValue={invitedEmail} readOnly={signup && Boolean(invitedEmail)} required /></label>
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
      {signupAvailable ? (
        <button type="button" className="quiet login-switch" disabled={pending} onClick={() => {
          setSignup(!signup);
          setError("");
        }}>
          {signup ? "Mam już konto" : "Utwórz konto"}
        </button>
      ) : (
        <p className="login-signup-note">Konto zakłada się z linku w zaproszeniu od domownika.</p>
      )}
      {startListSet && !signup && (
        <Link className="login-recovery-link section-link login-start-link" href="/logowanie/pierwsze-konto">Pierwsze konto na tej instancji</Link>
      )}
    </>
  );
}
