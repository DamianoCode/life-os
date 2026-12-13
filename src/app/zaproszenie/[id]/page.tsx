import { isAPIError } from "better-auth/api";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { LogOutButton } from "@/app/forms";
import { auth, VERIFY_IN_SESSION } from "@/lib/auth";
import { invitationIdSchema, invitationLoginPath } from "@/modules/households/invitation-link";
import { AcceptInvitationForm, VerifyInvitationEmail } from "./invitation-forms";

export const metadata = { title: "Zaproszenie do gospodarstwa", referrer: "no-referrer" as const };

export default async function InvitationPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string | string[] }>;
}) {
  const id = invitationIdSchema.safeParse((await params).id);
  if (!id.success) notFound();

  const requestHeaders = await headers();
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session) redirect(invitationLoginPath(id.data));

  const verificationError = (await searchParams).error;
  const verificationFailed = verificationError === VERIFY_IN_SESSION ? "session" : verificationError ? "invalid" : undefined;
  let householdName: string | undefined;
  let needsVerification = false;
  try {
    const invite = await auth.api.getInvitation({ headers: requestHeaders, query: { id: id.data } });
    householdName = invite.organizationName;
  } catch (error) {
    if (!isAPIError(error) || ![400, 403, 404].includes(error.statusCode)) throw error;
    needsVerification = error.body?.code === "EMAIL_VERIFICATION_REQUIRED_FOR_INVITATION";
  }

  return (
    <main className="login-screen">
      <section className="login-panel">
        <Link className="wordmark" href="/">Life OS</Link>
        <h1>Zaproszenie do gospodarstwa</h1>
        <p className="invitation-copy">Zalogowano jako <strong>{session.user.email}</strong>.</p>
        {needsVerification ? (
          <VerifyInvitationEmail id={id.data} email={session.user.email} verificationFailed={verificationFailed} />
        ) : householdName ? (
          <AcceptInvitationForm id={id.data} householdName={householdName} />
        ) : (
          <p>Zaproszenie jest niedostępne. Użyj zaproszonego adresu lub poproś właściciela o nowy link.</p>
        )}
        <div className="invitation-footer">
          <LogOutButton returnTo={invitationLoginPath(id.data)} />
          <Link href="/zadania">Wróć do zadań</Link>
        </div>
      </section>
    </main>
  );
}
