import { APIError } from "better-auth/api";

/**
 * Who may create an account. The instance is public, so a new account needs a pending household invitation
 * for the same address or an address on the start list (REGISTRATION_EMAILS, the first owner on an empty instance).
 * REGISTRATION_OPEN=true lifts the gate for local development and tests.
 */
export type RegistrationPolicy = { open: boolean; allowList: ReadonlySet<string> };

/** Same form as `invitation.email`: Better Auth lowercases it, and the invite form trims it first. */
export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

/** Read at call time, not at import, so tests and a restarted server see the current environment. */
export function registrationPolicy(env: Record<string, string | undefined> = process.env): RegistrationPolicy {
  const allowList = new Set((env.REGISTRATION_EMAILS ?? "").split(",").map(normalizeEmail).filter(Boolean));
  return { open: env.REGISTRATION_OPEN === "true", allowList };
}

/** The one decision: every path that creates a user asks it. */
export async function mayRegister(
  email: unknown,
  policy: RegistrationPolicy,
  hasPendingInvitation: (normalizedEmail: string) => Promise<boolean>,
) {
  if (policy.open) return true;
  if (typeof email !== "string") return false;
  const normalized = normalizeEmail(email);
  if (!normalized) return false;
  return policy.allowList.has(normalized) || hasPendingInvitation(normalized);
}

export const REGISTRATION_DENIED = "REGISTRATION_NOT_ALLOWED";

/**
 * One response for every refusal: no invitation, an expired or used one, or an address that already has an account.
 * It must not tell a stranger which of these it was.
 */
export function registrationDenied() {
  return new APIError("FORBIDDEN", {
    message: "Registration requires a household invitation",
    code: REGISTRATION_DENIED,
  });
}

/** For the login page: whether to offer "Utwórz konto" at all. The server decides again on submit. */
export function signupOffered(policy: RegistrationPolicy, invitationPending: boolean) {
  return policy.open || policy.allowList.size > 0 || invitationPending;
}
