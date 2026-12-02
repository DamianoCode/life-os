import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { authOptions } from "../src/lib/auth-options";

// Schema generation only. Neither the adapter nor the CLI needs a connection.
export const auth = betterAuth({
  ...authOptions(),
  database: drizzleAdapter(drizzle(new Pool()), { provider: "pg" }),
});
