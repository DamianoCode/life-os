"use client";

import { useActionState } from "react";
import { FormMessage } from "@/app/forms";
import { acceptHouseholdInvitation } from "@/modules/households/actions";

export function AcceptInvitationForm({ id, householdName }: { id: string; householdName: string }) {
  const [state, action, pending] = useActionState(acceptHouseholdInvitation, {});
  return (
    <form action={action} className="field-stack">
      <p>Możesz dołączyć do gospodarstwa <strong>{householdName}</strong>.</p>
      <input type="hidden" name="id" value={id} />
      <FormMessage state={state} />
      <button className="primary" disabled={pending}>{pending ? "Dołączanie…" : "Dołącz do gospodarstwa"}</button>
    </form>
  );
}
