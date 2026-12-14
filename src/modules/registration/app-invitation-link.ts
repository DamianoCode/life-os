/** The fragment key of the secret, as in the household invitation: browsers never send a fragment to the server. */
export const APP_INVITATION_SECRET_PARAM = "klucz";
/** Where the invited person creates the account. */
export const APP_INVITATION_PATH = "/logowanie/zaproszenie";
/** The administrator's screen. */
export const APP_INVITATIONS_PATH = "/aplikacja/zaproszenia";

/** The link in the invitation e-mail: the secret only in the fragment, so it stays out of logs and Referer. */
export function appInvitationMailPath(secret: string) {
  return `${APP_INVITATION_PATH}#${APP_INVITATION_SECRET_PARAM}=${encodeURIComponent(secret)}`;
}
