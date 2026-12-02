"use server";

import { isAPIError } from "better-auth/api";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { invitation } from "@/db/auth-schema";
import { auth, authDb } from "@/lib/auth";
import { requiredEnv } from "@/lib/env";
import { sendMail } from "@/lib/mail";
import { invitationIdSchema, invitationLoginPath, invitationPath } from "./invitation-link";

type FormState = { error?: string; notice?: string };
const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));
const targetSchema = z.object({ householdId: invitationIdSchema, id: invitationIdSchema });

async function ownerHeaders(organizationId: string) {
  const requestHeaders = await headers();
  try {
    const { role } = await auth.api.getActiveMemberRole({ headers: requestHeaders, query: { organizationId } });
    return role.split(",").includes("owner") ? requestHeaders : null;
  } catch (error) {
    if (isAPIError(error) && [400, 401, 403].includes(error.statusCode)) return null;
    throw error;
  }
}

export async function inviteHouseholdMember(_: FormState, form: FormData): Promise<FormState> {
  const email = emailSchema.safeParse(form.get("email"));
  const household = invitationIdSchema.safeParse(form.get("householdId"));
  if (!email.success || !household.success) return { error: "Sprawdź adres e-mail i spróbuj ponownie." };

  const requestHeaders = await ownerHeaders(household.data);
  if (!requestHeaders) return { error: "Zaproszenia może wysyłać właściciel gospodarstwa." };

  let id: string;
  try {
    const invite = await auth.api.createInvitation({
      headers: requestHeaders,
      body: { organizationId: household.data, email: email.data, role: "member", resend: true },
    });
    id = invite.id;
  } catch (error) {
    if (isAPIError(error) && error.body?.code === "USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION") {
      return { error: "Ta osoba już należy do gospodarstwa." };
    }
    return { error: "Nie udało się utworzyć zaproszenia. Spróbuj ponownie." };
  }
  revalidatePath("/");

  try {
    const url = new URL(invitationPath(id), requiredEnv("BETTER_AUTH_URL"));
    await sendMail(
      email.data,
      "Life OS — zaproszenie do gospodarstwa",
      `Otrzymujesz zaproszenie do wspólnego gospodarstwa w Life OS. Otwórz link i użyj tego adresu e-mail. Link jest ważny przez 48 godzin.\n\n${url.href}`,
    );
    return { notice: "Wysłano zaproszenie." };
  } catch {
    return { error: "Zaproszenie zapisano, ale nie udało się wysłać wiadomości. Wyślij je ponownie na ten sam adres." };
  }
}

export async function cancelHouseholdInvitation(_: FormState, form: FormData): Promise<FormState> {
  const target = targetSchema.safeParse({ householdId: form.get("householdId"), id: form.get("id") });
  if (!target.success) return { error: "Zaproszenie jest niedostępne." };
  const { householdId, id } = target.data;
  const requestHeaders = await ownerHeaders(householdId);
  if (!requestHeaders) return { error: "Zaproszenia może anulować właściciel gospodarstwa." };

  try {
    // Both acceptance and cancellation must claim a still-pending invitation.
    const [canceled] = await authDb.update(invitation).set({ status: "canceled" }).where(and(
      eq(invitation.id, id),
      eq(invitation.organizationId, householdId),
      eq(invitation.status, "pending"),
    )).returning({ id: invitation.id });
    if (!canceled) {
      return { error: "Zaproszenie nie oczekuje już na przyjęcie." };
    }
  } catch {
    return { error: "Nie udało się anulować zaproszenia. Odśwież stronę i spróbuj ponownie." };
  }
  revalidatePath("/");
  return { notice: "Anulowano zaproszenie." };
}

export async function removeHouseholdMember(_: FormState, form: FormData): Promise<FormState> {
  const target = targetSchema.safeParse({ householdId: form.get("householdId"), id: form.get("id") });
  if (!target.success) return { error: "Domownik jest niedostępny." };
  const { householdId, id } = target.data;
  const requestHeaders = await ownerHeaders(householdId);
  if (!requestHeaders) return { error: "Domowników może usuwać właściciel gospodarstwa." };

  try {
    const { members } = await auth.api.listMembers({
      headers: requestHeaders,
      query: { organizationId: householdId, filterField: "id", filterValue: id },
    });
    const targetMember = members.find((member) => member.id === id && member.role === "member");
    if (!targetMember) {
      return { error: "Ten domownik nie jest już dostępny do usunięcia." };
    }

    await authDb.update(invitation).set({ status: "canceled" }).where(and(
      eq(invitation.organizationId, householdId),
      eq(invitation.email, targetMember.user.email.toLowerCase()),
      eq(invitation.status, "pending"),
    ));
    await auth.api.removeMember({
      headers: requestHeaders,
      body: { organizationId: householdId, memberIdOrEmail: id },
    });
  } catch {
    return { error: "Nie udało się usunąć domownika. Odśwież stronę i spróbuj ponownie." };
  }
  revalidatePath("/");
  return { notice: "Usunięto domownika." };
}

export async function acceptHouseholdInvitation(_: FormState, form: FormData): Promise<FormState> {
  const id = invitationIdSchema.safeParse(form.get("id"));
  if (!id.success) return { error: "Zaproszenie jest niedostępne." };
  const requestHeaders = await headers();
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session) redirect(invitationLoginPath(id.data));

  let organizationId: string;
  try {
    const { invitation } = await auth.api.acceptInvitation({
      headers: requestHeaders,
      body: { invitationId: id.data },
    });
    organizationId = invitation.organizationId;
  } catch {
    return { error: "Nie można przyjąć tego zaproszenia. Sprawdź konto lub poproś o nowy link." };
  }
  revalidatePath("/");
  redirect(`/?dom=${encodeURIComponent(organizationId)}`);
}
