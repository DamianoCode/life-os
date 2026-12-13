import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { and, eq, gt } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { after } from "next/server";
import { Pool } from "pg";
import * as schema from "../db/auth-schema";
import { authOptions } from "./auth-options";
import { authRateLimitDisabled, requiredEnv } from "./env";
import { sendMail } from "./mail";
import { mayRegister, normalizeEmail, registrationDenied, registrationPolicy } from "./registration";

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

/** Pending and unexpired: an expired, canceled, rejected or accepted invitation does not open registration. */
export async function hasPendingInvitation(normalizedEmail: string) {
  const [pending] = await authDb.select({ id: schema.invitation.id }).from(schema.invitation).where(and(
    eq(schema.invitation.email, normalizedEmail),
    eq(schema.invitation.status, "pending"),
    gt(schema.invitation.expiresAt, new Date()),
  )).limit(1);
  return Boolean(pending);
}

export function registrationAllowed(email: unknown) {
  return mayRegister(email, registrationPolicy(), hasPendingInvitation);
}

/** The invited address while the invitation is still usable; only someone with the link knows its id. */
export async function pendingInvitationEmail(id: string) {
  const [pending] = await authDb.select({ email: schema.invitation.email }).from(schema.invitation).where(and(
    eq(schema.invitation.id, id),
    eq(schema.invitation.status, "pending"),
    gt(schema.invitation.expiresAt, new Date()),
  ));
  return pending?.email;
}

/** The address a verification link is for. Only read here; the verify-email handler checks the signature. */
function verificationTokenEmail(token: unknown) {
  if (typeof token !== "string") return undefined;
  try {
    const payload: unknown = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"));
    const email = (payload as { email?: unknown } | null)?.email;
    return typeof email === "string" ? normalizeEmail(email) : undefined;
  } catch {
    return undefined;
  }
}

export const VERIFY_IN_SESSION = "VERIFY_IN_SESSION";

/** Back to the invitation page with a reason, but only to a path on this instance. */
function verificationRefused(callbackURL: unknown) {
  const base = new URL(baseURL);
  const target = typeof callbackURL === "string" && callbackURL.startsWith("/") && !callbackURL.startsWith("//")
    ? new URL(callbackURL, base) : undefined;
  if (!target || target.origin !== base.origin) {
    return new APIError("FORBIDDEN", { message: "Open the link while signed in to this account", code: VERIFY_IN_SESSION });
  }
  target.searchParams.set("error", VERIFY_IN_SESSION);
  return new APIError("FOUND", undefined, { Location: target.href });
}

async function accountExists(email: string) {
  const [existing] = await authDb.select({ id: schema.user.id }).from(schema.user)
    .where(eq(schema.user.email, normalizeEmail(email))).limit(1);
  return Boolean(existing);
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
    storeIdentifier: { default: "plain", overrides: { "reset-password:": "hashed" } },
  },
  baseURL,
  rateLimit: authRateLimitDisabled(baseURL) ? { enabled: false } : undefined,
  secret: requiredEnv("BETTER_AUTH_SECRET"),
  disabledPaths: ["/organization/invite-member", "/organization/cancel-invitation"],
  emailVerification: {
    expiresIn: 60 * 60,
    sendVerificationEmail: ({ user, url }) => sendMail(
      user.email,
      "Life OS — potwierdź adres e-mail",
      `Potwierdź adres e-mail, aby móc przyjąć zaproszenie do gospodarstwa. Link jest ważny przez godzinę `
        + `i działa w przeglądarce, w której logujesz się do Life OS.\n\n${url}\n\n`
        + "Jeśli to nie Ty zakładasz konto na ten adres, nie otwieraj linku. Na stronie logowania wybierz "
        + "„Nie pamiętam hasła”: ustawisz własne hasło, a inne sesje zostaną wylogowane.",
    ),
  },
  hooks: {
    // Runs before the sign-up handler, which would otherwise answer "user already exists" to anyone:
    // a refused address and an address with an account get the same response.
    before: createAuthMiddleware(async (ctx) => {
      // A verification link confirms the address only inside that account's own session. Otherwise someone who
      // registered an invited address without its mailbox could get the real owner to click the mail and then
      // accept the invitation. The owner, signed out, is refused and can take the account over with a password reset.
      if (ctx.path === "/verify-email") {
        const session = await getSessionFromCtx(ctx);
        const email = verificationTokenEmail(ctx.query?.token);
        if (!session || !email || normalizeEmail(session.user.email) !== email) throw verificationRefused(ctx.query?.callbackURL);
        return;
      }
      if (ctx.path !== "/sign-up/email" || registrationPolicy().open) return;
      const email: unknown = ctx.body?.email;
      if (typeof email !== "string" || !(await registrationAllowed(email)) || await accountExists(email)) {
        throw registrationDenied();
      }
    }),
  },
  databaseHooks: {
    // Backstop under every path that inserts a user (sign-up, any future social or admin plugin, direct API calls).
    user: {
      create: {
        before: async (user) => {
          if (!(await registrationAllowed(user.email))) throw registrationDenied();
        },
      },
    },
  },
  database: drizzleAdapter(authDb, { provider: "pg", schema, transaction: true }),
});
