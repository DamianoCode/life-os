"use client";

import { useActionState, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { clearCaptureData, hasCaptureData } from "@/modules/capture/draft";
import { clearAccountChanges, countAccountChanges, hasStoredChanges, safeStorage } from "@/modules/kitchen/changes/queue";
import { clearRecent, hasRecent } from "@/modules/search/recent";
import { createHouseholdAction } from "./actions";
import { forgetPush } from "./_notifications/push-client";
import { forgetSavedList } from "./_offline/saved-list";
import { waitingLabel } from "./_shopping/sync-text";
import { StrokeIcon } from "./icons";

export function FormMessage({ state }: { state: { error?: string; notice?: string } }) {
  if (state.error) return <p role="alert" className="form-error">{state.error}</p>;
  if (state.notice) return <p role="status" className="form-notice">{state.notice}</p>;
  return null;
}

/**
 * Signs out. Shopping list changes not sent yet stay on the device and belong to this account, so signing out asks first
 * and then removes them, together with the list saved for opening without a connection the draft of "Dodaj cokolwiek" and
 * the search results opened last: the next person on this device must not find them.
 */
export function LogOutButton({ returnTo = "/logowanie", inShell = false }: { returnTo?: string; /** In the frame: with an icon, which in the sidebar stands alone. */ inShell?: boolean }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [waiting, setWaiting] = useState(0);

  async function logOut(confirmed: boolean) {
    setPending(true);
    setError("");
    try {
      const storage = safeStorage(() => window.localStorage);
      let userId: string | undefined;
      if (hasStoredChanges(storage) || hasCaptureData(storage) || hasRecent(storage)) {
        // The page may be older than the session: whose changes these are is the session's to say.
        const session = await authClient.getSession();
        if (session.error) throw new Error();
        userId = session.data?.user.id;
        const count = userId ? countAccountChanges(storage, userId) : 0;
        if (count > 0 && !confirmed) {
          setWaiting(count);
          setPending(false);
          return;
        }
      }
      const result = await authClient.signOut();
      if (result.error) throw new Error();
      if (userId) {
        clearAccountChanges(storage, userId);
        clearCaptureData(storage, userId);
        clearRecent(storage, userId);
      }
      // The session took the server's side of the notifications with it; this is the browser's.
      await Promise.all([forgetSavedList(), forgetPush()]);
      window.location.assign(returnTo);
    } catch {
      setError("Nie udało się wylogować. Spróbuj ponownie.");
      setPending(false);
    }
  }

  return (
    <div>
      {waiting > 0 ? (
        <div className="logout-confirm" role="group" aria-label="Potwierdź wylogowanie">
          <p role="alert">Lista zakupów: {waitingLabel(waiting)} na wysłanie. Wylogowanie usunie je z tego urządzenia.</p>
          <button type="button" className="quiet" disabled={pending} onClick={() => logOut(true)}>Wyloguj i usuń</button>
          <button type="button" className="quiet" disabled={pending} onClick={() => setWaiting(0)}>Zostań</button>
        </div>
      ) : (
        <button type="button" className={inShell ? "quiet shell-log-out" : "quiet"} title={inShell ? "Wyloguj" : undefined} disabled={pending} onClick={() => logOut(false)}>
          {inShell && <StrokeIcon><path d="M13.5 5h-7v14h7M10.5 12H20M16.5 8.5 20 12l-3.5 3.5" /></StrokeIcon>}
          <span>Wyloguj</span>
        </button>
      )}
      {error && <p role="alert" className="form-error">{error}</p>}
    </div>
  );
}

export function CreateHouseholdForm() {
  const [state, action, pending] = useActionState(createHouseholdAction, {});
  return (
    <form action={action} className="field-stack">
      <label>Nazwa gospodarstwa<input name="name" minLength={2} maxLength={64} required /></label>
      <FormMessage state={state} />
      <button className="secondary" disabled={pending}>Utwórz gospodarstwo</button>
    </form>
  );
}
