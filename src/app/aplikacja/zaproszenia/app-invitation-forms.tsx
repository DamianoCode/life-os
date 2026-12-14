"use client";

import { useActionState, useEffect, useRef } from "react";
import { appInvitationRowAction, inviteToAppAction } from "@/modules/registration/app-invitation-actions";
import { FormMessage } from "../../forms";

export function InviteToAppForm() {
  const [state, action, pending] = useActionState(inviteToAppAction, {});
  return (
    <form action={action} className="field-stack">
      <label>Adres e-mail osoby zapraszanej<input name="email" type="email" autoComplete="off" maxLength={254} required /></label>
      <FormMessage state={state} />
      <button className="secondary" disabled={pending}>{pending ? "Wysyłanie…" : "Wyślij zaproszenie"}</button>
    </form>
  );
}

/**
 * Pending invitations with one status area above them. Every row's buttons share one action, so the area always shows
 * the latest result (an earlier error never hides a later success) and stays when a canceled row disappears.
 * After a cancel, focus moves to the list heading instead of falling to the page.
 */
export function PendingAppInvitations({ invitations }: { invitations: { email: string; until: string }[] }) {
  const [state, action, pending] = useActionState(appInvitationRowAction, {});
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (state.intent === "cancel") heading.current?.focus();
  }, [state]);

  return (
    <>
      <h3 ref={heading} tabIndex={-1} id="app-invitations-pending">Oczekujące zaproszenia</h3>
      <div className="app-invitations-status" role="status" aria-live="polite">
        {state.error && <p className="form-error">{state.error}</p>}
        {state.notice && <p className="form-notice">{state.notice}</p>}
      </div>
      {invitations.length === 0 ? <p className="household-note">Brak oczekujących zaproszeń.</p> : (
        <ul className="membership-list" aria-labelledby="app-invitations-pending">
          {invitations.map(({ email, until }) => (
            <li key={email}>
              <div>
                <p>{email}</p>
                <p className="membership-email">Ważne do {until}</p>
              </div>
              <form action={action} className="app-invitation-actions">
                <input type="hidden" name="email" value={email} />
                <button className="quiet" name="intent" value="resend" disabled={pending} aria-label={`Wyślij ponownie — ${email}`}>Wyślij ponownie</button>
                <button className="quiet" name="intent" value="cancel" disabled={pending} aria-label={`Anuluj — ${email}`}>Anuluj</button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
