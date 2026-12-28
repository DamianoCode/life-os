import type { AisleId, IngredientUnit } from "../vocabulary";

/**
 * What the shopping list's queue sends to `POST /zakupy/zmiany` and gets back. Shared by the browser and the server, so
 * no zod here. A queue may outlive a deployment: change these shapes only by adding (a new `kind`, an optional field).
 */

/** Address of the Route Handler (`src/app/zakupy/zmiany/route.ts`); stable across deployments, unlike a Server Action. */
export const shoppingChangesPath = "/zakupy/zmiany";
export const changesPerRequest = 50;
/** 50 changes with the longest names stay far below it, and below the browser's 64 KiB limit for `keepalive`. */
export const changesMaxBytes = 60_000;

/** The item as the person saw it when choosing: what the server compares with the row it has now. */
export type SeenItem = {
  name: string;
  checked: boolean;
  /** Version of the row (`updated_at`). */
  updatedAt: string;
  expenseId: string | null;
  transferred: boolean;
};

/** "This item is bought" / "to buy again". */
export type CheckChange = {
  kind: "check";
  /** Identity of this one choice, to match the answer; the server keeps it, so the choice is applied once. */
  id: string;
  /** The row, or the `id` of the `AddChange` that made it when the phone does not know the row yet. */
  itemId: string;
  checked: boolean;
  seen: SeenItem;
};

/** One new item ("mleko 2 l"), merged into the list as by the quick add with a connection. */
export type AddChange = {
  kind: "add";
  /** As above. Until the row is known, a tick of this item names it by this id. */
  id: string;
  name: string;
  quantity: number | null;
  unit: IngredientUnit | null;
  /** Taken back after a request that may have saved it: undo it if so, and never add it later. */
  removed?: true;
};

export type ShoppingChange = CheckChange | AddChange;

/**
 * `resent`: an earlier request with this change ended without an answer, so it may have been saved already. The server
 * knows by the kept `id`. `at` (ms, the phone's clock) tells it when that id may have been cleaned up already.
 */
export type SentChange = ShoppingChange & { resent?: boolean; at?: number };

export type ChangesRequest = {
  householdId: string;
  /** Whose queue it is. The server refuses it when the session belongs to someone else. */
  userId: string;
  changes: SentChange[];
};

/** The row after the answer, so the list can show it before the page is read again. */
export type ChangedItem = {
  checked: boolean;
  checkedAt: string | null;
  updatedAt: string;
  expenseId: string | null;
  transferred: boolean;
};

/** The row an added item went to, perhaps one that was already there with a smaller quantity. */
export type AddedRow = { id: string; name: string; quantity: number | null; unit: IngredientUnit | null; aisle: AisleId };

export type ConflictReason =
  /** Someone removed the item. */
  | "removed"
  /** The row is another product now ("mleko" → "jogurt"). */
  | "renamed"
  /** To buy again, but someone settled it with an expense meanwhile; un-ticking would drop that link. */
  | "settled"
  /** To buy again, but someone moved it to the pantry meanwhile. */
  | "transferred"
  /** An addition cannot be taken back: the row was changed or used since. */
  | "changed"
  /** The summed quantity would be above the list's limit. */
  | "quantity"
  /** Sent again after so long that the server no longer knows whether the first one was saved. */
  | "expired";

export type ChangeResult =
  /**
   * No `item`: saved, and the row is gone since. `row`: for `add`. `itemId`: for a `check` that named its row by the
   * addition.
   */
  | { id: string; status: "saved"; item?: ChangedItem; row?: AddedRow; itemId?: string }
  /** `name`: what the row is called now, for `renamed`. */
  | { id: string; status: "conflict"; reason: ConflictReason; name?: string; item?: ChangedItem }
  /** Not a change this server understands. */
  | { id: string; status: "invalid" };

export type ChangesResponse =
  | { ok: true; results: ChangeResult[] }
  | { ok: false; error: string; code?: "other_account" | "no_access" };
