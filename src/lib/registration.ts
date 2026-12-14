import { AsyncLocalStorage } from "node:async_hooks";
import { APIError } from "better-auth/api";

/**
 * Who may create an account. The instance is public, so a new account needs proof of access to a mailbox:
 * the sign-up secret from the invitation e-mail, or a one-time start token e-mailed to an address on the start list
 * (REGISTRATION_EMAILS, the first owner on an empty instance). Knowing an address is never enough.
 * REGISTRATION_OPEN=true lifts the gate for local development and tests.
 */
export type RegistrationPolicy = { open: boolean; allowList: ReadonlySet<string> };

/** Proof checked by server code before it calls Better Auth. HTTP clients cannot set it. */
export type RegistrationProof =
  | { kind: "invitation"; invitationId: string; secret: string; email: string }
  | { kind: "start"; token: string; email: string };

/** Same form as `invitation.email`: Better Auth lowercases it, and the invite form trims it first. */
export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

/** Read at call time, not at import, so tests and a restarted server see the current environment. */
export function registrationPolicy(env: Record<string, string | undefined> = process.env): RegistrationPolicy {
  const allowList = new Set((env.REGISTRATION_EMAILS ?? "").split(",").map(normalizeEmail).filter(Boolean));
  return { open: env.REGISTRATION_OPEN === "true", allowList };
}

const proofStore = new AsyncLocalStorage<RegistrationProof>();

/**
 * Runs `create` with the proof attached to this async call chain only. The proof lives in process memory,
 * so a request to the public `/api/auth/sign-up/email` never carries one, whatever its body or headers say.
 */
export function withRegistrationProof<T>(proof: RegistrationProof, create: () => Promise<T>) {
  return proofStore.run(proof, create);
}

export function currentRegistrationProof() {
  return proofStore.getStore();
}

/**
 * The one decision, made before anything is read about the address or the body is validated:
 * open registration, or a proof for exactly this address. Server code has already checked the proof itself;
 * the database hook checks it again inside the sign-up transaction.
 */
export function signUpAdmitted(policy: RegistrationPolicy, proof: RegistrationProof | undefined, email: unknown) {
  if (policy.open) return true;
  return Boolean(proof) && typeof email === "string" && normalizeEmail(email) === proof?.email;
}

export const REGISTRATION_DENIED = "REGISTRATION_NOT_ALLOWED";

/** One response for every refusal, whatever the address and whether the request body is even valid. */
export function registrationDenied() {
  return new APIError("FORBIDDEN", {
    message: "Registration requires an invitation link",
    code: REGISTRATION_DENIED,
  });
}
