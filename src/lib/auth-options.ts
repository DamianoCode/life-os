import { organization, type OrganizationOptions } from "better-auth/plugins";

const day = 24 * 60 * 60;

export function authOptions(organizationHooks?: OrganizationOptions["organizationHooks"]) {
  return {
    appName: "Life OS",
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      // One-hour, single-use reset token stored in the existing verification table.
      resetPasswordTokenExpiresIn: 60 * 60,
      revokeSessionsOnPasswordReset: true,
    },
    session: {
      // How long a device stays signed in without being used; a lost one is signed out in "Konto".
      expiresIn: 60 * day,
      updateAge: day,
      // Pages read the session where no cookie can be set, so they must not be the ones to extend it: the database would
      // move on and the browser would still drop its cookie. Only `POST /api/auth/get-session` extends both (`KeepSignedIn`).
      deferSessionRefresh: true,
    },
    plugins: [organization({
      disableOrganizationDeletion: true,
      invitationExpiresIn: 48 * 60 * 60,
      organizationHooks,
    })],
  };
}
