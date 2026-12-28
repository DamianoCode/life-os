import { AsyncLocalStorage } from "node:async_hooks";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware, isAPIError } from "better-auth/api";
import type { OrganizationOptions } from "better-auth/plugins";
import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "../db/auth-schema";
import { calendarFeeds } from "../db/calendar-schema";
import "../db/private-errors";
import { authOptions, HOUSEHOLDS_PER_PERSON } from "./auth-options";
import { authRateLimitDisabled, requiredEnv } from "./env";
import { sendMailAfterResponse } from "./mail-after";
import { sendPasswordChangedMail } from "./password-mail";
import { createRateLimiter } from "./rate-limit";
import {
  currentRegistrationProof, isInstanceAdmin, normalizeEmail, registrationDenied, registrationPolicy, signUpAdmitted, type RegistrationProof,
} from "./registration";

// A request that cannot get a connection fails after 10 s instead of waiting forever (and holding up the rest).
const authPool = new Pool({ connectionString: requiredEnv("AUTH_DATABASE_URL"), max: 5, connectionTimeoutMillis: 10_000 });
// As in `src/db/database.ts`: a connection cut by the database is replaced by the next query, not an uncaught error.
authPool.on("error", () => {});
const baseURL = requiredEnv("BETTER_AUTH_URL");
export const authDb = drizzle(authPool);

type AuthTransaction = Parameters<Parameters<typeof authDb.transaction>[0]>[0];
const currentTransaction = new AsyncLocalStorage<AuthTransaction>();
/**
 * `authDb` for Better Auth alone: its hooks can join the transaction they run in (`currentTransaction`) and write tables
 * Better Auth knows nothing about, all or nothing with its own rows.
 */
const adapterDb: typeof authDb = Object.create(authDb, {
  transaction: {
    value: ((run, config) => authDb.transaction((tx) => currentTransaction.run(tx, () => run(tx)), config)) satisfies typeof authDb.transaction,
  },
});

/**
 * Per mailbox: Better Auth counts these requests per client address only, so many addresses together could flood one
 * person. The window is shorter than a link's hour, so whoever uses the limit up always leaves the person a working link.
 */
export const PASSWORD_RESET_MAILS_PER_WINDOW = 3;
const passwordResetMails = createRateLimiter([{ max: PASSWORD_RESET_MAILS_PER_WINDOW, windowMs: 15 * 60_000 }]);

/** Over the limit nothing is sent; the public answer stays the same. Only addresses with an account get here. */
function deliverPasswordReset(to: string, url: string) {
  if (!passwordResetMails.take(normalizeEmail(to)).allowed) return;
  sendMailAfterResponse(
    to,
    "Life OS — zresetuj hasło",
    `Otrzymaliśmy prośbę o ustawienie nowego hasła do Life OS. Link jest ważny przez godzinę i działa tylko raz.\n\n${url}\n\nJeśli to nie Ty, zignoruj tę wiadomość — hasło pozostanie bez zmian.`,
    "[auth] Password reset e-mail delivery failed",
  );
}

/** Whoever changes a person's calendar link holds this until the end of their transaction. */
export const calendarFeedLock = (userId: string) => sql`select pg_advisory_xact_lock(hashtextextended(${`calendar-feed:${userId}`}, 0))`;

/** Password resets being handled: whether one also ended a calendar link. Keyed by Better Auth's context of the request. */
const passwordResets = new WeakMap<object, { userId: string; calendarDisabled: boolean }>();

/**
 * Runs where the reset token is spent, in the transaction that also ends the sessions and writes the new password. Whoever
 * had taken the account over may have made the link, and it needs no session: it must not outlive them.
 */
async function endCalendarFeed(userId: string, request: object) {
  const tx = currentTransaction.getStore();
  if (!tx) throw new Error("A password reset outside a transaction");
  await tx.execute(calendarFeedLock(userId));
  const ended = await tx.delete(calendarFeeds).where(eq(calendarFeeds.userId, userId)).returning({ userId: calendarFeeds.userId });
  passwordResets.set(request, { userId, calendarDisabled: ended.length > 0 });
}

/** Never throws: the new password is already saved, and an error here would tell the person that it is not. */
async function notifyPasswordReset(userId: string, calendarDisabled: boolean) {
  try {
    const [person] = await authDb.select({ email: schema.user.email }).from(schema.user).where(eq(schema.user.id, userId));
    if (person) sendPasswordChangedMail(person.email, { way: "reset", calendar: calendarDisabled ? "disabled" : "none" });
  } catch {
    console.error("[auth] Password change e-mail was not prepared");
  }
}

/** Better Auth counts a person's households before it writes a new one, so many requests at once could pass together. */
const householdsStarted = createRateLimiter([{ max: HOUSEHOLDS_PER_PERSON, windowMs: 24 * 60 * 60_000 }]);

