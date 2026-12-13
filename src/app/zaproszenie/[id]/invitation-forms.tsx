"use client";

import { useActionState, useState } from "react";
import { FormMessage } from "@/app/forms";
import { authClient } from "@/lib/auth-client";
import { acceptHouseholdInvitation } from "@/modules/households/actions";
import { invitationPath } from "@/modules/households/invitation-link";

export function VerifyInvitationEmail({ id, email, verificationFailed }: {
  id: string; email: string; verificationFailed?: "session" | "invalid";
}) {
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<{ error?: string; notice?: string }>({});

  async function sendVerification() {
    setPending(true);
    setState({});
    try {
      const { error } = await authClient.sendVerificationEmail({ email, callbackURL: invitationPath(id) });
      if (error) throw new Error();
      setState({ notice: "Sprawdź pocztę i otwórz link potwierdzający adres." });
    } catch {
      setState({ error: "Nie udało się wysłać wiadomości. Spróbuj ponownie za chwilę." });
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="field-stack">
      <p>Potwierdź swój adres e-mail, aby przyjąć zaproszenie.</p>
      {verificationFailed && <p role="alert" className="form-error">{verificationFailed === "session"
        ? "Link potwierdzający działa tylko w przeglądarce zalogowanej na to konto. Otwórz go tutaj albo poproś o nowy."
        : "Link potwierdzający jest nieprawidłowy lub wygasł. Poproś o nowy."}</p>}
      <FormMessage state={state} />
      <button className="primary" type="button" disabled={pending} onClick={sendVerification}>
        {pending ? "Wysyłanie…" : "Wyślij link potwierdzający"}
      </button>
    </div>
  );
}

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
