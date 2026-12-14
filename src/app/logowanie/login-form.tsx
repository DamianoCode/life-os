"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";
import { INVITATION_SECRET_PARAM } from "@/modules/households/invitation-link";
import { signUpAction } from "./actions";
import { finishSignUp } from "./sign-up-client";

/**
 * The invitation e-mail carries its sign-up secret in the URL fragment, which never reaches the server.
 * Kept for this tab only, so "Nie pamiętam hasła" and back does not lose it, and removed from the address bar.
 */
function useInvitationSecret(invitationId?: string) {
  const [secret, setSecret] = useState<string>();
  useEffect(() => {
    if (!invitationId) return;
    const key = `zaproszenie:${invitationId}`;
    const fromLink = new URLSearchParams(window.location.hash.slice(1)).get(INVITATION_SECRET_PARAM);
    if (fromLink) {
      sessionStorage.setItem(key, fromLink);
      history.replaceState(history.state, "", window.location.pathname + window.location.search);
    }
    setSecret(fromLink ?? sessionStorage.getItem(key) ?? undefined);
  }, [invitationId]);
  return secret;
}

export function LoginForm({ returnTo, invitationId, invitedEmail, openRegistration, startListSet, recoveryPath }: {
  returnTo: string;
  /** From `?zaproszenie=`: names the invitation; the e-mail's secret is the proof for creating an account. */
  invitationId?: string;
  /** Set only while that invitation is pending: the account is created for this address. */
  invitedEmail?: string;
  openRegistration: boolean;
  startListSet: boolean;
  recoveryPath: string;
}) {
  const invitationSecret = useInvitationSecret(invitationId);
  const signupAvailable = openRegistration || Boolean(invitedEmail && invitationSecret);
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
        const result = await signUpAction(invitedEmail
          ? { name, password, invitationId, invitationSecret }
          : { name, password, email });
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
      {invitationId && (invitedEmail
        ? <p className="invitation-copy">Użyj adresu e-mail, na który wysłano zaproszenie.</p>
        : <p className="invitation-copy" role="status">To zaproszenie wygasło albo nie jest już aktywne. Poproś domownika o nowy link. Jeśli masz już konto, możesz się zalogować.</p>)}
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
