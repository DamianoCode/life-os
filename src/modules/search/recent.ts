import { keysWith } from "../capture/draft";
import type { KeyValueStorage } from "../kitchen/changes/queue";
import { searchKinds, type SearchKind } from "./types";

/**
 * The results opened last, on this device, in `localStorage`: shown before anything is typed. Kept per account and
 * household; signing out removes them. No imports at run time beyond small helpers: signing out uses it.
 */
export type RecentHit = { kind: SearchKind; id: string; title: string; href: string };

const root = "life-os:szukaj:1:";
const accountPrefix = (userId: string) => `${root}${encodeURIComponent(userId)}:`;
export const recentKey = (userId: string, householdId?: string) => `${accountPrefix(userId)}${encodeURIComponent(householdId ?? "")}`;
export const recentSize = 6;

function isRecent(value: unknown): value is RecentHit {
  if (typeof value !== "object" || value === null) return false;
  const { kind, id, title, href } = value as Partial<Record<keyof RecentHit, unknown>>;
  return searchKinds.includes(kind as SearchKind) && typeof id === "string" && typeof title === "string"
    && typeof href === "string" && /^\/(?![/\\])/.test(href);
}

export function readRecent(storage: KeyValueStorage, key: string): RecentHit[] {
  try {
    const value: unknown = JSON.parse(storage.getItem(key) ?? "[]");
    return Array.isArray(value) ? value.filter(isRecent).slice(0, recentSize) : [];
  } catch {
    return [];
  }
}

/** Puts it first; the same thing opened again moves up. */
export function rememberHit(storage: KeyValueStorage, key: string, { kind, id, title, href }: RecentHit) {
  const others = readRecent(storage, key).filter((hit) => hit.kind !== kind || hit.id !== id);
  storage.setItem(key, JSON.stringify([{ kind, id, title, href }, ...others].slice(0, recentSize)));
}

export const hasRecent = (storage: KeyValueStorage) => keysWith(storage, root).length > 0;

/** Removes what the account opened. Other accounts keep theirs. */
export function clearRecent(storage: KeyValueStorage, userId: string) {
  for (const key of keysWith(storage, accountPrefix(userId))) storage.removeItem(key);
}
