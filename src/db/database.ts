import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { requiredEnv } from "../lib/env";

export const appPool = new Pool({ connectionString: requiredEnv("APP_DATABASE_URL"), max: 5 });
export const db = drizzle(appPool);
