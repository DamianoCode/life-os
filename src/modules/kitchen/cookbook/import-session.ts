/**
 * The unfinished import kept in the tab (`sessionStorage`), so it survives a reload and a stop at the
 * daily limit. Only what the resume needs: the book's title, the page range, which fragments are
 * read (fingerprints) and the recipes found. Never the book's text or the file: after a reload the
 * person picks the same file again, its text is read again on the device, and the fragments already
 * read are recognised by their fingerprints and not sent again. Pure: the storage is passed in.
 */
import { z } from "zod";
import type { CookbookSavedQueue } from "./import-queue";

/** Name and size: a phone may give the same file a new modification time when it is picked again. */
export type CookbookFileIdentity = { name: string; size: number };
export type CookbookPageRange = { from: number | null; to: number | null };

export type CookbookSavedImport = {
  version: 1;
  file: CookbookFileIdentity;
  range: CookbookPageRange;
  book: string;
  /** Fragments of the whole book (halves of split ones counted), for "porcja N z M" before the file is read again. */
  total: number;
  /** 1-based fragment the import resumes from. */
  resumeAt: number;
  requestKey: string;
  queue: CookbookSavedQueue;
};

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** One unfinished import per person and household in a tab. */
export const cookbookImportStorageKey = (userId: string, householdId: string) => `life-os:import-ksiazki:${userId}:${householdId}`;

// Recipes are checked again on save; here only the shape the screen relies on.
const savedSchema = z.object({
  version: z.literal(1),
  file: z.object({ name: z.string(), size: z.number() }),
  range: z.object({ from: z.number().int().positive().nullable(), to: z.number().int().positive().nullable() }),
  book: z.string(),
  total: z.number().int().nonnegative(),
  resumeAt: z.number().int().positive(),
  requestKey: z.string(),
  queue: z.object({
    done: z.array(z.string()),
    skipped: z.array(z.object({ id: z.string(), error: z.string() })),
    splits: z.array(z.string()),
    recipes: z.array(z.looseObject({ title: z.string(), page: z.number().nullable(), ingredients: z.array(z.unknown()) })),
    warnings: z.array(z.string()),
  }),
});

export function loadCookbookImport(storage: StorageLike | null, key: string): CookbookSavedImport | null {
  try {
    const raw = storage?.getItem(key);
    if (!raw) return null;
    const parsed = savedSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) {
      storage?.removeItem(key);
      return null;
    }
    return parsed.data as CookbookSavedImport;
  } catch {
    return null;
  }
}

/** `false` when the tab cannot keep it (storage full or blocked); the import then lives only in memory. */
export function storeCookbookImport(storage: StorageLike | null, key: string, value: CookbookSavedImport): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function clearCookbookImport(storage: StorageLike | null, key: string): void {
  try {
    storage?.removeItem(key);
  } catch {
    // Blocked storage has nothing to clear.
  }
}

export const sameCookbookFile = (a: CookbookFileIdentity, b: CookbookFileIdentity) => a.name === b.name && a.size === b.size;