/**
 * Who may start a household: an instance administrator, whoever has the right on their account (from an administrator's
 * invitation to the app, or granted later), and everyone while registration is open (development). An account from an
 * invitation to someone's household has no right, so it cannot invite further people either.
 */
export async function mayCreateHousehold({ id }: { id: string }): Promise<boolean> {
  if (registrationPolicy().open) return true;
  const { email, emailVerified, canCreateHouseholds } = schema.user;
  const [person] = await authDb.select({ email, emailVerified, canCreateHouseholds }).from(schema.user).where(eq(schema.user.id, id));
  return person !== undefined && (person.canCreateHouseholds || isInstanceAdmin(person));
}

/** The invited address while the invitation is still usable; only the invitation e-mail (and its household's owner) has the id. */
export async function pendingInvitationEmail(id: string) {
  const [pending] = await authDb.select({ email: schema.invitation.email }).from(schema.invitation).where(and(
    eq(schema.invitation.id, id),
    eq(schema.invitation.status, "pending"),
    gt(schema.invitation.expiresAt, new Date()),
  ));
  return pending?.email;
}

/** Verification-table prefix of the one-time links that let an administrator's address (ADMIN_EMAILS) create its account. */
export const START_TOKEN_PREFIX = "registration-start:";
/**
 * Verification-table prefix of the sign-up secret sent only in the invitation e-mail. The invitation id is known to the
 * inviting owner as well, so the id alone lets an existing account accept, but never creates an account.
 */
export const INVITATION_SECRET_PREFIX = "invitation-signup:";

/**
 * Verification-table prefix of the secret in an administrator's invitation to the app (an account and a household of
 * one's own, not a place in anyone's household). Stored hashed like the other secrets.
 */
export const APP_INVITATION_SECRET_PREFIX = "app-invitation-signup:";
/**
 * The row's value starts with this tag. The stored identifier is a hash of the whole `prefix + secret`, so pending
 * invitations cannot be listed by identifier; they are listed (and resent, canceled) by this tag and the address instead.
 */
export const APP_INVITATION_VALUE_PREFIX = "app-invitation:";

/** What an app invitation row holds: the invited address and the administrator who sent it (addresses have no spaces). */
export function appInvitationValue(email: string, adminEmail: string) {
  return `${APP_INVITATION_VALUE_PREFIX}${email} ${adminEmail}`;
}

export function parseAppInvitationValue(value: string) {
  if (!value.startsWith(APP_INVITATION_VALUE_PREFIX)) return undefined;
  const [email, adminEmail, ...rest] = value.slice(APP_INVITATION_VALUE_PREFIX.length).split(" ");
  return email && adminEmail && rest.length === 0 ? { email, adminEmail } : undefined;
}

/** What a sign-up secret row holds: the invitation it belongs to and the invited address. */
export function invitationSecretValue(invitationId: string, email: string) {
  return `${invitationId}:${email}`;
}

/** Drops the sign-up secrets of these invitations: on cancel, on resend (a new secret replaces the old one), on removal. */
export async function revokeInvitationSecrets(invitations: readonly { id: string; email: string }[]) {
  if (invitations.length === 0) return;
  await authDb.delete(schema.verification).where(inArray(
    schema.verification.value, invitations.map(({ id, email }) => invitationSecretValue(id, email)),
  ));
}

type HookContext = {
  context: { internalAdapter: { consumeVerificationValue(identifier: string): Promise<{ value: string } | null> } };
} | null | undefined;

/**
 * Checks the proof again where the user row is written, inside Better Auth's sign-up transaction, and spends it.
 * `consumeVerificationValue` runs on the transaction's own connection (a second pool connection here could deadlock
 * the pool under parallel sign-ups) and deletes the row, so a secret works once and comes back if the sign-up rolls back.
 * Expired rows count as absent. Canceling or resending an invitation deletes its secret; whichever commits first wins.
 */
async function consumeProof(proof: RegistrationProof, email: string, context: HookContext) {
  if (proof.email !== email || !context) return false;
  const { internalAdapter } = context.context;
  switch (proof.kind) {
    case "invitation": {
      const consumed = await internalAdapter.consumeVerificationValue(`${INVITATION_SECRET_PREFIX}${proof.secret}`);
      return consumed?.value === invitationSecretValue(proof.invitationId, email);
    }
    case "app-invitation": {
      // Works only while the administrator who sent it is still one: removing an address from ADMIN_EMAILS
      // stops that administrator's pending invitations too.
      const consumed = await internalAdapter.consumeVerificationValue(`${APP_INVITATION_SECRET_PREFIX}${proof.secret}`);
      const row = consumed ? parseAppInvitationValue(consumed.value) : undefined;
      return row?.email === email && registrationPolicy().admins.has(row.adminEmail);
    }
    case "start": {
      if (!registrationPolicy().admins.has(email)) return false;
      const consumed = await internalAdapter.consumeVerificationValue(`${START_TOKEN_PREFIX}${proof.token}`);
      return consumed?.value === email;
    }
  }
}

