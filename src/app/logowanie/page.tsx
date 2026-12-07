import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { invitationIdSchema, invitationPath } from "@/modules/households/invitation-link";
import { LoginForm } from "./login-form";
import { recoveryPaths } from "./recovery-paths";

export default async function LoginPage({ searchParams }: {
  searchParams: Promise<{ zaproszenie?: string | string[] }>;
}) {
  const invite = invitationIdSchema.safeParse((await searchParams).zaproszenie);
  const returnTo = invite.success ? invitationPath(invite.data) : "/zadania";
  const session = await auth.api.getSession({ headers: await headers() });
  if (session) redirect(returnTo);

  return <LoginForm returnTo={returnTo} fromInvitation={invite.success}
    recoveryPath={recoveryPaths(invite.data).request} />;
}
