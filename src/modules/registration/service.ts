import { randomBytes } from "node:crypto";
import { isAPIError } from "better-auth/api";
import { z } from "zod";
import {
  auth, INVITATION_SECRET_PREFIX, invitationSecretValue, pendingInvitationEmail, revokeInvitationSecrets, START_TOKEN_PREFIX,
} from "../../lib/auth";
import { requiredEnv } from "../../lib/env";
import { sendMail } from "../../lib/mail";
import { createRateLimiter } from "../../lib/rate-limit";
import {
  normalizeEmail, REGISTRATION_DENIED, registrationPolicy, withRegistrationProof, type RegistrationProof,
} from "../../lib/registration";
import { invitationIdSchema } from "../households/invitation-link";
import { accountExists, appInvitationEmail } from "./app-invitations";

export const START_LINK_TTL_SECONDS = 60 * 60;
// 32 random bytes in base64url: start tokens and invitation sign-up secrets.
const secretSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));
const nameSchema = z.string().trim().min(1).max(64);
// The same limits Better Auth checks (minPasswordLength 12, default max 128): reported before anything is spent.
const passwordSchema = z.string().min(12).max(128);

export type SignUpInput = {
  name: unknown; password: unknown; email?: unknown; invitationId?: unknown; invitationSecret?: unknown; startToken?: unknown;
  appInvitationSecret?: unknown;
};
export type SignUpResult =
  | { ok: true; email: string }
  | { ok: false; reason: "denied" | "exists" | "invalid" | "password" };

/** The address a start link is for, while it is unused and unexpired. Reading it does not spend it. */
export async function startTokenEmail(token: unknown) {
  const parsed = secretSchema.safeParse(token);
  if (!parsed.success) return undefined;
  const context = await auth.$context;
  const row = await context.internalAdapter.findVerificationValue(`${START_TOKEN_PREFIX}${parsed.data}`);
  if (!row || row.expiresAt <= new Date()) return undefined;
  return registrationPolicy().admins.has(row.value) ? row.value : undefined;
}

/**
 * Account creation for every form. The proof comes from the link (household or app invitation, or start token), and the address
 * comes from the proof, never from the form, so knowing an address is not enough. Only open registration
 * (development) takes the address from the form.
 */
export async function signUpWithProof(input: SignUpInput): Promise<SignUpResult> {
  const name = nameSchema.safeParse(input.name);
  if (!name.success) return { ok: false, reason: "invalid" };
  const password = passwordSchema.safeParse(input.password);
  if (!password.success) return { ok: false, reason: "password" };

  let proof: RegistrationProof | undefined;
  let email: string | undefined;
  if (input.invitationId !== undefined) {
    // The id names the invitation (its owner knows it too); the secret from the e-mail is the proof.
    const id = invitationIdSchema.safeParse(input.invitationId);
    const secret = secretSchema.safeParse(input.invitationSecret);
    email = id.success ? await pendingInvitationEmail(id.data) : undefined;
    if (id.success && secret.success && email) proof = { kind: "invitation", invitationId: id.data, secret: secret.data, email };
  } else if (input.appInvitationSecret !== undefined) {
    email = await appInvitationEmail(input.appInvitationSecret);
    if (email) proof = { kind: "app-invitation", secret: String(input.appInvitationSecret), email };
  } else if (input.startToken !== undefined) {
    email = await startTokenEmail(input.startToken);
    if (email) proof = { kind: "start", token: String(input.startToken), email };
  } else if (registrationPolicy().open) {
    const parsed = emailSchema.safeParse(input.email);
    email = parsed.success ? parsed.data : undefined;
    if (!email) return { ok: false, reason: "invalid" };
  }
  if (!email || (!proof && !registrationPolicy().open)) return { ok: false, reason: "denied" };

  const create = () => auth.api.signUpEmail({ body: { name: name.data, email: email, password: password.data } });
  try {
    await (proof ? withRegistrationProof(proof, create) : create());
  } catch (error) {
    if (!isAPIError(error)) throw error;
    const code = (error.body as { code?: string } | undefined)?.code;
    if (code === REGISTRATION_DENIED) return { ok: false, reason: "denied" };
    if (code?.startsWith("USER_ALREADY_EXISTS")) return { ok: false, reason: "exists" };
    if (code?.startsWith("PASSWORD_TOO")) return { ok: false, reason: "password" };
    return { ok: false, reason: "invalid" };
  }
  return { ok: true, email };
}

/**
 * Issues a start link for an administrator's address (ADMIN_EMAILS) that has no account yet; for any other address nothing.
 * Returns the token so tests can follow the link; callers facing the public never show it.
 */
export async function issueStartToken(email: string) {
  const normalized = normalizeEmail(email);
  if (!registrationPolicy().admins.has(normalized) || await accountExists(normalized)) return undefined;
  const token = randomBytes(32).toString("base64url");
  const context = await auth.$context;
  await context.internalAdapter.createVerificationValue({
    identifier: `${START_TOKEN_PREFIX}${token}`,
    value: normalized,
    expiresAt: new Date(Date.now() + START_LINK_TTL_SECONDS * 1000),
  });
  return token;
}

export function startLinkPath(token: string) {
  return `/logowanie/pierwsze-konto/${token}`;
}

export async function sendStartLink(email: string) {
  const token = await issueStartToken(email);
  if (!token) return;
  const url = new URL(startLinkPath(token), requiredEnv("BETTER_AUTH_URL"));
  await sendMail(
    normalizeEmail(email),
    "Life OS — załóż konto",
    `Ten adres może założyć pierwsze konto w Life OS. Link jest ważny przez godzinę i działa tylko raz.\n\n${url}\n\n`
      + "Jeśli to nie Ty, zignoruj tę wiadomość.",
  );
}

// Per address: a start link costs an e-mail, so a stranger cannot flood the owner's mailbox.
export const START_LINKS_PER_WINDOW = 3;
const startLinkLimiter = createRateLimiter([{ max: START_LINKS_PER_WINDOW, windowMs: 15 * 60_000 }]);

/**
 * Whether to send a start link to this address now; the public answer is the same either way.
 * ADMIN_EMAILS is checked first, so only listed addresses ever take a slot: the limiter's state is bounded by the list.
 */
export function startLinkWanted(email: string) {
  const normalized = normalizeEmail(email);
  if (!registrationPolicy().admins.has(normalized)) return false;
  return startLinkLimiter.take(normalized).allowed;
}

/** For tests: how many addresses the limiter keeps. */
export function startLinkLimiterSize() {
  return startLinkLimiter.size();
}

/**
 * The sign-up secret for one invitation, sent only in its e-mail. Stored hashed in Better Auth's verification table,
 * expires with the invitation, replaces any earlier secret of the same invitation.
 */
export async function issueInvitationSecret(invitationId: string, email: string, expiresAt: Date) {
  const normalized = normalizeEmail(email);
  await revokeInvitationSecrets([{ id: invitationId, email: normalized }]);
  const secret = randomBytes(32).toString("base64url");
  const context = await auth.$context;
  await context.internalAdapter.createVerificationValue({
    identifier: `${INVITATION_SECRET_PREFIX}${secret}`,
    value: invitationSecretValue(invitationId, normalized),
    expiresAt,
  });
  return secret;
}