const organizationHooks: OrganizationOptions["organizationHooks"] = {
  async beforeCreateOrganization({ user }) {
    if (!householdsStarted.take(user.id).allowed) {
      throw new APIError("FORBIDDEN", { message: "Too many households", code: "YOU_HAVE_REACHED_THE_MAXIMUM_NUMBER_OF_ORGANIZATIONS" });
    }
  },
  async beforeAcceptInvitation({ user, organization }) {
    const [existing] = await authDb.select({ id: schema.member.id }).from(schema.member).where(and(
      eq(schema.member.organizationId, organization.id),
      eq(schema.member.userId, user.id),
    ));
    if (existing) throw new APIError("CONFLICT", { message: "Already a household member" });
  },
  async beforeRemoveMember({ user, organization }) {
    const canceled = await authDb.update(schema.invitation).set({ status: "canceled" }).where(and(
      eq(schema.invitation.organizationId, organization.id),
      eq(schema.invitation.email, user.email.toLowerCase()),
      eq(schema.invitation.status, "pending"),
    )).returning({ id: schema.invitation.id, email: schema.invitation.email });
    await revokeInvitationSecrets(canceled);
  },
};
// Better Auth asks here for `/organization/create` as well as for the app's own form.
const baseOptions = authOptions({ organizationHooks, allowUserToCreateOrganization: mayCreateHousehold });

export const auth = betterAuth({
  ...baseOptions,
  emailAndPassword: {
    ...baseOptions.emailAndPassword,
    sendResetPassword: async ({ user, url }) => deliverPasswordReset(user.email, url),
  },
  verification: {
    storeIdentifier: { default: "plain", overrides: {
      "reset-password:": "hashed",
      [START_TOKEN_PREFIX]: "hashed",
      [INVITATION_SECRET_PREFIX]: "hashed",
      [APP_INVITATION_SECRET_PREFIX]: "hashed",
    } },
  },
  baseURL,
  rateLimit: authRateLimitDisabled(baseURL) ? { enabled: false } : undefined,
  secret: requiredEnv("BETTER_AUTH_SECRET"),
  // Address confirmation is not used: the e-mailed sign-up secrets confirm it. Disabled so that verification links
  // sent by earlier versions cannot set emailVerified any more.
  // The account screen (/konto) changes the name, the password and the sessions through server code only: there the
  // password attempts are counted per account and the e-mail goes out, and no session token reaches the browser.
  disabledPaths: [
    "/organization/invite-member", "/organization/cancel-invitation", "/verify-email", "/send-verification-email",
    "/update-user", "/change-password", "/verify-password",
    "/list-sessions", "/revoke-session", "/revoke-sessions", "/revoke-other-sessions",
  ],
  hooks: {
    // Runs before the sign-up handler validates the body or reads the user table. Without a proof from server code
    // every request gets the same 403, so the public endpoint tells nothing about invitations or accounts.
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== "/sign-up/email") return;
      if (!signUpAdmitted(registrationPolicy(), currentRegistrationProof(), ctx.body?.email)) throw registrationDenied();
    }),
    after: createAuthMiddleware(async (ctx) => {
      const reset = passwordResets.get(ctx.context);
      if (!reset || isAPIError(ctx.context.returned)) return;
      await notifyPasswordReset(reset.userId, reset.calendarDisabled);
      // Whoever holds the token owns the mailbox: the page may say that the calendar has to be added again.
      return ctx.json({ status: true, calendarDisabled: reset.calendarDisabled });
    }),
  },
  databaseHooks: {
    verification: {
      delete: {
        // Better Auth also sweeps expired rows of other people on the way, but never inside the reset's transaction.
        before: async ({ value }, context) => {
          if (context?.path === "/reset-password" && currentTransaction.getStore()) await endCalendarFeed(value, context.context);
        },
      },
    },
    // Backstop under every path that inserts a user (sign-up, any future social or admin plugin, direct API calls).
    user: {
      create: {
        before: async (user, context) => {
          const proof = currentRegistrationProof();
          // Open registration (development) skips the gate only for sign-ups without a link. A link's proof is always
          // checked and spent, so a secret works once and only a spent secret confirms the address.
          if (!proof && registrationPolicy().open) return;
          if (!proof || !(await consumeProof(proof, normalizeEmail(user.email), context))) throw registrationDenied();
          // Every secret went to this mailbox alone (never the invitation id, which the owner knows), so the address is confirmed.
          // The secret is spent here, so the right an administrator's invitation gives is kept with the account.
          return { data: { ...user, emailVerified: true, canCreateHouseholds: proof.kind === "app-invitation" } };
        },
      },
    },
  },
  database: drizzleAdapter(adapterDb, { provider: "pg", schema, transaction: true }),
});
