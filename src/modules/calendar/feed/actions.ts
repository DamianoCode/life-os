"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "../../../lib/auth";
import { requiredEnv } from "../../../lib/env";
import { createCalendarFeed, disableCalendarFeed } from "./service";
import { feedUrls } from "./token";

/** `urls` only in the answer to "Utwórz link": the token is never stored, so it is shown this once. */
export type CalendarFeedFormState = { urls?: { https: string; webcal: string }; notice?: string; error?: string };

export async function calendarFeedAction(_: CalendarFeedFormState, form: FormData): Promise<CalendarFeedFormState> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/logowanie");
  const intent = form.get("intent");
  if (intent === "create") {
    const token = await createCalendarFeed(session.user.id);
    revalidatePath("/kalendarz/subskrypcja");
    // The public address comes from the configured URL, never from the request's Host header.
    return { urls: feedUrls(requiredEnv("BETTER_AUTH_URL"), token), notice: "Utworzono link. Skopiuj go teraz: później go nie zobaczysz." };
  }
  if (intent === "disable") {
    await disableCalendarFeed(session.user.id);
    revalidatePath("/kalendarz/subskrypcja");
    return { notice: "Wyłączono link. Kalendarze, które go subskrybowały, przestaną się odświeżać." };
  }
  return { error: "Nieznana akcja." };
}
