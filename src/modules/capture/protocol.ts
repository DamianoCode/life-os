/** What the "Dodaj cokolwiek" screen and the server say to each other. Shared by both, so no zod and no server code here. */
import type { AiProposal } from "./ai";
import type { captureKeyKinds } from "../../db/capture-schema";

export const captureReadPath = "/dodaj/rozpoznaj";
export const captureSavePath = "/dodaj/zapis";

export type CaptureReadResponse = { ok: true; proposals: AiProposal[] } | { ok: false; error: string };

/**
 * One entry to save, with the fields of its module's own form (`src/modules/capture/save.ts` checks them with that module's
 * schema). `id` stays the same when the entry is sent again, so it is saved once. Shopping is not here: it goes through the
 * shopping list's queue.
 */
export type SavedKind = (typeof captureKeyKinds)[number];
export type SaveEntry = { id: string; kind: SavedKind; data: Record<string, unknown> };
export type SaveRequest = { userId: string; entries: SaveEntry[] };

export type SaveResult =
  | { id: string; status: "saved" }
  /** `field`: the input to correct, by the card's name for it. */
  | { id: string; status: "refused"; error: string; field?: SaveField }
  /** Saved before with other values: the first try got through and the entry was corrected since. */
  | { id: string; status: "changed"; error: string };
export type SaveField = "text" | "day" | "time" | "endTime" | "repeat" | "person" | "amount" | "category" | "source" | "quantity" | "package" | "expiresOn";
export type SaveResponse = { ok: true; results: SaveResult[] } | { ok: false; error: string; code?: "other_account" };
