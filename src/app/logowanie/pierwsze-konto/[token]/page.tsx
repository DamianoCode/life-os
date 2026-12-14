import Link from "next/link";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { startLinkPath, startTokenEmail } from "@/modules/registration/service";
import { SignedInNotice } from "../../signed-in-notice";
import { StartAccountForm } from "./start-account-form";

// The token is the proof for creating the account: never send it onwards. Opening the page does not spend it.
export const metadata = { title: "Załóż konto · Life OS", referrer: "no-referrer" as const };

export default async function StartAccountPage({ params }: { params: Promise<{ token: string }> }) {
  const session = await auth.api.getSession({ headers: await headers() });
  const { token } = await params;
  // Nothing is read about the token for a signed-in browser; after signing out the same link shows its form.
  if (session) return <SignedInNotice name={session.user.name} email={session.user.email} returnTo={startLinkPath(encodeURIComponent(token))} />;
  const email = await startTokenEmail(token);
  if (!email) {
    return (
      <>
        <h1>Załóż konto</h1>
        <p>Link jest nieprawidłowy, wygasł albo został już użyty.</p>
        <Link className="login-switch section-link" href="/logowanie/pierwsze-konto">Wyślij nowy link</Link>
      </>
    );
  }
  return <StartAccountForm token={token} email={email} />;
}
