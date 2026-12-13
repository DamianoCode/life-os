import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { and, eq, gt } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { after } from "next/server";
import { Pool } from "pg";
import * as schema from "../db/auth-schema";
import { authOptions } from "./auth-options";
import { authRateLimitDisabled, requiredEnv } from "./env";
import { sendMail } from "./mail";
import {
  currentRegistrationProof, normalizeEmail, registrationDenied, registrationPolicy, signUpAdmitted, type RegistrationProof,
} from "./registration";

const authPool = new Pool({ connectionString: requiredEnv("AUTH_DATABASE_URL"), max: 5 });
const baseURL = requiredEnv("BETTER_AUTH_URL");
export const authDb = drizzle(authPool);

function deliverPasswordReset(to: string, url: string) {
  const deliver = () => sendMail(
    to,
    "Life OS — zresetuj hasło",
    `Otrzymaliśmy prośbę o ustawienie nowego hasła do Life OS. Link jest ważny przez godzinę i działa tylko raz.\n\n${url}\n\nJeśli to nie Ty, zignoruj tę wiadomość — hasło pozostanie bez zmian.`,
  ).catch(() => {
    console.error("[auth] Password reset e-mail delivery failed");
  });
  try {
    after(deliver);
  } catch {
    // Direct auth API calls outside Next have no response lifecycle.
    void deliver();
  }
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

/** Verification-table prefix of the one-time links that let a start-list address create the first account. */
export const START_TOKEN_PREFIX = "registration-start:";

/**
 * Checks the proof again where the user row is written, inside Better Auth's sign-up transaction.
 * A start token is consumed here, so it is spent only if the account is created, and only once.
 */
type HookContext = {
  context: { internalAdapter: { consumeVerificationValue(identifier: string): Promise<{ value: string } | null> } };
} | null | undefined;

async function proofStillValid(proof: RegistrationProof, email: string, context: HookContext) {
  if (proof.email !== email) return false;
  if (proof.kind === "invitation") return await pendingInvitationEmail(proof.invitationId) === email;
  if (!context || !registrationPolicy().allowList.has(email)) return false;
  const consumed = await context.context.internalAdapter.consumeVerificationValue(`${START_TOKEN_PREFIX}${proof.token}`);
  return consumed?.value === email;
}

const baseOptions = authOptions({
  async beforeAcceptInvitation({ user, organization }) {
    const [existing] = await authDb.select({ id: schema.member.id }).from(schema.member).where(and(
      eq(schema.member.organizationId, organization.id),
      eq(schema.member.userId, user.id),
    ));
    if (existing) throw new APIError("CONFLICT", { message: "Already a household member" });
  },
  async beforeRemoveMember({ user, organization }) {
    await authDb.update(schema.invitation).set({ status: "canceled" }).where(and(
      eq(schema.invitation.organizationId, organization.id),
      eq(schema.invitation.email, user.email.toLowerCase()),
      eq(schema.invitation.status, "pending"),
    ));
  },
});

export const auth = betterAuth({
  ...baseOptions,
  emailAndPassword: {
    ...baseOptions.emailAndPassword,
    sendResetPassword: async ({ user, url }) => deliverPasswordReset(user.email, url),
  },
  verification: {
    storeIdentifier: { default: "plain", overrides: { "reset-password:": "hashed", [START_TOKEN_PREFIX]: "hashed" } },
  },
  baseURL,
  rateLimit: authRateLimitDisabled(baseURL) ? { enabled: false } : undefined,
  secret: requiredEnv("BETTER_AUTH_SECRET"),
  disabledPaths: ["/organization/invite-member", "/organization/cancel-invitation"],
  hooks: {
    // Runs before the sign-up handler validates the body or reads the user table. Without a proof from server code
    // every request gets the same 403, so the public endpoint tells nothing about invitations or accounts.
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== "/sign-up/email") return;
      if (!signUpAdmitted(registrationPolicy(), currentRegistrationProof(), ctx.body?.email)) throw registrationDenied();
    }),
  },
  databaseHooks: {
    // Backstop under every path that inserts a user (sign-up, any future social or admin plugin, direct API calls).
    user: {
      create: {
        before: async (user, context) => {
          if (registrationPolicy().open) return;
          const proof = currentRegistrationProof();
          if (!proof || !(await proofStillValid(proof, normalizeEmail(user.email), context))) throw registrationDenied();
          // A start link went to this mailbox alone, so it confirms the address. An invitation id does not:
          // the inviting owner knows it too, and a confirmed address would list every household's invitations to it.
          if (proof.kind === "start") return { data: { ...user, emailVerified: true } };
        },
      },
    },
  },
  database: drizzleAdapter(authDb, { provider: "pg", schema, transaction: true }),
});
