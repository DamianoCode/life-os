"use server";

import { parseSetCookieHeader, toCookieOptions } from "better-auth/cookies";
import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { changeName, changePassword, endCalendarLink, revokeDevice, revokeOtherDevices, type CalendarLink } from "./service";

export type AccountFormState = { error?: string; notice?: string; field?: "current" | "next" | "confirmation" };

async function signedIn() {
  const requestHeaders = await headers();
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session) redirect("/logowanie");
  return { requestHeaders, user: session.user, sessionId: session.session.id };
}

/** What the ticked "Wyłącz też link kalendarza" did, after the rest of the notice. */
function calendarNotice(form: FormData, calendar: CalendarLink) {
  if (!form.has("disableCalendar") || calendar === "none") return "";
  return calendar === "disabled" ? " Link kalendarza jest wyłączony."
    : " Linku kalendarza nie udało się wyłączyć. Wyłącz go w Kalendarzu, na stronie „Subskrybuj w innym kalendarzu”.";
}

export async function changeNameAction(_: AccountFormState, form: FormData): Promise<AccountFormState> {
  const { requestHeaders } = await signedIn();
  if (!await changeName(requestHeaders, form.get("name"))) return { error: "Imię musi mieć od 1 do 64 znaków." };
  // The name is on every screen: the menu, tasks, the budget.
  revalidatePath("/", "layout");
  return { notice: "Zapisano imię." };
}

export async function changePasswordAction(_: AccountFormState, form: FormData): Promise<AccountFormState> {
  const { requestHeaders, user } = await signedIn();
  const revokeOthers = form.get("revokeOthers") === "on";
  const result = await changePassword(requestHeaders, user, {
    current: form.get("current"), next: form.get("next"), confirmation: form.get("confirmation"), revokeOthers, disableCalendar: form.has("disableCalendar"),
  });
  if (!result.ok) {
    switch (result.reason) {
      case "length": return { field: "next", error: "Nowe hasło musi mieć od 12 do 128 znaków." };
      case "mismatch": return { field: "confirmation", error: "Hasła się różnią." };
      case "same": return { field: "next", error: "Nowe hasło musi być inne niż obecne." };
      case "wrong": return { field: "current", error: "Obecne hasło jest nieprawidłowe." };
      case "limit": return { error: `Za dużo prób zmiany hasła. Spróbuj ponownie za ${Math.ceil(result.retryAfterMs / 60_000)} min.` };
      case "signed-out": redirect("/logowanie");
    }
  }
  // `auth.api` cannot set the browser's cookies itself; ending the other sessions replaced this one as well.
  const store = await cookies();
  for (const [name, cookie] of parseSetCookieHeader(result.headers.getSetCookie().join(", "))) {
    store.set(name, cookie.value, toCookieOptions(cookie));
  }
  revalidatePath("/konto");
  const notice = revokeOthers ? "Zmieniono hasło. Pozostałe urządzenia są wylogowane." : "Zmieniono hasło.";
  return { notice: notice + calendarNotice(form, result.calendar) };
}

/** "Wyloguj" by one device (`device`: the session's id) and "Wyloguj pozostałe" (`others`). */
export async function revokeDevicesAction(_: AccountFormState, form: FormData): Promise<AccountFormState> {
  const { requestHeaders, user, sessionId } = await signedIn();
  if (form.has("others")) {
    await revokeOtherDevices(requestHeaders);
    const calendar = form.has("disableCalendar") ? await endCalendarLink(user.id) : "none";
    revalidatePath("/konto");
    return { notice: `Wylogowano pozostałe urządzenia.${calendarNotice(form, calendar)}` };
  }
  const result = await revokeDevice(requestHeaders, { userId: user.id, sessionId }, form.get("device"));
  revalidatePath("/konto");
  if (result === "current") return { error: "To urządzenie wylogujesz przyciskiem „Wyloguj” w menu." };
  return { notice: result === "revoked" ? "Wylogowano urządzenie." : "To urządzenie jest już wylogowane." };
}
