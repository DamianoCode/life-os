import { DrizzleQueryError } from "drizzle-orm";
import { PgPreparedQuery } from "drizzle-orm/pg-core";
import { DatabaseError } from "pg";

type Run = (this: unknown, query: string, params: unknown[], run: () => Promise<unknown>) => Promise<unknown>;

/**
 * Drizzle puts a failed query's parameters into its error (message, stack and `params`), and PostgreSQL the refused row
 * into `detail`. An error nobody handled is logged by Next.js or Better Auth as it is: notes, addresses and session tokens
 * would end up in the server's log. Here every query's error loses them once, before anyone sees it; the query's text,
 * SQLSTATE and the constraint's name stay. Imported by both modules that open a database (`database.ts`, `lib/auth.ts`).
 */
export function withoutValues(error: unknown): unknown {
  if (!(error instanceof DrizzleQueryError)) return error;
  const values = `\nparams: ${error.params}`;
  const shown = error.message.endsWith(values) ? error.message.slice(0, -values.length) : "Failed query";
  if (error.stack) error.stack = error.stack.replace(error.message, () => shown);
  error.message = shown;
  error.params = [];
  if (error.cause instanceof DatabaseError) {
    error.cause.detail = undefined;
    error.cause.where = undefined;
  }
  return error;
}

// Not in Drizzle's types. tests/integration/private-errors.test.ts notices when an upgrade moves it.
const prototype = PgPreparedQuery.prototype as unknown as { queryWithCache: Run };
const marked = prototype as { lifeOsWithoutValues?: true };
if (!marked.lifeOsWithoutValues) {
  const original = prototype.queryWithCache;
  prototype.queryWithCache = function (query, params, run) {
    return original.call(this, query, params, run).catch((error: unknown) => { throw withoutValues(error); });
  };
  marked.lifeOsWithoutValues = true;
}
