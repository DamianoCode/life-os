/**
 * The import screen's queue of fragments: which to send next, what each answer means, and what is
 * kept to resume. Pure and client-safe; the screen does the requests (`use-cookbook-queue.ts`).
 *
 * Contract of `POST /przepisy/import/fragment` (docs/rozwoj.md, "Import książek kucharskich"):
 * - at most `cookbookConcurrentPerUser` reads at once;
 * - `input_too_long` / `output_too_long`: split the fragment (`splitCookbookChunk`, each half strictly
 *   smaller) and send both halves; a fragment too small to split fails, to be retried by the person;
 * - 429 `busy`: wait `retryAfterMs` and go on; 429 `daily`: stop and keep the progress, so the
 *   import resumes from the first unfinished fragment (also the next day);
 * - any other failure of one fragment marks it for a retry and the rest goes on.
 * A 429 is never the fragment's failure, and 401/403/404 stop the whole import, keeping progress.
 *
 * Every copy of every recipe an answer brings is kept (`found`): the recipes shown are
 * `dedupeCookbookRecipes` of all of them, so they do not depend on the order answers arrive in.
 * Recipes saved from an unfinished import are kept as `saved` copies and hidden from later previews,
 * also when the overlap brings them back from the next fragment.
 */
import { itemNameKey } from "../merge";
import { splitCookbookChunk, type CookbookChunk } from "./chunks";
import { dedupeCookbookRecipes, sameCookbookRecipe } from "./dedupe";
import { cookbookConcurrentPerUser } from "./limits";
import type { CookbookFragmentResponse, CookbookLimitKind, CookbookRecipePreview } from "./request";

/** Where a recipe is in the book: the printed number (`printed`), or the page of the file ("s. N pliku"). */
export type CookbookSourcePage = { page: number; printed: boolean };
export type CookbookImportedRecipe = CookbookRecipePreview & { source: CookbookSourcePage | null };
/** What is kept of a saved recipe to recognise its copies: the book's reading, not the title as edited. */
export type CookbookSavedCopy = Pick<CookbookImportedRecipe, "title" | "page" | "instructions"> & { ingredients: { line: string }[] };

export type CookbookJobStatus = "pending" | "running" | "done" | "failed";
export type CookbookJob = {
  /** `cookbookChunkFingerprint` of the chunk: the same text gives the same id after a reload; unique in a queue. */
  id: string;
  chunk: CookbookChunk;
  status: CookbookJobStatus;
  error?: string;
};

export type CookbookPause =
  | { kind: "wait"; until: number; error: string }
  | { kind: "daily"; error: string; retryAfterMs: number }
  | { kind: "stopped"; error: string }
  | { kind: "cancelled" };

export type CookbookQueue = {
  /** Fragments still to read or read, in book order; a split fragment is replaced by its halves. */
  jobs: CookbookJob[];
  /** Ids of fragments that were split, so a resumed import splits them again. */
  splits: string[];
  /** Every copy of every recipe read so far, in the order the answers came. */
  found: CookbookImportedRecipe[];
  /** Recipes saved already (from an unfinished import). */
  saved: CookbookSavedCopy[];
  warnings: string[];
  pause: CookbookPause | null;
};

/** What the progress, the resume and the summary are built from; no book text. */
export type CookbookSavedQueue = {
  done: string[];
  splits: string[];
  found: CookbookImportedRecipe[];
  saved: CookbookSavedCopy[];
  warnings: string[];
};

export type CookbookFragmentOutcome =
  | { kind: "recipes"; recipes: CookbookImportedRecipe[]; warnings: string[] }
  | { kind: "split" }
  | { kind: "limit"; limit: CookbookLimitKind; retryAfterMs: number; error: string }
  | { kind: "stop"; error: string }
  | { kind: "failed"; error: string }
  | { kind: "cancelled" };

/**
 * cyrb53: a fast 53-bit string hash (public domain, by bryc). Only to recognise the same text after a
 * reload; it works without `crypto.subtle`, which plain-http addresses on a home network lack.
 */
