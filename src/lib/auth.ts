import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "../db/auth-schema";
import { authOptions } from "./auth-options";
import { requiredEnv } from "./env";
import { sendMail } from "./mail";

const authPool = new Pool({ connectionString: requiredEnv("AUTH_DATABASE_URL"), max: 5 });
export const authDb = drizzle(authPool);

export const auth = betterAuth({
  ...authOptions,
  baseURL: requiredEnv("BETTER_AUTH_URL"),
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
