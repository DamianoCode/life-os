import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth, pendingInvitationEmail } from "@/lib/auth";
import { registrationPolicy } from "@/lib/registration";
import { RETURN_PARAM, safeReturnPath } from "@/lib/return-path";
import { invitationIdSchema, invitationPath } from "@/modules/households/invitation-link";
import { LoginForm } from "./login-form";
import { recoveryPaths } from "./recovery-paths";

// `?zaproszenie=` carries the invitation id, which is the proof for creating an account: never send it onwards.
export const metadata = { referrer: "no-referrer" as const };

export default async function LoginPage({ searchParams }: {
  searchParams: Promise<{ zaproszenie?: string | string[]; [RETURN_PARAM]?: string | string[] }>;
}) {
  const params = await searchParams;
  const invite = invitationIdSchema.safeParse(params.zaproszenie);
  // An invitation wins; otherwise `?powrot=` when it is one of the app's returnable pages.
  const returnTo = invite.success ? invitationPath(invite.data) : safeReturnPath(params[RETURN_PARAM]) ?? "/";
  const session = await auth.api.getSession({ headers: await headers() });
  if (session) redirect(returnTo);

  // The link went to the invited address, so whoever holds it may see that address: it is the address the account gets.
  const invitedEmail = invite.success ? await pendingInvitationEmail(invite.data) : undefined;
  const policy = registrationPolicy();
  return <LoginForm returnTo={returnTo} invitationId={invite.success ? invite.data : undefined} invitedEmail={invitedEmail}
    openRegistration={policy.open} firstAccountAvailable={policy.admins.size > 0}
    recoveryPath={recoveryPaths(invite.data).request} />;
}
