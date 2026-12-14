import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { AppInvitationForm } from "./app-invitation-form";

// The secret travels in the fragment (never sent here); the page keeps no Referer anyway, like the other sign-up links.
export const metadata = { title: "Załóż konto · Life OS", referrer: "no-referrer" as const };

export default async function AppInvitationPage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (session) redirect("/");
  return <AppInvitationForm />;
}
