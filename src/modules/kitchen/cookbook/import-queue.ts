/**
 * The import screen's queue of fragments: which to send next, what each answer means, and what is
 * kept to resume. Pure and client-safe; the screen does the requests (`use-cookbook-import.ts`).
 *
 * Contract of `POST /przepisy/import/fragment` (docs/rozwoj.md, "Import książek kucharskich"):
 * - at most `cookbookConcurrentPerUser` reads at once;
 * - `input_too_long` / `output_too_long`: split the fragment (`splitCookbookChunk`) and send both
 *   halves; a fragment too small to split is skipped and its pages listed for copying by hand;
 * - 429 `busy`: wait `retryAfterMs` and go on; 429 `daily`: stop and keep the progress, so the
 *   import resumes from the first unfinished fragment (also the next day);
 * - any other failure of one fragment marks it for a retry and the rest goes on.
 * A 429 is never the fragment's failure, and 401/403/404 stop the whole import, keeping progress.
 */
import { itemNameKey } from "../merge";
import { splitCookbookChunk, type CookbookChunk } from "./chunks";
import { mergeCookbookRecipes } from "./dedupe";
import { cookbookConcurrentPerUser } from "./limits";
import type { CookbookFragmentResponse, CookbookLimitKind, CookbookRecipePreview } from "./request";

/** Where a recipe is in the book: the printed number (`printed`), or the page of the file ("s. N pliku"). */
export type CookbookSourcePage = { page: number; printed: boolean };
export type CookbookImportedRecipe = CookbookRecipePreview & { source: CookbookSourcePage | null };

export type CookbookJobStatus = "pending" | "running" | "done" | "failed" | "skipped";
export type CookbookJob = {
  /** `cookbookChunkFingerprint` of the chunk: the same text gives the same id after a reload. */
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
  recipes: CookbookImportedRecipe[];
  warnings: string[];
  pause: CookbookPause | null;
};

/** What the progress, the resume and the summary are built from; no book text. */
export type CookbookSavedQueue = {
  done: string[];
  skipped: { id: string; error: string }[];
  splits: string[];
  recipes: CookbookImportedRecipe[];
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
 * cyrb53: a fast 53-bit string hash (public domain, by bryc). Only to recognise the same fragment
 * after a reload; it works without `crypto.subtle`, which plain-http addresses on a home network lack.
 */
function cyrb53(text: string, seed = 0): string {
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

/** A fragment, or its halves when it was split before (again, as many times as recorded). */
function expand(chunk: CookbookChunk, splits: ReadonlySet<string>): CookbookJob[] {
  const item = job(chunk);
  if (!splits.has(item.id)) return [item];
  const halves = splitCookbookChunk(chunk);
  return halves ? halves.flatMap((half) => expand(half, splits)) : [item];
}

/** A new queue for the book's fragments, or a resumed one: finished fragments of `saved` are not sent again. */
export function createCookbookQueue(chunks: readonly CookbookChunk[], saved?: CookbookSavedQueue): CookbookQueue {
  const splits = new Set(saved?.splits ?? []);
  const done = new Set(saved?.done ?? []);
  const skipped = new Map((saved?.skipped ?? []).map(({ id, error }) => [id, error]));
  const jobs = chunks.flatMap((chunk) => expand(chunk, splits)).map((item): CookbookJob => {
    if (done.has(item.id)) return { ...item, status: "done" };
    const error = skipped.get(item.id);
    return error === undefined ? item : { ...item, status: "skipped", error };
  });
  return { jobs, splits: [...splits], recipes: saved?.recipes ?? [], warnings: saved?.warnings ?? [], pause: null };
}

/** How many fragments of `saved` this file has already read: 0 means another file (or another range). */
export function matchedFragments(queue: CookbookQueue): number {
  return queue.jobs.filter(({ status }) => status === "done" || status === "skipped").length;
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
  `Model nie odczytał tych stron nawet po podziale. Przepisy z ${pages} dodaj ręcznie.`;

/** Applies the answer for one fragment. `now` is for the wait after a busy 429. */
export function finishCookbookJob(queue: CookbookQueue, id: string, outcome: CookbookFragmentOutcome, now: number): CookbookQueue {
  const item = queue.jobs.find((candidate) => candidate.id === id);
  if (!item) return queue;
  switch (outcome.kind) {
    case "recipes": {
      const warnings = [...new Set([...queue.warnings, ...outcome.warnings])];
      return { ...update(queue, id, { status: "done" }), recipes: mergeCookbookRecipes(queue.recipes, outcome.recipes), warnings };
    }
    case "split": {
      const halves = splitCookbookChunk(item.chunk);
      if (!halves) return update(queue, id, { status: "skipped", error: cookbookUnsplittableMessage(chunkPagesLabel(item.chunk)) });
      const index = queue.jobs.indexOf(item);
      return {
        ...queue,
        jobs: [...queue.jobs.slice(0, index), ...halves.map(job), ...queue.jobs.slice(index + 1)],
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

export type CookbookProgress = {
  total: number;
  /** Fragments with an answer (read, skipped or failed). */
  finished: number;
  /** 1-based number of the first fragment still to read (the one the import resumes from); `total + 1` when none. */
  current: number;
  recipes: number;
  failed: CookbookJob[];
  skipped: CookbookJob[];
  running: number;
  /** Nothing is pending or running: the queue ended (some fragments may have failed). */
  complete: boolean;
};

export function cookbookProgress(queue: CookbookQueue): CookbookProgress {
  const { jobs } = queue;
  const open = jobs.findIndex(({ status }) => status === "pending" || status === "running");
  return {
    total: jobs.length,
    finished: jobs.filter(({ status }) => status !== "pending" && status !== "running").length,
    current: open === -1 ? jobs.length + 1 : open + 1,
    recipes: queue.recipes.length,
    failed: jobs.filter(({ status }) => status === "failed"),
    skipped: jobs.filter(({ status }) => status === "skipped"),
    running: jobs.filter(({ status }) => status === "running").length,
    complete: open === -1,
  };
}

/** What a resume needs; failed fragments are not kept, so they are read again. */
export function savedCookbookQueue(queue: CookbookQueue): CookbookSavedQueue {
  return {
    done: queue.jobs.filter(({ status }) => status === "done").map(({ id }) => id),
    skipped: queue.jobs.flatMap(({ id, status, error }) => (status === "skipped" ? [{ id, error: error ?? "" }] : [])),
    splits: queue.splits,
    recipes: queue.recipes,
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

/** The recipes without the given preview rows (`cookbookRecipeKeys`), e.g. after saving them from an unfinished import. */
export function withoutCookbookRecipes(recipes: readonly CookbookImportedRecipe[], keys: ReadonlySet<string>): CookbookImportedRecipe[] {
  const rowKeys = cookbookRecipeKeys(recipes);
  return recipes.filter((_, index) => !keys.has(rowKeys[index]));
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
