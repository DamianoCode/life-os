import type { Metadata } from "next";
import { invitationIdSchema } from "@/modules/households/invitation-link";
import { recoveryPaths } from "../recovery-paths";
import { ResetPasswordForm } from "./reset-password-form";

export const metadata: Metadata = { title: "Ustaw nowe hasło · Life OS", referrer: "no-referrer" };

export default async function ResetPasswordPage({ searchParams }: {
  searchParams: Promise<{ token?: string | string[]; error?: string | string[]; zaproszenie?: string | string[] }>;
}) {
  const { token, error, zaproszenie } = await searchParams;
  const invite = invitationIdSchema.safeParse(zaproszenie);
  return <ResetPasswordForm token={!error && typeof token === "string" ? token : undefined}
    paths={recoveryPaths(invite.data)} />;
}
