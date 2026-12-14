"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { APP_INVITATION_SECRET_PARAM } from "@/modules/registration/app-invitation-link";
import { appInvitationEmailAction, signUpAction } from "../actions";
import { finishSignUp } from "../sign-up-client";

const storageKey = "zaproszenie-do-aplikacji";
type InvitationLink = { state: "loading" } | { state: "invalid" } | { state: "ready"; secret: string; email: string };

/**
 * The invitation e-mail carries the secret in the URL fragment, which never reaches the server. Kept for this tab only
 * (a reload does not lose it) and removed from the address bar; the server tells which address it is for.
 */
function useAppInvitation() {
  const [link, setLink] = useState<InvitationLink>({ state: "loading" });
  useEffect(() => {
    let current = 0;
    const read = () => {
      const call = ++current;
      const fromLink = new URLSearchParams(window.location.hash.slice(1)).get(APP_INVITATION_SECRET_PARAM);
      if (fromLink) {
        sessionStorage.setItem(storageKey, fromLink);
        history.replaceState(history.state, "", window.location.pathname + window.location.search);
      }
      const secret = fromLink ?? sessionStorage.getItem(storageKey);
      if (!secret) {
        setLink({ state: "invalid" });
        return;
      }
      setLink({ state: "loading" });
      appInvitationEmailAction(secret).then(
        (email) => { if (call === current) setLink(email ? { state: "ready", secret, email } : { state: "invalid" }); },
        () => { if (call === current) setLink({ state: "invalid" }); },
      );
    };
    read();
    // Another invitation link opened in this tab changes only the fragment, which does not reload the page.
    window.addEventListener("hashchange", read);
    return () => {
      current = -1;
      window.removeEventListener("hashchange", read);
    };
  }, []);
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
        sessionStorage.removeItem(storageKey);
        setLink({ state: "invalid" });
        return;
      }
      if (result.ok) sessionStorage.removeItem(storageKey);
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
