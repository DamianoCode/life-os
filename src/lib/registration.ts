import { AsyncLocalStorage } from "node:async_hooks";
import { APIError } from "better-auth/api";

/**
 * Who may create an account. The instance is public, so a new account needs proof of access to a mailbox:
 * the sign-up secret from a household invitation e-mail, the secret from an administrator's invitation to the app,
 * or a one-time start token e-mailed to an administrator's address (ADMIN_EMAILS: the first account on an empty instance).
 * Knowing an address is never enough. REGISTRATION_OPEN=true lifts the gate for local development and tests.
 */
export type RegistrationPolicy = { open: boolean; admins: ReadonlySet<string> };

/** Proof checked by server code before it calls Better Auth. HTTP clients cannot set it. */
export type RegistrationProof =
  | { kind: "invitation"; invitationId: string; secret: string; email: string }
  | { kind: "app-invitation"; secret: string; email: string }
  | { kind: "start"; token: string; email: string };

/** Same form as `invitation.email`: Better Auth lowercases it, and the invite form trims it first. */
export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

/** The instance administrators' addresses (ADMIN_EMAILS, comma-separated). Read at call time, like the whole policy. */
export function adminEmails(env: Record<string, string | undefined> = process.env): ReadonlySet<string> {
  return new Set((env.ADMIN_EMAILS ?? "").split(",").map(normalizeEmail).filter(Boolean));
}

/** Read at call time, not at import, so tests and a restarted server see the current environment. */
export function registrationPolicy(env: Record<string, string | undefined> = process.env): RegistrationPolicy {
  return { open: env.REGISTRATION_OPEN === "true", admins: adminEmails(env) };
}

/**
 * Whether this signed-in user administers the instance: an address on ADMIN_EMAILS that the account has confirmed.
 * There is no role in the database. A confirmed address matters while REGISTRATION_OPEN lets anyone register any address
 * unconfirmed; on a closed instance every new account comes from an e-mailed secret and is confirmed.
 */
export function isInstanceAdmin(
  user: { email: string; emailVerified: boolean } | null | undefined,
  env: Record<string, string | undefined> = process.env,
) {
  return Boolean(user?.emailVerified) && adminEmails(env).has(normalizeEmail(user!.email));
}

/** Startup warnings about the registration settings; empty when there is nothing to say. */
export function registrationWarnings(env: Record<string, string | undefined> = process.env) {
  const warnings: string[] = [];
  if (env.REGISTRATION_EMAILS !== undefined) {
    warnings.push("[auth] REGISTRATION_EMAILS jest przestarzała i nie działa. Przenieś adresy do ADMIN_EMAILS i usuń REGISTRATION_EMAILS.");
  }
  if (env.NODE_ENV === "production" && adminEmails(env).size === 0) {
    warnings.push("[auth] ADMIN_EMAILS jest puste: nikt nie może zapraszać do aplikacji ani założyć pierwszego konta. Ustaw ADMIN_EMAILS=<twój adres>.");
  }
  if (env.NODE_ENV === "production" && env.REGISTRATION_OPEN === "true") {
    warnings.push("[auth] REGISTRATION_OPEN=true: każdy może założyć konto bez zaproszenia. Wyłącz to na publicznej instancji.");
  }
  return warnings;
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
 * a proof for exactly this address, or, without a proof, open registration. Server code has already checked the proof
 * itself; the database hook checks and spends it inside the sign-up transaction, in open registration too.
 */
export function signUpAdmitted(policy: RegistrationPolicy, proof: RegistrationProof | undefined, email: unknown) {
  if (proof) return typeof email === "string" && normalizeEmail(email) === proof.email;
  return policy.open;
}

export const REGISTRATION_DENIED = "REGISTRATION_NOT_ALLOWED";

/** One response for every refusal, whatever the address and whether the request body is even valid. */
export function registrationDenied() {
  return new APIError("FORBIDDEN", {
    message: "Registration requires an invitation link",
    code: REGISTRATION_DENIED,
  });
}
