"use client";

import { useActionState } from "react";
import { cancelAppInvitationAction, inviteToAppAction, resendAppInvitationAction } from "@/modules/registration/app-invitation-actions";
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

export function AppInvitationActions({ email }: { email: string }) {
  const [resent, resend, resending] = useActionState(resendAppInvitationAction, {});
  const [canceled, cancel, canceling] = useActionState(cancelAppInvitationAction, {});
  const pending = resending || canceling;
  return (
    <div className="app-invitation-actions">
      <form action={resend}>
        <input type="hidden" name="email" value={email} />
        <button className="quiet" disabled={pending} aria-label={`Wyślij ponownie — ${email}`}>Wyślij ponownie</button>
      </form>
      <form action={cancel}>
        <input type="hidden" name="email" value={email} />
        <button className="quiet" disabled={pending} aria-label={`Anuluj — ${email}`}>Anuluj</button>
      </form>
      <FormMessage state={canceled.error || canceled.notice ? canceled : resent} />
    </div>
  );
}
