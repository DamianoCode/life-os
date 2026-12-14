"use client";

import { LogOutButton } from "../forms";
import { useFragmentSecret } from "./fragment-secret";

/**
 * A sign-up link opened in a browser that is signed in to some account. Instead of sending the person away, say who is
 * signed in and offer to sign out; the link's page then opens again with its form. A secret in the fragment is kept
 * for this tab first, so signing out does not lose it.
 */
export function SignedInNotice({ name, email, returnTo, fragmentSecret }: {
  name: string;
  email: string;
  returnTo: string;
  fragmentSecret?: { param: string; storageKey: string };
}) {
  useFragmentSecret(fragmentSecret?.param ?? "", fragmentSecret?.storageKey);
  return (
    <>
      <h1>Załóż konto</h1>
      <p className="invitation-copy" role="status">
        Jesteś zalogowany jako {name} ({email}). Wyloguj się, aby założyć konto z zaproszenia.
      </p>
      <LogOutButton returnTo={returnTo} />
    </>
  );
}