export function cyrb53(text: string, seed = 0): string {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** The id of a fragment: its page numbers and a hash of its text. */
export function cookbookChunkFingerprint(chunk: CookbookChunk): string {
  const text = chunk.pages.map(({ page, text: pageText }) => `${page}\u0000${pageText}`).join("\u0001");
  return `${chunk.pages.map(({ page }) => page).join("-")}:${text.length}:${cyrb53(text)}`;
}

/**
 * "s. 12–18 pliku", "s. 7 pliku": the pages of the file a fragment covers, its overlap page included
 * (a fragment does not know whether its first page is the end of the page before or a whole page).
 */
export function chunkPagesLabel(chunk: CookbookChunk): string {
  const { pages } = chunk;
  const first = pages[0]?.page;
  const last = pages[pages.length - 1]?.page;
  if (first === undefined) return "";
  return first === last ? `s. ${first} pliku` : `s. ${first}–${last} pliku`;
}

const job = (chunk: CookbookChunk): CookbookJob => ({ id: cookbookChunkFingerprint(chunk), chunk, status: "pending" });

/** Deeper splits than this are not replayed (each split halves the text, so a real one stops far earlier). */
const maxSplitDepth = 16;

/** A fragment, or its halves when it was split before (again, as recorded); a cycle or a too deep record stops. */
function expand(chunk: CookbookChunk, splits: ReadonlySet<string>, seen: Set<string>, depth = 0): CookbookJob[] {
  const item = job(chunk);
  if (!splits.has(item.id) || seen.has(item.id) || depth >= maxSplitDepth) return [item];
  const halves = splitCookbookChunk(chunk);
  if (!halves) return [item];
  seen.add(item.id);
  return halves.flatMap((half) => expand(half, splits, seen, depth + 1));
}

/** One job per id: the same text twice (possible only in odd splits) is read once. */
function unique(jobs: readonly CookbookJob[], taken: ReadonlySet<string> = new Set()): CookbookJob[] {
  const ids = new Set(taken);
  return jobs.filter(({ id }) => (ids.has(id) ? false : (ids.add(id), true)));
}

/** A new queue for the book's fragments, or a resumed one: finished fragments of `saved` are not sent again. */
export function createCookbookQueue(chunks: readonly CookbookChunk[], saved?: CookbookSavedQueue): CookbookQueue {
  const splits = new Set(saved?.splits ?? []);
  const done = new Set(saved?.done ?? []);
  const jobs = unique(chunks.flatMap((chunk) => expand(chunk, splits, new Set())))
    .map((item): CookbookJob => (done.has(item.id) ? { ...item, status: "done" } : item));
  return { jobs, splits: [...splits], found: saved?.found ?? [], saved: saved?.saved ?? [], warnings: saved?.warnings ?? [], pause: null };
}

/** The recipes to show: every recipe once (from all copies read), without those saved already. */
export function cookbookQueueRecipes(queue: Pick<CookbookQueue, "found" | "saved">): CookbookImportedRecipe[] {
  return dedupeCookbookRecipes(queue.found).filter((recipe) => !queue.saved.some((copy) => sameCookbookRecipe(recipe, copy)));
}

/** How many fragments of `saved` this file has already read. */
export function matchedFragments(queue: CookbookQueue): number {
  return queue.jobs.filter(({ status }) => status === "done").length;
}

/** The fragments to start now, at most `parallel` running at once; none while paused. */
export function nextCookbookJobs(queue: CookbookQueue, parallel = cookbookConcurrentPerUser): string[] {
  if (queue.pause) return [];
  const running = queue.jobs.filter(({ status }) => status === "running").length;
  return queue.jobs.filter(({ status }) => status === "pending").slice(0, Math.max(0, parallel - running)).map(({ id }) => id);
}

const update = (queue: CookbookQueue, id: string, patch: Partial<CookbookJob>): CookbookQueue => ({
  ...queue, jobs: queue.jobs.map((item) => (item.id === id ? { ...item, ...patch } : item)),
});

export function startCookbookJob(queue: CookbookQueue, id: string): CookbookQueue {
  return update(queue, id, { status: "running", error: undefined });
}

export const cookbookUnsplittableMessage = (pages: string) =>
  `Model nie odczytał tych stron nawet po podziale (${pages}). Spróbuj ponownie później albo dodaj te przepisy ręcznie.`;

/** Applies the answer for one fragment. `now` is for the wait after a busy 429. */
export function finishCookbookJob(queue: CookbookQueue, id: string, outcome: CookbookFragmentOutcome, now: number): CookbookQueue {
  const item = queue.jobs.find((candidate) => candidate.id === id);
  if (!item || item.status !== "running") return queue;
  switch (outcome.kind) {
    case "recipes": {
      const warnings = [...new Set([...queue.warnings, ...outcome.warnings])];
      return { ...update(queue, id, { status: "done" }), found: [...queue.found, ...outcome.recipes], warnings };
    }
    case "split": {
      const halves = splitCookbookChunk(item.chunk);
      if (!halves) return update(queue, id, { status: "failed", error: cookbookUnsplittableMessage(chunkPagesLabel(item.chunk)) });
      const index = queue.jobs.indexOf(item);
      const others = new Set(queue.jobs.filter((other) => other !== item).map((other) => other.id));
      return {
        ...queue,
        jobs: [...queue.jobs.slice(0, index), ...unique(halves.map(job), others), ...queue.jobs.slice(index + 1)],
        splits: [...queue.splits, id],
      };
    }
    case "limit": {
      const back = update(queue, id, { status: "pending" });
      if (outcome.limit === "busy") {
        // Another read (a second tab) is running: wait, unless something longer already holds the queue.
        if (queue.pause && queue.pause.kind !== "wait") return back;
        const until = Math.max(now + outcome.retryAfterMs, queue.pause?.kind === "wait" ? queue.pause.until : 0);
        return { ...back, pause: { kind: "wait", until, error: outcome.error } };
      }
      return { ...back, pause: { kind: "daily", error: outcome.error, retryAfterMs: outcome.retryAfterMs } };
    }
    case "stop":
      return { ...update(queue, id, { status: "pending" }), pause: { kind: "stopped", error: outcome.error } };
    case "cancelled":
      return update(queue, id, { status: "pending" });
    case "failed":
      return update(queue, id, { status: "failed", error: outcome.error });
  }
}

/** Lifts a pause (after the wait, or when the person resumes); `retryFailed` sends failed fragments again. */
export function resumeCookbookQueue(queue: CookbookQueue, { retryFailed = false } = {}): CookbookQueue {
  return {
    ...queue,
    pause: null,
    jobs: queue.jobs.map((item) => (retryFailed && item.status === "failed" ? { ...item, status: "pending", error: undefined } : item)),
  };
}

/** Stops sending new fragments; an answer for a fragment already sent is still applied (an aborted one stays to read). */
export function cancelCookbookQueue(queue: CookbookQueue): CookbookQueue {
  // Already stopped (the daily limit, a lost session): that reason stays on screen.
  if (queue.pause && queue.pause.kind !== "wait") return queue;
  return { ...queue, pause: { kind: "cancelled" } };
}

/** Marks recipes as saved: they leave the preview, and copies the next fragments bring back stay hidden. */
export function markCookbookRecipesSaved(queue: CookbookQueue, recipes: readonly CookbookImportedRecipe[]): CookbookQueue {
  const copies = recipes.map(({ title, page, instructions, ingredients }) => ({ title, page, instructions, ingredients: ingredients.map(({ line }) => ({ line })) }));
  return { ...queue, saved: [...queue.saved, ...copies] };
}

export type CookbookProgress = {
  total: number;
  /** Fragments with an answer (read, or failed for now). */
  finished: number;
  /** 1-based number of the first fragment not read yet (pending, running or failed); `total + 1` when every one is read. */
  current: number;
  /** Fragments not read yet, failed ones included: the import is not over while there are any. */
  remaining: number;
  recipes: number;
  failed: CookbookJob[];
  running: number;
  /** Nothing is pending or running: this round ended (failed fragments may wait for a retry). */
  complete: boolean;
};

export function cookbookProgress(queue: CookbookQueue): CookbookProgress {
  const { jobs } = queue;
  const open = jobs.findIndex(({ status }) => status !== "done");
  return {
    total: jobs.length,
    finished: jobs.filter(({ status }) => status === "done" || status === "failed").length,
    current: open === -1 ? jobs.length + 1 : open + 1,
    remaining: jobs.filter(({ status }) => status !== "done").length,
    recipes: cookbookQueueRecipes(queue).length,
    failed: jobs.filter(({ status }) => status === "failed"),
    running: jobs.filter(({ status }) => status === "running").length,
    complete: !jobs.some(({ status }) => status === "pending" || status === "running"),
  };
}

/** What a resume needs; failed fragments are not kept as read, so they are read again. */
export function savedCookbookQueue(queue: CookbookQueue): CookbookSavedQueue {
  return {
    done: queue.jobs.filter(({ status }) => status === "done").map(({ id }) => id),
    splits: queue.splits,
    found: queue.found,
    saved: queue.saved,
    warnings: queue.warnings,
  };
}

/** Polish message for a failure of the request itself (no answer from the server). */
export const cookbookNetworkError = "Brak połączenia z serwerem. Ta porcja zostanie odczytana ponownie.";
const unreadable = "Nie udało się odczytać tej porcji. Spróbuj ponownie.";

/**
 * What one HTTP answer of the fragment endpoint means for the queue. `body` is the parsed JSON, or
 * `null` when the answer was not JSON (a proxy's error page). `source` gives a recipe's page as saved.
 */
export function cookbookFragmentOutcome(
  status: number,
  body: unknown,
  source: (page: number) => CookbookSourcePage,
): CookbookFragmentOutcome {
  const answer = (typeof body === "object" && body !== null ? body : {}) as Partial<CookbookFragmentResponse>;
  const error = "error" in answer && typeof answer.error === "string" ? answer.error : unreadable;
  if (status === 200 && answer.ok === true && Array.isArray(answer.recipes)) {
    return {
      kind: "recipes",
      recipes: answer.recipes.map((recipe) => ({ ...recipe, source: recipe.page === null ? null : source(recipe.page) })),
      warnings: Array.isArray(answer.warnings) ? answer.warnings.filter((item): item is string => typeof item === "string") : [],
    };
  }
  if (status === 429) {
    const retryAfterMs = "retryAfterMs" in answer && typeof answer.retryAfterMs === "number" && answer.retryAfterMs > 0 ? answer.retryAfterMs : 5_000;
    const limit = "limit" in answer && answer.limit === "busy" ? "busy" : "daily";
    return { kind: "limit", limit, retryAfterMs, error };
  }
  if ("code" in answer && (answer.code === "input_too_long" || answer.code === "output_too_long")) return { kind: "split" };
  if (status === 401 || status === 403 || status === 404) return { kind: "stop", error };
  return { kind: "failed", error };
}

/** Distinct keys for the preview rows: the page and title, numbered when the same pair comes twice. */
export function cookbookRecipeKeys(recipes: readonly Pick<CookbookImportedRecipe, "page" | "title">[]): string[] {
  const seen = new Map<string, number>();
  return recipes.map(({ page, title }) => {
    const base = `${page ?? "-"}:${itemNameKey(title)}`;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base}#${count + 1}`;
  });
}

/**
 * The identity of the book being imported: a hash of the text of every page read (with the page
 * numbers of the file and of the book) and the page range. A resume continues only the same book:
 * another file with the same name and size, another edition or another range is another import.
 */
export function cookbookBookId(
  pages: readonly { page: number; printedPage: number | null; text: string }[],
  range: { from: number | null; to: number | null },
): string {
  const text = pages.map(({ page, printedPage, text: pageText }) => `${page}/${printedPage ?? "-"}\u0000${pageText}`).join("\u0001");
  return `${range.from ?? "-"}-${range.to ?? "-"}:${pages.length}:${text.length}:${cyrb53(text)}:${cyrb53(text, 1)}`;
}
