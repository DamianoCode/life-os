"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { chooseCards } from "./cards";
import { getDashboardLayout, resetDashboardLayout, saveDashboardLayout } from "./layout";
import { chosenCardsSchema, dashboardLayoutSchema } from "./validation";

export type FormState = { error?: string };

async function currentUserId() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/logowanie");
  return session.user.id;
}

function readLayout(form: FormData) {
  try {
    return dashboardLayoutSchema.safeParse(JSON.parse(String(form.get("layout"))));
  } catch {
    return { success: false } as const;
  }
}

/** The whole arrangement, from the editor on the Pulpit. */
export async function saveDashboardLayoutAction(_: FormState, form: FormData): Promise<FormState> {
  const userId = await currentUserId();
  const input = readLayout(form);
  if (!input.success) return { error: "Nie udało się zapisać układu. Odśwież stronę i spróbuj ponownie." };

  await saveDashboardLayout(userId, input.data);
  revalidatePath("/");
  return {};
}

/** Which cards to show, from the form for browsers without JavaScript. They find their places by themselves. */
export async function chooseCardsAction(form: FormData): Promise<void> {
  const userId = await currentUserId();
  const input = chosenCardsSchema.safeParse(form.getAll("widgets"));
  if (form.get("intent") === "default") await resetDashboardLayout(userId);
  else if (input.success) await saveDashboardLayout(userId, chooseCards(await getDashboardLayout(userId), input.data));
  revalidatePath("/");
  const household = form.get("dom");
  redirect(typeof household === "string" && household ? `/?dom=${encodeURIComponent(household)}` : "/");
}
