"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { APP_INVITATION_SECRET_PARAM } from "@/modules/registration/app-invitation-link";
import { appInvitationEmailAction, signUpAction } from "../actions";
import { forgetFragmentSecret, useFragmentSecret } from "../fragment-secret";
import { finishSignUp } from "../sign-up-client";

/** Where this tab keeps the secret from the link (also across signing out first). */
export const APP_INVITATION_STORAGE_KEY = "zaproszenie-do-aplikacji";
type InvitationLink = { state: "loading" } | { state: "invalid" } | { state: "ready"; secret: string; email: string };

/** The secret from the link's fragment, and the address it is for, which the server tells (reading spends nothing). */
function useAppInvitation() {
  const secret = useFragmentSecret(APP_INVITATION_SECRET_PARAM, APP_INVITATION_STORAGE_KEY);
  const [link, setLink] = useState<InvitationLink>({ state: "loading" });
  useEffect(() => {
    if (secret === undefined) return;
    if (secret === null) {
      setLink({ state: "invalid" });
      return;
    }
    let current = true;
    setLink({ state: "loading" });
    appInvitationEmailAction(secret).then(
      (email) => { if (current) setLink(email ? { state: "ready", secret, email } : { state: "invalid" }); },
      () => { if (current) setLink({ state: "invalid" }); },
    );
    return () => { current = false; };
  }, [secret]);
  return [link, setLink] as const;
}

function Expired() {
  return (
    <>
      <h1>Załóż konto</h1>
      <p role="alert">Link jest nieprawidłowy, wygasł albo został już użyty. Poproś osobę, która Cię zaprosiła, o nowe zaproszenie.</p>
      <Link className="login-switch section-link" href="/logowanie">Mam już konto</Link>
    </>
  );
}

export function AppInvitationForm() {
  const [link, setLink] = useAppInvitation();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  if (link.state === "loading") return <><h1>Załóż konto</h1><p role="status">Sprawdzanie zaproszenia…</p></>;
  if (link.state === "invalid") return <Expired />;
  const { secret, email } = link;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password"));
    setPending(true);
    setError("");
    try {
      const result = await signUpAction({ name: String(form.get("name")), password, appInvitationSecret: secret });
      if (!result.ok && result.reason === "denied") {
        // The link ran out, was used or canceled while the form was open.
        forgetFragmentSecret(APP_INVITATION_STORAGE_KEY);
        setLink({ state: "invalid" });
        return;
      }
      if (result.ok) forgetFragmentSecret(APP_INVITATION_STORAGE_KEY);
      // A new account has no household yet: that page starts with creating one.
      setError(await finishSignUp(result, password, "/gospodarstwo") ?? "");
    } catch {
      setError("Połączenie z aplikacją zostało przerwane. Spróbuj ponownie.");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <h1>Załóż konto</h1>
      <p className="invitation-copy">Zaproszenie do Life OS. Po założeniu konta utworzysz własne gospodarstwo.</p>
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
