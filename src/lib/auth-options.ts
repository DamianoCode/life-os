import { organization } from "better-auth/plugins";

export const authOptions = {
  appName: "Life OS",
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 12,
  },
  plugins: [organization({
    disableOrganizationDeletion: true,
    requireEmailVerificationOnInvitation: true,
    invitationExpiresIn: 48 * 60 * 60,
  })],
};
