"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { createRateLimiter } from "@/lib/rate-limit";
import { pushKeys } from "./config";
import { testMessage } from "./message";
import { sendPush } from "./send";
import { saveSettings } from "./settings";
import { settingsSchema } from "./settings-form";
import { findSubscription, removeSubscription } from "./subscriptions";

export type NotificationFormState = { error?: string; notice?: string };

async function currentUserId() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/logowanie");
  return session.user.id;
}

export async function saveSettingsAction(_: NotificationFormState, form: FormData): Promise<NotificationFormState> {
  const userId = await currentUserId();
  const input = settingsSchema.safeParse({
    on: form.getAll("on"), digestTime: form.get("digestTime"),
    reviewWeekday: form.get("reviewWeekday") ?? undefined, reviewTime: form.get("reviewTime") ?? undefined,
    quiet: form.has("quiet") ? { from: form.get("quietFrom"), to: form.get("quietTo") } : null,
    hideContent: form.has("hideContent"),
  });
  if (!input.success) return { error: input.error.issues[0]?.message ?? "Sprawdź ustawienia powiadomień." };
  await saveSettings(userId, input.data);
  revalidatePath("/konto");
  return { notice: "Zapisano ustawienia powiadomień." };
}

const tests = createRateLimiter([{ max: 5, windowMs: 10 * 60_000 }]);

/** "Wyślij próbne", to the browser that asks. `off`: it does not get notifications any more. */
export async function sendTestAction(endpoint: string): Promise<NotificationFormState & { off?: true }> {
  const userId = await currentUserId();
  if (!pushKeys()) return { error: "Powiadomienia są wyłączone na tej instancji." };
  const browser = typeof endpoint === "string" ? await findSubscription(userId, endpoint) : null;
  if (!browser) return { error: "To urządzenie nie dostaje już powiadomień. Włącz je ponownie.", off: true };
  if (!tests.take(userId).allowed) return { error: "Za dużo prób. Spróbuj ponownie za kilka minut." };
  const now = new Date();
  const result = await sendPush(browser, {
    key: `test:${browser.id}`, userId, message: testMessage, expiresAt: new Date(now.getTime() + 5 * 60_000), urgent: true, now,
  });
  if (result.outcome === "sent") return { notice: "Wysłano. Powiadomienie powinno przyjść w ciągu kilku sekund." };
  if (result.outcome === "retry") return { error: "Usługa powiadomień nie odpowiada. Spróbuj ponownie później." };
  await removeSubscription(userId, browser.endpoint);
  return { error: "Przeglądarka wyłączyła powiadomienia na tym urządzeniu. Włącz je ponownie.", off: true };
}
