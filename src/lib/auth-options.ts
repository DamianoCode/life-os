import { organization, type OrganizationOptions } from "better-auth/plugins";

const day = 24 * 60 * 60;

/** Households one person may belong to when starting another one. Every other limit is per household, so this one bounds them all. */
export const HOUSEHOLDS_PER_PERSON = 20;

type HouseholdOptions = Pick<OrganizationOptions, "organizationHooks" | "allowUserToCreateOrganization">;

/** `trustProxy`: the header a trusted proxy puts the client's address in (`TRUST_PROXY`); without it Better Auth reads `x-forwarded-for`. */
export function authOptions(household: HouseholdOptions = {}, trustProxy = process.env.TRUST_PROXY) {
  const addressHeader = trustProxy?.trim().toLowerCase();
  return {
    appName: "Life OS",
    // The limits on signing in count per client address, from the same header as the calendar feed's limit.
    ...(addressHeader ? { advanced: { ipAddress: { ipAddressHeaders: [addressHeader] } } } : {}),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      // One-hour, single-use reset token stored in the existing verification table.
      resetPasswordTokenExpiresIn: 60 * 60,
      revokeSessionsOnPasswordReset: true,
    },
    user: {
      additionalFields: {
        // The right to start a household (`mayCreateHousehold`). Written by the server only, and never sent to a browser.
        canCreateHouseholds: { type: "boolean" as const, required: true, defaultValue: false, input: false, returned: false },
      },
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
      organizationLimit: HOUSEHOLDS_PER_PERSON,
      ...household,
    })],
  };
}
