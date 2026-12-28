"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "../../../lib/auth";
import { requiredEnv } from "../../../lib/env";
import { createCalendarFeed, disableCalendarFeed } from "./service";
import { feedUrl } from "./token";

/** `url` only in the answer to "Utwórz link": the token is never stored, so it is shown this once. */
export type CalendarFeedFormState = { url?: string; notice?: string; error?: string };

const staleFeedForm = "Link zmienił się w międzyczasie, np. po odświeżeniu strony albo w innej karcie. Sprawdź jego stan poniżej i spróbuj ponownie.";

/**
 * Create, replace or disable the person's link. `version` is the link state the page showed (`feedVersion`): a form
 * sent again (a refresh after "Utwórz link" without JavaScript) or from an older tab changes nothing.
 */
export async function calendarFeedAction(_: CalendarFeedFormState, form: FormData): Promise<CalendarFeedFormState> {
  const requestHeaders = await headers();
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session) redirect("/logowanie");
  const intent = form.get("intent");
  const version = form.get("version");
  if (typeof version !== "string") return { error: "Nieznana akcja." };
  if (intent === "create" || intent === "rotate") {
    const token = await createCalendarFeed(session.user.id, version,
      async () => await auth.api.getSession({ headers: requestHeaders }) !== null);
    revalidatePath("/kalendarz/subskrypcja");
    if (!token) return { error: staleFeedForm };
    // The public address comes from the configured URL, never from the request's Host header.
    return { url: feedUrl(requiredEnv("BETTER_AUTH_URL"), token), notice: intent === "create" ? "Utworzono link." : "Utworzono nowy link. Poprzedni już nie działa." };
  }
  if (intent === "disable") {
    const done = await disableCalendarFeed(session.user.id, version);
    revalidatePath("/kalendarz/subskrypcja");
    if (!done) return { error: staleFeedForm };
    return { notice: "Wyłączono link. Kalendarze, które go subskrybowały, nie pobiorą już nowych zmian." };
  }
  return { error: "Nieznana akcja." };
}
