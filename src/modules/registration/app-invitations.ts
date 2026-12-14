import { randomUUID } from "node:crypto";
import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { user, verification } from "../../db/auth-schema";
import {
  APP_INVITATION_SECRET_PREFIX, APP_INVITATION_VALUE_PREFIX, appInvitationValue, auth, authDb, parseAppInvitationValue,
} from "../../lib/auth";
import { requiredEnv } from "../../lib/env";
import { sendMail } from "../../lib/mail";
import { createRateLimiter } from "../../lib/rate-limit";
import { isInstanceAdmin, registrationPolicy } from "../../lib/registration";
import { appInvitationMailPath } from "./app-invitation-link";
import { newSignUpSecret, signUpSecretSchema, storedSecretIdentifier } from "./secrets";

/**
 * Invitations to the app: an instance administrator (ADMIN_EMAILS) lets someone create an account and a household of
 * their own. Nothing of the administrator's is shared. Each invitation is one row of Better Auth's verification table:
 * the identifier is a hash of the one-time secret (sent only in the e-mail), the value names the invited address and
 * the administrator, so pending invitations are listed by the value's tag.
 */

export const APP_INVITATION_TTL_SECONDS = 7 * 24 * 60 * 60;
// Per administrator: every invitation and resend costs an e-mail, so a taken-over admin account cannot spam far.
export const APP_INVITATIONS_PER_DAY = 20;
const inviteLimiter = createRateLimiter([{ max: APP_INVITATIONS_PER_DAY, windowMs: 24 * 60 * 60_000 }]);

const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));

/** The signed-in user as the session gives it; only an instance administrator gets past each function's first line. */
export type Actor = { id: string; email: string; emailVerified: boolean } | null | undefined;
export type AppInvitation = { email: string; expiresAt: Date };
export type IssueResult =
  | { ok: true; email: string; secret: string; expiresAt: Date }
  | { ok: false; reason: "forbidden" | "invalid" | "exists" | "limit" };
export type SendResult = { ok: true; email: string } | { ok: false; reason: "forbidden" | "invalid" | "exists" | "limit" | "mail" };

export async function accountExists(email: string) {
  const [existing] = await authDb.select({ id: user.id }).from(user).where(eq(user.email, email)).limit(1);
  return Boolean(existing);
}

/** Rows of one address (any administrator): the value is `<tag><address> <admin>`, and addresses have no spaces. */
function rowsOf(email: string) {
  return sql`starts_with(${verification.value}, ${`${APP_INVITATION_VALUE_PREFIX}${email} `})`;
}

type Transaction = Parameters<Parameters<typeof authDb.transaction>[0]>[0];

/**
 * Changes to one address's invitation, one at a time: a transaction-scoped PostgreSQL advisory lock on the address
 * orders concurrent sends and cancels, so an address never ends up with two live secrets, even when it had none.
 */
function withAddressLock<T>(email: string, change: (tx: Transaction) => Promise<T>) {
  return authDb.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${APP_INVITATION_VALUE_PREFIX}${email}`}))`);
    return change(tx);
  });
}

/**
 * Pending invitations, soonest to expire first; one per address. Only ones whose link still works: the sending
 * administrator is still on ADMIN_EMAILS and the address has no account yet (it may have got one another way, e.g. from
 * a household invitation). Undefined for anyone but an administrator.
 */
export async function listAppInvitations(actor: Actor): Promise<AppInvitation[] | undefined> {
  if (!isInstanceAdmin(actor)) return undefined;
  const rows = await authDb.select({ value: verification.value, expiresAt: verification.expiresAt }).from(verification).where(and(
    sql`starts_with(${verification.value}, ${APP_INVITATION_VALUE_PREFIX})`,
    gt(verification.expiresAt, new Date()),
  )).orderBy(asc(verification.expiresAt));
  const admins = registrationPolicy().admins;
  const latest = new Map<string, Date>();
  for (const { value, expiresAt } of rows) {
    const parsed = parseAppInvitationValue(value);
    if (parsed && admins.has(parsed.adminEmail)) latest.set(parsed.email, expiresAt);
  }
  if (latest.size > 0) {
    const taken = await authDb.select({ email: user.email }).from(user).where(inArray(user.email, [...latest.keys()]));
    for (const { email } of taken) latest.delete(email);
  }
  return [...latest].map(([email, expiresAt]) => ({ email, expiresAt })).sort((a, b) => a.expiresAt.getTime() - b.expiresAt.getTime());
}

