import { isAPIError } from "better-auth/api";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { LogOutButton } from "@/app/forms";
import { auth } from "@/lib/auth";
import { invitationIdSchema, invitationLoginPath } from "@/modules/households/invitation-link";
import { AcceptInvitationForm } from "./invitation-forms";
import { Wordmark } from "../../_brand/wordmark";

export const metadata = { title: "Zaproszenie do gospodarstwa", referrer: "no-referrer" as const };

export default async function InvitationPage({ params }: {
  params: Promise<{ id: string }>;
}) {
  const id = invitationIdSchema.safeParse((await params).id);
  if (!id.success) notFound();

  const requestHeaders = await headers();
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session) redirect(invitationLoginPath(id.data));

  // The id from the e-mail is the proof of access to the invited mailbox; Better Auth also requires the same address.
  let householdName: string | undefined;
  try {
    const invite = await auth.api.getInvitation({ headers: requestHeaders, query: { id: id.data } });
    householdName = invite.organizationName;
  } catch (error) {
    if (!isAPIError(error) || ![400, 403, 404].includes(error.statusCode)) throw error;
  }

  return (
    <main className="login-screen">
      <section className="login-panel">
        <Link className="wordmark-link" href="/"><Wordmark /></Link>
        <h1>Zaproszenie do gospodarstwa</h1>
        <p className="invitation-copy">Zalogowano jako <strong>{session.user.email}</strong>.</p>
        {householdName ? (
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
