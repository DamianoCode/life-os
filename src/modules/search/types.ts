/** What the search finds, in the order groups with equally good hits are shown. */
export const searchKinds = ["task", "event", "recipe", "meal", "shopping", "price", "pantry", "expense", "bill", "goal", "screen"] as const;
export type SearchKind = (typeof searchKinds)[number];

/** Heading of each group and the value of `?rodzaj=`. */
export const searchKindLabels: Record<SearchKind, { label: string; param: string }> = {
  task: { label: "Zadania", param: "zadania" },
  event: { label: "Wydarzenia", param: "wydarzenia" },
  recipe: { label: "Przepisy", param: "przepisy" },
  meal: { label: "Jadłospis", param: "jadlospis" },
  shopping: { label: "Zakupy", param: "zakupy" },
  price: { label: "Ceny", param: "ceny" },
  pantry: { label: "Zapasy", param: "zapasy" },
  expense: { label: "Wydatki", param: "wydatki" },
  bill: { label: "Stałe opłaty", param: "oplaty" },
  goal: { label: "Cele", param: "cele" },
  screen: { label: "Ekrany i ustawienia", param: "ekrany" },
};

/** A text with the ranges `[from, to)` that matched. */
export type Marked = { text: string; marks: [number, number][] };

export type SearchHit = {
  id: string;
  title: Marked;
  /** The line of a note, a step, an ingredient… that matched when the title alone did not. */
  snippet?: Marked;
  /** What tells it apart, ready to show: the day, the person, the category. */
  details: string[];
  amount?: Marked;
  /** Finished, in words: "zrobione wczoraj", "kupione". */
  done?: string;
  /** Only for what can be either. */
  scope?: "private" | "shared";
  /** Leads to this very thing. */
  href: string;
};

export type SearchGroup = { kind: SearchKind; total: number; hits: SearchHit[] };

export type SearchResults = {
  /** The text searched for, tidied; empty when it was too short to search. */
  query: string;
  total: number;
  groups: SearchGroup[];
  /** Nothing matched as written; these differ by one letter. */
  similar: boolean;
};

export const noResults: SearchResults = { query: "", total: 0, groups: [], similar: false };

export const searchTextMaxLength = 120;
/** Hits per group, and per page of one group. */
export const groupSize = 4;
export const pageSize = 30;
export const maxShown = 300;

export const searchPath = "/szukaj";
/** Asked with POST while typing, so the text stays out of addresses, caches and logs. */
export const searchAnswerPath = "/szukaj/wyniki";
export type SearchRequest = { text: string; householdId: string | null; kind: SearchKind | null };
export type SearchResponse = { ok: true; results: SearchResults } | { ok: false; error: string };

/** The address of the search page. */
export function searchHref({ householdId, text, kind, shown }: { householdId?: string; text?: string; kind?: SearchKind | null; shown?: number }): string {
  const params = new URLSearchParams();
  if (householdId) params.set("dom", householdId);
  if (text) params.set("q", text);
  if (kind) params.set("rodzaj", searchKindLabels[kind].param);
  if (shown && shown > pageSize) params.set("ile", String(shown));
  const search = params.toString();
  return search ? `${searchPath}?${search}` : searchPath;
}

/** `?wynik=`: the DOM id of the thing found, for screens that show many (see `src/app/_search/reveal-found.tsx`). */
export const foundParam = "wynik";
export function foundHref(path: string, params: Record<string, string>, domId: string): string {
  return `${path}?${new URLSearchParams({ ...params, [foundParam]: domId })}#${domId}`;
}
