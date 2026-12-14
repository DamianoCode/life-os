import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { APP_INVITATION_PATH, APP_INVITATION_SECRET_PARAM } from "@/modules/registration/app-invitation-link";
import { SignedInNotice } from "../signed-in-notice";
import { APP_INVITATION_STORAGE_KEY, AppInvitationForm } from "./app-invitation-form";

// The secret travels in the fragment (never sent here); the page keeps no Referer anyway, like the other sign-up links.
export const metadata = { title: "Załóż konto · Life OS", referrer: "no-referrer" as const };

export default async function AppInvitationPage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (session) {
    return <SignedInNotice name={session.user.name} email={session.user.email} returnTo={APP_INVITATION_PATH}
      fragmentSecret={{ param: APP_INVITATION_SECRET_PARAM, storageKey: APP_INVITATION_STORAGE_KEY }} />;
  }
  return <AppInvitationForm />;
}