/**
 * Creates (or, for an address already invited, replaces) the invitation and returns its secret for the e-mail.
 * A replaced invitation's previous secret stops working. An address that already has an account gets no invitation:
 * the administrator may know that. Each issued secret counts against the administrator's daily limit.
 */
export async function issueAppInvitation(actor: Actor, emailInput: unknown): Promise<IssueResult> {
  if (!actor || !isInstanceAdmin(actor)) return { ok: false, reason: "forbidden" };
  const parsed = emailSchema.safeParse(emailInput);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  const email = parsed.data;
  if (await accountExists(email)) return { ok: false, reason: "exists" };
  if (!inviteLimiter.take(actor.id).allowed) return { ok: false, reason: "limit" };

  const secret = newSignUpSecret();
  const expiresAt = new Date(Date.now() + APP_INVITATION_TTL_SECONDS * 1000);
  // Replace in one transaction: if the insert fails, the previous link keeps working; the e-mail goes after the commit.
  await withAddressLock(email, async (tx) => {
    await tx.delete(verification).where(rowsOf(email));
    await tx.insert(verification).values({
      id: randomUUID(),
      identifier: storedSecretIdentifier(APP_INVITATION_SECRET_PREFIX, secret),
      value: appInvitationValue(email, actor.email.trim().toLowerCase()),
      expiresAt,
    });
  });
  return { ok: true, email, secret, expiresAt };
}

/** Issue and e-mail. What the invite and resend actions do for the signed-in user. */
export async function sendAppInvitation(actor: Actor, emailInput: unknown): Promise<SendResult> {
  const issued = await issueAppInvitation(actor, emailInput);
  if (!issued.ok) return issued;
  try {
    const url = new URL(appInvitationMailPath(issued.secret), requiredEnv("BETTER_AUTH_URL"));
    await sendMail(
      issued.email,
      "Life OS — zaproszenie do aplikacji",
      "Otrzymujesz zaproszenie do Life OS. Otwórz link, załóż konto na ten adres e-mail i utwórz własne gospodarstwo. "
        + "Link jest ważny przez 7 dni i działa tylko raz. Kto ma ten link, może założyć konto na ten adres, więc nie przekazuj go dalej.\n\n"
        + `${url.href}\n\nJeśli nie spodziewasz się tego zaproszenia, zignoruj tę wiadomość.`,
    );
  } catch {
    // Neither the address nor the link: the secret must not reach the logs.
    console.error("[auth] App invitation e-mail delivery failed");
    return { ok: false, reason: "mail" };
  }
  return { ok: true, email: issued.email };
}

/** Deletes the address's pending invitation (its secret with it). False when nothing was pending. */
export async function cancelAppInvitation(actor: Actor, emailInput: unknown): Promise<{ ok: true } | { ok: false; reason: "forbidden" | "missing" }> {
  if (!isInstanceAdmin(actor)) return { ok: false, reason: "forbidden" };
  const parsed = emailSchema.safeParse(emailInput);
  if (!parsed.success) return { ok: false, reason: "missing" };
  const deleted = await withAddressLock(parsed.data, (tx) => tx.delete(verification).where(rowsOf(parsed.data)).returning({ id: verification.id }));
  return deleted.length > 0 ? { ok: true } : { ok: false, reason: "missing" };
}

/**
 * The invited address while the secret is unused and unexpired, and its administrator still one. Reading it does not
 * spend it (a mail preview may open the link); sign-up spends it in its own transaction.
 */
export async function appInvitationEmail(secret: unknown) {
  const parsed = signUpSecretSchema.safeParse(secret);
  if (!parsed.success) return undefined;
  const context = await auth.$context;
  const row = await context.internalAdapter.findVerificationValue(`${APP_INVITATION_SECRET_PREFIX}${parsed.data}`);
  if (!row || new Date(row.expiresAt) <= new Date()) return undefined;
  const invitation = parseAppInvitationValue(row.value);
  return invitation && registrationPolicy().admins.has(invitation.adminEmail) ? invitation.email : undefined;
}
