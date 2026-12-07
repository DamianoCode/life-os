import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { after } from "next/server";
import { Pool } from "pg";
import * as schema from "../db/auth-schema";
import { authOptions } from "./auth-options";
import { authRateLimitDisabled, requiredEnv } from "./env";
import { sendMail } from "./mail";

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
      `Potwierdź adres e-mail, aby móc przyjąć zaproszenie do gospodarstwa. Link jest ważny przez godzinę.\n\n${url}`,
    ),
  },
  database: drizzleAdapter(authDb, { provider: "pg", schema, transaction: true }),
});
