import { sql, type SQL } from "drizzle-orm";
import type { SearchQuery } from "./query";

/**
 * The matching of `query.ts` in SQL. No index helps here: under row level security PostgreSQL may use only "leakproof"
 * operators for one, and neither LIKE nor ~ is (checked with `pg_trgm`, docs/rozwoj.md "Wyszukiwarka"). So every source
 * narrows its rows by household first, and rows of other tables (steps, ingredients) are read in a MATERIALIZED CTE:
 * there the access rule is checked against a hash of the visible parents instead of once per row.
 */

/** One text of a title and whatever else is searched, to be matched as a whole. */
export const together = (...parts: SQL[]) => sql`concat_ws(E'\\n', ${sql.join(parts, sql`, `)})`;

/** Every word is somewhere in `text`, or is the amount. */
export function matches(query: SearchQuery, text: SQL, amount?: SQL): SQL {
  const words = sql.join(query.words.map((word) => amount && word.amount
    ? sql`(${text} ~ ${word.sql} or ${between(amount, word.amount)})` : sql`${text} ~ ${word.sql}`), sql` and `);
  return amount && query.amount ? sql`((${words}) or ${between(amount, query.amount)})` : sql`(${words})`;
}

const between = (amount: SQL, { from, to }: { from: bigint; to: bigint }) => sql`${amount} between ${from.toString()}::bigint and ${to.toString()}::bigint`;

/** At least one word is in `text`: narrows rows that are matched later together with their parent. */
export const matchesAny = (query: SearchQuery, text: SQL) => sql`${text} ~ ${query.words.map((word) => word.sql).join("|")}`;

/** `score` of `query.ts` for a row that matches. */
export function rankOf(query: SearchQuery, title: SQL, amount?: SQL): SQL {
  const every = (source: "sql" | "sqlStart") => sql.join(query.words.map((word) => sql`${title} ~ ${word[source]}`), sql` and `);
  return sql`case
    ${amount && query.amount ? sql`when ${amount} = ${query.amount.from.toString()}::bigint then 0 when ${between(amount, query.amount)} then 1` : sql``}
    when ${title} ~ ${query.sqlPrefix} then 0
    when ${every("sqlStart")} then 1
    when ${every("sql")} then 2
    else 3 end`;
}
