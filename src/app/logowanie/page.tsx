import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { invitationIdSchema, invitationPath } from "@/modules/households/invitation-link";
import { LoginForm } from "./login-form";

export default async function LoginPage({ searchParams }: {
  searchParams: Promise<{ zaproszenie?: string | string[] }>;
}) {
  const invite = invitationIdSchema.safeParse((await searchParams).zaproszenie);
  const returnTo = invite.success ? invitationPath(invite.data) : "/";
  const session = await auth.api.getSession({ headers: await headers() });
  if (session) redirect(returnTo);

  return (
    <main className="login-screen">
      <section className="login-panel">
        <p className="wordmark">Life OS</p>
        <LoginForm returnTo={returnTo} fromInvitation={invite.success} />
      </section>
    </main>
  );
}
