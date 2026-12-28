import type { KeyValueStorage } from "../kitchen/changes/queue";
import type { CaptureCard } from "./cards";

/**
 * What was written in "Dodaj cokolwiek" and not saved yet, in `localStorage`: the text and the checked cards, so closing
 * the sheet, a reload or a lost answer loses nothing. The cards keep their ids, so saving again after a reload saves
 * nothing twice. Every key starts with the account; signing out removes them. No imports at run time: signing out uses it.
 */
export type CaptureDraft = { text: string; cards: CaptureCard[] };
export const emptyDraft: CaptureDraft = { text: "", cards: [] };

const root = "life-os:dodaj:1:";
const accountPrefix = (userId: string) => `${root}${encodeURIComponent(userId)}:`;
/** A household's own draft; `undefined` for an account without one. */
export const captureDraftKey = (userId: string, householdId?: string) => `${accountPrefix(userId)}szkic:${encodeURIComponent(householdId ?? "")}`;
const sourceKey = (userId: string, householdId: string) => `${accountPrefix(userId)}platnosc:${encodeURIComponent(householdId)}`;

/** Stored keys that start with `prefix`. */
export function keysWith(storage: KeyValueStorage, prefix: string): string[] {
  return Array.from({ length: storage.length }, (_, index) => storage.key(index)).filter((key): key is string => key?.startsWith(prefix) ?? false);
}

function isDraft(value: unknown): value is CaptureDraft {
  return typeof value === "object" && value !== null && "text" in value && typeof value.text === "string" && "cards" in value && Array.isArray(value.cards)
    && value.cards.every((card) => typeof card === "object" && card !== null && typeof card.id === "string" && typeof card.kind === "string"
      && typeof card.text === "string" && Array.isArray(card.unsure));
}

/** Parses a stored draft; anything unreadable counts as empty. */
export function parseDraft(stored: string | null): CaptureDraft {
  try {
    const value: unknown = JSON.parse(stored ?? "null");
    return isDraft(value) ? value : emptyDraft;
  } catch {
    return emptyDraft;
  }
}

export function writeDraft(storage: KeyValueStorage, key: string, draft: CaptureDraft) {
  if (draft.text === "" && draft.cards.length === 0) storage.removeItem(key);
  else storage.setItem(key, JSON.stringify(draft));
}

/** Who paid the last time this person chose, on this device; the only thing that may fill the choice in. */
export const rememberedSource = (storage: KeyValueStorage, userId: string, householdId: string) => storage.getItem(sourceKey(userId, householdId)) ?? "";
export const rememberSource = (storage: KeyValueStorage, userId: string, householdId: string, source: string) => storage.setItem(sourceKey(userId, householdId), source);

/** Whether any account has something here; lets signing out skip the question whose session it is. */
export const hasCaptureData = (storage: KeyValueStorage) => keysWith(storage, root).length > 0;

/** Removes the account's drafts and choices. Other accounts keep theirs. */
export function clearCaptureData(storage: KeyValueStorage, userId: string) {
  for (const key of keysWith(storage, accountPrefix(userId))) storage.removeItem(key);
}
