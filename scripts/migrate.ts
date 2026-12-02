import "dotenv/config";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { requiredEnv } from "../src/lib/env";

async function main() {
  const pool = new Pool({ connectionString: requiredEnv("MIGRATION_DATABASE_URL") });
  try {
    await migrate(drizzle(pool), { migrationsFolder: "drizzle" });
    console.log("Migracje zakończone.");
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
