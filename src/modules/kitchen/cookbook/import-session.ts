/**
 * The unfinished import kept in the tab (`sessionStorage`), so it survives a reload and a stop at the
 * daily limit. Only what the resume needs: the book's identity (a hash of its text and the page
 * range), its title, which fragments are read (fingerprints) and the recipes found. Never the book's
 * text or the file: after a reload the person picks the same file again, its text is read again on
 * the device, and a resume goes on only when the book's identity is the same. Pure: the storage is
 * passed in.
 *
 * The person's edits in the preview (titles, a save waiting for its answer) are a second, small entry,
 * so typing a title does not rewrite the whole progress.
 */
import { z } from "zod";
import type { CookbookSavedQueue } from "./import-queue";

export type CookbookPageRange = { from: number | null; to: number | null };

export type CookbookSavedImport = {
  version: 2;
  /** `cookbookBookId`: the text of the pages read and the range. */
  bookId: string;
  /** For the message "pick the same file"; not used to recognise it. */
  fileName: string;
  range: CookbookPageRange;
  book: string;
  /** Fragments of the whole book (halves of split ones counted), for "porcja N z M" before the file is read again. */
  total: number;
  /** 1-based fragment the import resumes from: the first one not read (failed ones included). */
  resumeAt: number;
  /** Fragments not read yet, failed ones included: the import is over only when there are none. */
  remaining: number;
  requestKey: string;
  queue: CookbookSavedQueue;
};

/** A save sent without a clear answer (the connection broke): it is sent again exactly as it was. */
export type CookbookPendingSave = { requestKey: string; keys: string[]; titles: Record<string, string>; book: string; allowDuplicates: string[] };
/** `book`: the book's title as last typed in the preview. */
export type CookbookImportEdits = { titles: Record<string, string>; book?: string; pending: CookbookPendingSave | null };

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** One unfinished import per person and household in a tab. */
export const cookbookImportStorageKey = (userId: string, householdId: string) => `life-os:import-ksiazki:${userId}:${householdId}`;
const editsKey = (key: string) => `${key}:edycje`;

const copySchema = z.object({ title: z.string(), page: z.number().nullable(), instructions: z.string(), ingredients: z.array(z.object({ line: z.string() })) });
// Recipes are checked again on save; here only the shape the screen relies on.
const savedSchema = z.object({
  version: z.literal(2),
  bookId: z.string(),
  fileName: z.string(),
  range: z.object({ from: z.number().int().positive().nullable(), to: z.number().int().positive().nullable() }),
  book: z.string(),
  total: z.number().int().nonnegative(),
  resumeAt: z.number().int().positive(),
  remaining: z.number().int().nonnegative(),
  requestKey: z.string(),
  queue: z.object({
    done: z.array(z.string()),
    splits: z.array(z.string()),
    found: z.array(z.looseObject({ title: z.string(), page: z.number().nullable(), instructions: z.string(), ingredients: z.array(z.looseObject({ line: z.string() })) })),
    saved: z.array(copySchema),
    warnings: z.array(z.string()),
  }),
});
const editsSchema = z.object({
  titles: z.record(z.string(), z.string()),
  book: z.string().optional(),
  pending: z.object({
    requestKey: z.string(), keys: z.array(z.string()), titles: z.record(z.string(), z.string()), book: z.string(), allowDuplicates: z.array(z.string()),
  }).nullable(),
});

function load(storage: StorageLike | null, key: string, schema: z.ZodType): unknown {
  try {
    const raw = storage?.getItem(key);
    if (!raw) return null;
    const parsed = schema.safeParse(JSON.parse(raw));
    if (!parsed.success) {
      storage?.removeItem(key);
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

/** `false` when the tab cannot keep it (storage full or blocked); the import then lives only in memory. */
function store(storage: StorageLike | null, key: string, value: unknown): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export const loadCookbookImport = (storage: StorageLike | null, key: string) =>
  load(storage, key, savedSchema) as CookbookSavedImport | null;
export const storeCookbookImport = (storage: StorageLike | null, key: string, value: CookbookSavedImport) => store(storage, key, value);

export const emptyCookbookEdits: CookbookImportEdits = { titles: {}, pending: null };
export const loadCookbookEdits = (storage: StorageLike | null, key: string): CookbookImportEdits =>
  (load(storage, editsKey(key), editsSchema) as CookbookImportEdits | null) ?? emptyCookbookEdits;
export const storeCookbookEdits = (storage: StorageLike | null, key: string, value: CookbookImportEdits) => store(storage, editsKey(key), value);

/** Ends the kept import: the progress and the edits. */
export function clearCookbookImport(storage: StorageLike | null, key: string): void {
  try {
    storage?.removeItem(key);
    storage?.removeItem(editsKey(key));
  } catch {
    // Blocked storage has nothing to clear.
  }
}
