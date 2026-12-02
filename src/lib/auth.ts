import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "../db/auth-schema";
import { authOptions } from "./auth-options";
import { requiredEnv } from "./env";

const authPool = new Pool({ connectionString: requiredEnv("AUTH_DATABASE_URL"), max: 5 });

export const auth = betterAuth({
  ...authOptions,
  baseURL: requiredEnv("BETTER_AUTH_URL"),
  secret: requiredEnv("BETTER_AUTH_SECRET"),
  database: drizzleAdapter(drizzle(authPool), { provider: "pg", schema }),
});
