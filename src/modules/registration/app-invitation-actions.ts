"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { auth } from "../../lib/auth";
import { APP_INVITATIONS_PATH } from "./app-invitation-link";
import { cancelAppInvitation, sendAppInvitation, type SendResult } from "./app-invitations";

type FormState = { error?: string; notice?: string };

/** Every action reads the session itself; the service functions refuse anyone but an instance administrator. */
async function signedInUser() {
  return (await auth.api.getSession({ headers: await headers() }))?.user;
}

const sendErrors: Record<Exclude<SendResult, { ok: true }>["reason"], string> = {
  forbidden: "Zaproszenia do aplikacji może wysyłać administrator instancji.",
  invalid: "Sprawdź adres e-mail i spróbuj ponownie.",
  exists: "Ten adres ma już konto w Life OS. Zaproś tę osobę do gospodarstwa w ustawieniach gospodarstwa.",
  limit: "Wysłano już dziś dużo zaproszeń. Spróbuj ponownie jutro.",
  mail: "Zaproszenie zapisano, ale nie udało się wysłać wiadomości. Wyślij je ponownie.",
};

async function send(email: FormDataEntryValue | null, notice: string): Promise<FormState> {
  const result = await sendAppInvitation(await signedInUser(), email);
  if (result.ok || result.reason === "mail") revalidatePath(APP_INVITATIONS_PATH);
  return result.ok ? { notice } : { error: sendErrors[result.reason] };
}

export async function inviteToAppAction(_: FormState, form: FormData): Promise<FormState> {
  return send(form.get("email"), "Wysłano zaproszenie.");
}

export type RowState = FormState & { intent?: "resend" | "cancel" };

/**
 * „Wyślij ponownie” and „Anuluj” of a pending invitation (the button's `intent`). One action for the whole list, so its
 * last result is shown in one place above the list, which stays when the row goes away.
 */
export async function appInvitationRowAction(_: RowState, form: FormData): Promise<RowState> {
  const email = form.get("email");
  if (form.get("intent") === "resend") {
    // A new secret replaces the previous one: the link from the earlier e-mail stops working.
    return { intent: "resend", ...await send(email, `Wysłano zaproszenie ponownie na ${String(email)}. Poprzedni link już nie działa.`) };
  }
  const result = await cancelAppInvitation(await signedInUser(), email);
  if (!result.ok) {
    return { intent: "cancel", error: result.reason === "forbidden" ? sendErrors.forbidden : "To zaproszenie nie oczekuje już na przyjęcie." };
  }
  revalidatePath(APP_INVITATIONS_PATH);
  return { intent: "cancel", notice: `Anulowano zaproszenie dla ${String(email)}.` };
}
