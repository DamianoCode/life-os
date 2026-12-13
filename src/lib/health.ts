import { Client } from "pg";

/** One dependency of the health check; rejects when it does not answer. */
export type HealthProbe = () => Promise<void>;

/**
 * A health check shared by every caller: at most one run at a time (concurrent callers wait for it) and its result
 * reused for `cacheMs`, so a public endpoint cannot multiply work while the database is slow.
 */
export function createHealthCheck(probes: HealthProbe[], options: { cacheMs: number; now?: () => number }) {
  const now = options.now ?? Date.now;
  let running: Promise<boolean> | null = null;
  let last: { ok: boolean; at: number } | null = null;
  return function check(): Promise<boolean> {
    if (last && now() - last.at < options.cacheMs) return Promise.resolve(last.ok);
    running ??= Promise.all(probes.map((probe) => probe()))
      .then(() => true, () => false)
      .then((ok) => {
        last = { ok, at: now() };
        running = null;
        return ok;
      });
    return running;
  };
}

/**
 * Connects as one role on its own short-lived connection (outside the app's pools, so a full pool neither blocks
 * the check nor gets an extra wait in its queue), with limits on connecting and on the query.
 */
export function databaseProbe(connectionString: () => string, timeoutMs: number): HealthProbe {
  return async () => {
    const client = new Client({
      connectionString: connectionString(),
      connectionTimeoutMillis: timeoutMs,
      query_timeout: timeoutMs,
      statement_timeout: timeoutMs,
    });
    try {
      await client.connect();
      await client.query("select 1");
    } finally {
      await client.end().catch(() => undefined);
    }
  };
}
