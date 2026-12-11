import { sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db/database";

/** A database that does not answer within this time counts as down (the pool itself would wait without limit). */
const databaseTimeoutMs = 3000;

const headers = { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" };

/**
 * Health check for the container and the proxy: 200 when the server and the database answer, otherwise 503.
 * Public and without details, so it says nothing about the setup.
 */
export async function GET() {
  // Never prerendered at build: every request asks the database.
  await connection();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timeout")), databaseTimeoutMs);
  });
  try {
    await Promise.race([db.execute(sql`select 1`), timeout]);
    return new Response("ok\n", { headers });
  } catch (error) {
    console.error("[zdrowie] Database check failed:", error instanceof Error ? error.name : "unknown");
    return new Response("niedostępna\n", { status: 503, headers });
  } finally {
    clearTimeout(timer);
  }
}
