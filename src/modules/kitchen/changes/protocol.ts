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

/** "This item is bought" / "to buy again". The only kind for now; adding items offline will be another one. */
export type CheckChange = {
  kind: "check";
  /** Identity of this one choice, to match the answer. */
  id: string;
  itemId: string;
  checked: boolean;
  seen: SeenItem;
};

export type ShoppingChange = CheckChange;

/**
 * `resent`: an earlier request with this change ended without an answer, so it may have been saved already. The server
 * then applies it only to the version the person saw: saving moves the version, so nothing is ever applied twice.
 */
export type SentChange = ShoppingChange & { resent?: boolean };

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

export type ConflictReason =
  /** Someone removed the item. */
  | "removed"
  /** The row is another product now ("mleko" → "jogurt"). */
  | "renamed"
  /** To buy again, but someone settled it with an expense meanwhile; un-ticking would drop that link. */
  | "settled"
  /** To buy again, but someone moved it to the pantry meanwhile. */
  | "transferred"
  /** Sent again without knowing whether the first one was saved, and the row changed since. */
  | "changed";

export type ChangeResult =
  | { id: string; status: "saved"; item: ChangedItem }
  /** `name`: what the row is called now, for `renamed`. */
  | { id: string; status: "conflict"; reason: ConflictReason; name?: string; item?: ChangedItem }
  /** Not a change this server understands. */
  | { id: string; status: "invalid" };

export type ChangesResponse =
  | { ok: true; results: ChangeResult[] }
  | { ok: false; error: string; code?: "other_account" | "no_access" };
