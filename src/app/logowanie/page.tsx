import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth, pendingInvitationEmail } from "@/lib/auth";
import { registrationPolicy, signupOffered } from "@/lib/registration";
import { invitationIdSchema, invitationPath } from "@/modules/households/invitation-link";
import { LoginForm } from "./login-form";
import { recoveryPaths } from "./recovery-paths";

export default async function LoginPage({ searchParams }: {
  searchParams: Promise<{ zaproszenie?: string | string[] }>;
}) {
  const invite = invitationIdSchema.safeParse((await searchParams).zaproszenie);
  const returnTo = invite.success ? invitationPath(invite.data) : "/";
  const session = await auth.api.getSession({ headers: await headers() });
  if (session) redirect(returnTo);

  // The link went to the invited address, so whoever holds it may see that address prefilled.
  const invitedEmail = invite.success ? await pendingInvitationEmail(invite.data) : undefined;
  return <LoginForm returnTo={returnTo} fromInvitation={invite.success} invitedEmail={invitedEmail}
    signupAvailable={signupOffered(registrationPolicy(), Boolean(invitedEmail))}
    recoveryPath={recoveryPaths(invite.data).request} />;
}
