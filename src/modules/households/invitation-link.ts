import { z } from "zod";

export const invitationIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);

/** Invitation e-mails one person may send in 24 hours, resends included. */
export const householdInvitationsPerDay = 20;

export function invitationPath(id: string) {
  return `/zaproszenie/${encodeURIComponent(id)}`;
}

export function invitationLoginPath(id: string) {
  return `/logowanie?zaproszenie=${encodeURIComponent(id)}`;
}

/** The fragment key of the sign-up secret. Browsers never send a fragment to the server, so it stays out of logs and Referer. */
export const INVITATION_SECRET_PARAM = "klucz";

/** The link in the invitation e-mail: the invitation id for everyone, the sign-up secret only in the fragment. */
export function invitationMailPath(id: string, secret: string) {
  return `${invitationLoginPath(id)}#${INVITATION_SECRET_PARAM}=${encodeURIComponent(secret)}`;
}
