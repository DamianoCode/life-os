import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { startTokenEmail } from "@/modules/registration/service";
import { StartAccountForm } from "./start-account-form";

// The token is the proof for creating the account: never send it onwards. Opening the page does not spend it.
export const metadata = { title: "Załóż konto · Life OS", referrer: "no-referrer" as const };

export default async function StartAccountPage({ params }: { params: Promise<{ token: string }> }) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (session) redirect("/");
  const { token } = await params;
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
