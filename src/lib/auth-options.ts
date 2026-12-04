import { organization, type OrganizationOptions } from "better-auth/plugins";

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
    plugins: [organization({
      disableOrganizationDeletion: true,
      requireEmailVerificationOnInvitation: true,
      invitationExpiresIn: 48 * 60 * 60,
      organizationHooks,
    })],
  };
}
