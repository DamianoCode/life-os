import type { AppTransaction } from "../../db/database";
import type { SearchQuery } from "./query";
import type { SearchHit, SearchKind } from "./types";

export type SearchContext = {
  /** Inside `asUser`: row level security decides about every row read. */
  tx: AppTransaction;
  userId: string;
  /** The chosen household, whose member the person is. */
  householdId: string | undefined;
  query: SearchQuery;
  /** Skip notes, steps and ingredients: the second try, for a misspelt word. */
  titlesOnly: boolean;
  limit: number;
  /** Warsaw calendar day. */
  today: string;
};

/** `rank`: see `score` in `query.ts`. */
export type RankedHit = SearchHit & { rank: number };
export type Found = { total: number; hits: RankedHit[] };

/**
 * One kind of thing the search looks through. To add another: a value in `searchKinds` with its label, a file here in
 * `sources/` and its line in `sources/index.ts`. Big tables match in SQL (`sql.ts`), small ones may use `score`.
 */
export type SearchSource = {
  kind: SearchKind;
  /** Everything of this kind belongs to a household; without one the source is not asked. */
  householdOnly: boolean;
  /** Best first: by rank, then the newest or nearest. */
  find(context: SearchContext): Promise<Found>;
};

/** For sources matched in memory: sorts by rank, keeping the given order within it, and cuts. */
export function best<T>(items: readonly T[], rank: (item: T) => number | null, limit: number, hit: (item: T, rank: number) => RankedHit): Found {
  const found = items.flatMap((item) => {
    const value = rank(item);
    return value === null ? [] : [{ item, value }];
  }).sort((left, right) => left.value - right.value);
  return { total: found.length, hits: found.slice(0, limit).map(({ item, value }) => hit(item, value)) };
}
