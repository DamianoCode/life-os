import { connection } from "next/server";
import { requiredEnv } from "@/lib/env";
import { createHealthCheck, databaseProbe, type HealthProbe } from "@/lib/health";

/** Per step: connecting and the query each get this long. */
const databaseTimeoutMs = 2000;

const headers = { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" };

/** Logs the role and the error code (e.g. SQLSTATE 28P01), never the address or the password. */
function labelled(role: string, probe: HealthProbe): HealthProbe {
  return () => probe().catch((error: unknown) => {
    const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : undefined;
    console.error(`[zdrowie] ${role}: ${code ?? (error instanceof Error ? error.name : "unknown")}`);
    throw error;
  });
}

const shared = globalThis as typeof globalThis & { lifeOsHealthCheck?: () => Promise<boolean> };
/** One check per process (a build may bundle this module more than once). */
const check = shared.lifeOsHealthCheck ??= createHealthCheck([
  labelled("life_app", databaseProbe(() => requiredEnv("APP_DATABASE_URL"), databaseTimeoutMs)),
  labelled("life_auth", databaseProbe(() => requiredEnv("AUTH_DATABASE_URL"), databaseTimeoutMs)),
], { cacheMs: 5000 });

/**
 * Full health check for an external monitor and for deploys: 200 when the server and both database roles the app
 * uses answer, otherwise 503. Public and without details. The container's own healthcheck uses `/zdrowie/proces`,
 * so a database outage does not take the app out of the proxy's routing.
 */
export async function GET() {
  // Never prerendered at build: every request goes through the check.
  await connection();
  return await check()
    ? new Response("ok\n", { headers })
    : new Response("niedostępna\n", { status: 503, headers });
}
