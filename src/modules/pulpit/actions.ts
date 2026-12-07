"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { resetDashboardLayout, saveDashboardLayout } from "./layout";
import { dashboardLayoutSchema } from "./validation";

export type FormState = { error?: string; notice?: string };

async function currentUserId() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/logowanie");
  return session.user.id;
}

export async function saveDashboardLayoutAction(_: FormState, form: FormData): Promise<FormState> {
  const userId = await currentUserId();
  const input = dashboardLayoutSchema.safeParse(form.getAll("widgets"));
  if (!input.success) return { error: "Nieprawidłowy układ Pulpitu." };

  await saveDashboardLayout(userId, input.data);
  revalidatePath("/");
  return { notice: "Zapisano układ Pulpitu." };
}

export async function resetDashboardLayoutAction(_: FormState, _form: FormData): Promise<FormState> {
  const userId = await currentUserId();
  await resetDashboardLayout(userId);
  revalidatePath("/");
  return { notice: "Przywrócono domyślny układ." };
}
