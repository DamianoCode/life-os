import { connection } from "next/server";

/**
 * Liveness for the container healthcheck: the server answers, without asking the database. An unhealthy container
 * is dropped from Traefik's routing, so a database outage would turn every page into the proxy's 404 instead of
 * the app's own errors. Readiness with the database is `/zdrowie`.
 */
export async function GET() {
  await connection();
  return new Response("ok\n", { headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" } });
}
