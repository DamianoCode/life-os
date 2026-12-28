import { DrizzleQueryError, sql } from "drizzle-orm";
import { DatabaseError } from "pg";
import { asUser } from "../../db/database";
import { todayInWarsaw } from "../../lib/warsaw-date";
import { hasSimilar, parseQuery, type SearchQuery } from "./query";
import type { RankedHit } from "./source";
import { searchSources } from "./sources";
import { groupSize, noResults, searchKinds, type SearchKind, type SearchResults } from "./types";

/** Not a member of the household (any more). */
export class SearchAccessError extends Error {}

/**
 * Looks through every source as the person, one after another in one read-only transaction: together they take about as
 * long as one page's queries, and one search never holds more than one of the pool's few connections. When nothing
 * matches as written, titles are tried once more with one letter wrong.
 */
export async function search(userId: string, { text, householdId, kind = null, limit = groupSize, today = todayInWarsaw() }: {
  text: string; householdId?: string; kind?: SearchKind | null; limit?: number; today?: string;
}): Promise<SearchResults> {
  const query = parseQuery(text);
  if (!query) return noResults;
  const sources = searchSources.filter((source) => (householdId || !source.householdOnly) && (kind === null || source.kind === kind));
  try {
    return await asUser(userId, async (tx) => {
      if (householdId) {
        const { rows } = await tx.execute<{ member: boolean }>(sql`select public.is_household_member(${householdId}) as member`);
        if (!rows[0]?.member) throw new SearchAccessError();
      }
      const run = async (query: SearchQuery, similar: boolean): Promise<SearchResults> => {
        const groups: { kind: SearchKind; total: number; hits: RankedHit[] }[] = [];
        for (const source of sources) {
          const { total, hits } = await source.find({ tx, userId, householdId, query, titlesOnly: similar, limit, today });
          if (hits.length > 0) groups.push({ kind: source.kind, total, hits });
        }
        // The group with the best hit first; equally good ones keep their usual order.
        groups.sort((left, right) => left.hits[0].rank - right.hits[0].rank || searchKinds.indexOf(left.kind) - searchKinds.indexOf(right.kind));
        return {
          query: query.text, similar, total: groups.reduce((sum, group) => sum + group.total, 0),
          groups: groups.map((group) => ({ ...group, hits: group.hits.map(({ rank: _rank, ...hit }) => hit) })),
        };
      };
      const results = await run(query, false);
      const similar = results.total === 0 && hasSimilar(query) ? parseQuery(text, { similar: true }) : null;
      return similar ? run(similar, true) : results;
    }, { accessMode: "read only" });
  } catch (error) {
    // Drizzle's error carries the query with its parameters: the text searched for must not reach the log.
    if (error instanceof DrizzleQueryError) {
      throw new Error(`Wyszukiwanie: błąd bazy ${error.cause instanceof DatabaseError ? error.cause.code : "(połączenie)"}`);
    }
    throw error;
  }
}
