"use client";

import { useActionState } from "react";
import { cancelHouseholdInvitation, inviteHouseholdMember, removeHouseholdMember } from "@/modules/households/actions";
import { FormMessage } from "./forms";

export function InviteHouseholdForm({ householdId }: { householdId: string }) {
  const [state, action, pending] = useActionState(inviteHouseholdMember, {});
  return (
    <form action={action} className="field-stack">
      <input type="hidden" name="householdId" value={householdId} />
      <label>Adres e-mail domownika<input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
      <FormMessage state={state} />
      <button className="secondary" disabled={pending}>{pending ? "Wysyłanie…" : "Wyślij zaproszenie"}</button>
    </form>
  );
}

export function HouseholdTargetForm({ kind, householdId, id, label }: {
  kind: "cancel" | "remove"; householdId: string; id: string; label: string;
}) {
  const cancel = kind === "cancel";
  const [state, action, pending] = useActionState(cancel ? cancelHouseholdInvitation : removeHouseholdMember, {});
  const button = cancel ? "Anuluj zaproszenie" : "Usuń domownika";
  return (
    <form action={action}>
      <input type="hidden" name="householdId" value={householdId} />
      <input type="hidden" name="id" value={id} />
      <button className="quiet" disabled={pending} aria-label={`${button} — ${label}`}>{button}</button>
      <FormMessage state={state} />
    </form>
  );
}
