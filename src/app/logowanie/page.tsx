import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth, pendingInvitationEmail } from "@/lib/auth";
import { registrationPolicy } from "@/lib/registration";
import { invitationIdSchema, invitationPath } from "@/modules/households/invitation-link";
import { LoginForm } from "./login-form";
import { recoveryPaths } from "./recovery-paths";

// `?zaproszenie=` carries the invitation id, which is the proof for creating an account: never send it onwards.
export const metadata = { referrer: "no-referrer" as const };

export default async function LoginPage({ searchParams }: {
  searchParams: Promise<{ zaproszenie?: string | string[] }>;
}) {
  const invite = invitationIdSchema.safeParse((await searchParams).zaproszenie);
  const returnTo = invite.success ? invitationPath(invite.data) : "/";
  const session = await auth.api.getSession({ headers: await headers() });
  if (session) redirect(returnTo);

  // The link went to the invited address, so whoever holds it may see that address: it is the address the account gets.
  const invitedEmail = invite.success ? await pendingInvitationEmail(invite.data) : undefined;
  const policy = registrationPolicy();
  return <LoginForm returnTo={returnTo} invitationId={invite.success ? invite.data : undefined} invitedEmail={invitedEmail}
    openRegistration={policy.open} firstAccountAvailable={policy.admins.size > 0}
    recoveryPath={recoveryPaths(invite.data).request} />;
}
