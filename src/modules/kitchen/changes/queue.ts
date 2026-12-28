import type { AddChange, AddedRow, ChangedItem, CheckChange, ConflictReason, SeenItem, SentChange, ShoppingChange } from "./protocol";

/**
 * Changes of the shopping list waiting on this device, in `localStorage`. Chosen over IndexedDB because writing is
 * synchronous: a tick is on disk before the tap ends, also when the tab is closed at once, and the first render after
 * opening the page can already show it. Other tabs hear about it (`storage` event). It holds little: one short entry
 * per item ticked or added.
 *
 * Every item has its own key, so two tabs changing different items never overwrite each other. The key starts with the
 * account and the household; a queue only ever reads its own.
 */
export type KeyValueStorage = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

export type QueuedChange = ShoppingChange & {
  /** When it was chosen (ms), always later than what was already waiting; the order of sending and of showing. */
  at: number;
  /** A request with this change went out and brought no answer: it may have been saved. */
  attempted?: boolean;
  /** An earlier choice for the same item may have been saved, so this one must be sent even if it goes back to `seen`. */
  unsure?: boolean;
};

/** What the person still has to be told: a change that was not saved, kept until they close the message. */
export type ChangeNotice = { id: string; name: string; reason: ConflictReason | "invalid" | "no_access"; now?: string };

/**
 * A row the server has just confirmed, shown until the page's own data is at least as new. `row`: for an added item,
 * which that data may not have at all.
 */
export type ConfirmedItem = { item: ChangedItem; row?: AddedRow; at: number };

/** What a change is called in messages. */
export const changeName = (change: ShoppingChange) => change.kind === "add" ? change.name : change.seen.name;

const root = "life-os:zakupy:1:";
const noticesPart = "uwagi";
const confirmedPart = "zapisane:";
const maxNotices = 50;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

function readJson(storage: KeyValueStorage, key: string): unknown {
  try {
    return JSON.parse(storage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

function isQueued(value: unknown): value is QueuedChange {
  if (!isObject(value) || typeof value.id !== "string" || typeof value.at !== "number") return false;
  if (value.kind === "add") return typeof value.name === "string" && (value.quantity === null || typeof value.quantity === "number");
  return value.kind === "check" && typeof value.itemId === "string" && typeof value.checked === "boolean"
    && isObject(value.seen) && typeof value.seen.name === "string" && typeof value.seen.updatedAt === "string";
}

/** The very same choice: a taken back addition keeps its `id`, but is a newer one. */
const sameChoice = (a: QueuedChange, b: QueuedChange) => a.id === b.id && (a.kind === "add" && a.removed) === (b.kind === "add" && b.removed);

function isConfirmed(value: unknown): value is ConfirmedItem {
  return isObject(value) && typeof value.at === "number" && isObject(value.item) && typeof value.item.checked === "boolean"
    && typeof value.item.updatedAt === "string";
}

function keysWith(storage: KeyValueStorage, prefix: string): string[] {
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key?.startsWith(prefix)) keys.push(key);
  }
  return keys;
}

const accountPrefix = (userId: string) => `${root}${encodeURIComponent(userId)}:`;

/** How many changes of this account wait on the device, in all its households. For signing out. */
export function countAccountChanges(storage: KeyValueStorage, userId: string): number {
  return keysWith(storage, accountPrefix(userId)).filter((key) => isQueued(readJson(storage, key))).length;
}

/** Whether any account has something here; lets signing out skip the question whose session it is. */
export const hasStoredChanges = (storage: KeyValueStorage) => keysWith(storage, root).length > 0;

/** Removes everything this account left on the device: waiting changes and messages. Other accounts keep theirs. */
export function clearAccountChanges(storage: KeyValueStorage, userId: string) {
  for (const key of keysWith(storage, accountPrefix(userId))) storage.removeItem(key);
}

export type ChangeQueue = ReturnType<typeof createChangeQueue>;

export function createChangeQueue({ storage, userId, householdId, newId, now = Date.now }: {
  storage: KeyValueStorage;
  userId: string;
  householdId: string;
  newId: () => string;
  now?: () => number;
}) {
  const prefix = `${accountPrefix(userId)}${encodeURIComponent(householdId)}:`;
  const noticesKey = `${prefix}${noticesPart}`;
  const confirmedPrefix = `${prefix}${confirmedPart}`;
  // The kind is in the key: pages from before `add` skip its entries and send only their own kind.
  const checkKey = (itemId: string) => `${prefix}check:${itemId}`;
  const addKey = (id: string) => `${prefix}add:${id}`;
  const keyOf = (change: ShoppingChange) => change.kind === "add" ? addKey(change.id) : checkKey(change.itemId);
  const write = (change: QueuedChange) => storage.setItem(keyOf(change), JSON.stringify(change));
  const read = (key: string) => {
    const value = readJson(storage, key);
    return isQueued(value) ? value : null;
  };

  function list(): QueuedChange[] {
    return keysWith(storage, prefix).flatMap((key) => read(key) ?? [])
      .sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  }

  /** The server applies changes in this order, so it must hold for a pasted list and a clock moved back. */
  const nextAt = () => Math.max(now(), (list().at(-1)?.at ?? 0) + 1);

  function notices(): ChangeNotice[] {
    const value = readJson(storage, noticesKey);
    return Array.isArray(value)
      ? value.filter((entry): entry is ChangeNotice => isObject(entry) && typeof entry.id === "string" && typeof entry.name === "string")
      : [];
  }

  /** The stored entry when it is still this very choice; the person may have changed their mind while it was sent. */
  function current(change: QueuedChange): QueuedChange | null {
    const stored = read(keyOf(change));
    return stored && sameChoice(stored, change) ? stored : null;
  }

  return {
    /** Whether a `storage` event of another tab concerns this queue (`null`: everything was cleared). */
    owns: (key: string | null) => key === null || key.startsWith(prefix),
    list,
    notices,

    /**
     * The person's choice for an item; the last one counts. Going back to what the server has cancels a change that was
     * never sent, so nothing is sent for a slip of the thumb.
     */
    check(itemId: string, checked: boolean, seen: SeenItem) {
      const key = checkKey(itemId);
      const previous = read(key);
      const unsure = Boolean(previous?.attempted || previous?.unsure);
      if (checked === seen.checked && !unsure) {
        storage.removeItem(key);
        return;
      }
      const change: CheckChange = { kind: "check", id: newId(), itemId, checked, seen };
      write({ ...change, at: nextAt(), ...(unsure ? { unsure } : {}) });
    },

    /** New items, in the order written. */
    add(items: readonly Pick<AddChange, "name" | "quantity" | "unit">[]) {
      for (const { name, quantity, unit } of items) write({ kind: "add", id: newId(), name, quantity, unit, at: nextAt() });
    },

    /** Takes back an addition that still waits, with its tick. One the server may have is sent as taken back. */
    removeAdded(id: string) {
      const stored = read(addKey(id));
      storage.removeItem(checkKey(id));
      if (stored?.kind !== "add") return;
      if (stored.attempted) write({ ...stored, removed: true });
      else storage.removeItem(addKey(id));
    },

    /** The row an addition became is known: a tick still waiting under the addition's name goes on under the row's. */
    renameItem(addedId: string, row: Pick<SeenItem, "checked" | "updatedAt"> & { id: string }) {
      const stored = read(checkKey(addedId));
      if (stored?.kind !== "check") return;
      storage.removeItem(checkKey(addedId));
      const other = read(checkKey(row.id));
      if (other && other.at > stored.at) return;
      if (stored.checked === row.checked && !stored.attempted && !stored.unsure) storage.removeItem(checkKey(row.id));
      else write({ ...stored, itemId: row.id, seen: { ...stored.seen, checked: row.checked, updatedAt: row.updatedAt } });
    },

    /** Before a request: from now on these may have been saved, also when the tab dies waiting for the answer. */
    markAttempted(changes: readonly QueuedChange[]) {
      for (const change of changes) {
        const stored = current(change);
        if (stored) write({ ...stored, attempted: true });
      }
    },

    /** The server answered that it saved nothing: back to what each was before this request. */
    unmarkAttempted(changes: readonly QueuedChange[]) {
      for (const change of changes) {
        const stored = current(change);
        if (stored) write({ ...stored, attempted: change.attempted });
      }
    },

    /**
     * The server has answered this change. A newer choice for the item stays, now made against `row`, the state the
     * server has just told; when it equals that state there is nothing left to send. The expense and pantry marks stay as
     * the person saw them: un-ticking may only clear marks they knew about.
     */
    settle(change: QueuedChange, row?: Pick<SeenItem, "checked" | "updatedAt">) {
      const key = keyOf(change);
      const stored = read(key);
      if (!stored) return;
      if (sameChoice(stored, change)) {
        storage.removeItem(key);
      } else if (row && stored.kind === "check") {
        if (stored.checked === row.checked && !stored.attempted) storage.removeItem(key);
        else write({ ...stored, seen: { ...stored.seen, checked: row.checked, updatedAt: row.updatedAt }, unsure: undefined });
      }
    },

    isCurrent: (change: QueuedChange) => current(change) !== null,

    /**
     * What the server answered for an item, kept next to the queue and not only in the page's memory: a page being
     * reloaded may still get the answer and empty the queue, while the new page was read before the save.
     */
    confirm(itemId: string, item: ChangedItem, row?: AddedRow) {
      const key = `${confirmedPrefix}${itemId}`;
      const before = readJson(storage, key);
      // A tick right after the addition: the page's data may still not have the row.
      const known = row ?? (isConfirmed(before) ? before.row : undefined);
      storage.setItem(key, JSON.stringify({ item, ...(known ? { row: known } : {}), at: now() } satisfies ConfirmedItem));
    },

    confirmed(): Map<string, ConfirmedItem> {
      return new Map(keysWith(storage, confirmedPrefix).flatMap((key) => {
        const value = readJson(storage, key);
        return isConfirmed(value) ? [[key.slice(confirmedPrefix.length), value] as const] : [];
      }));
    },

    forgetConfirmed: (itemId: string) => storage.removeItem(`${confirmedPrefix}${itemId}`),

    addNotices(added: readonly ChangeNotice[]) {
      if (added.length > 0) storage.setItem(noticesKey, JSON.stringify([...notices(), ...added].slice(-maxNotices)));
    },

    clearNotices: () => storage.removeItem(noticesKey),
  };
}

/** The change as sent: what is only for this device stays here. */
export function toSentChange(change: QueuedChange): SentChange {
  const { id, at } = change;
  const sent = { id, at, ...(change.attempted ? { resent: true } : {}) };
  if (change.kind === "check") return { kind: "check", ...sent, itemId: change.itemId, checked: change.checked, seen: change.seen };
  const { name, quantity, unit, removed } = change;
  return { kind: "add", ...sent, name, quantity, unit, ...(removed ? { removed } : {}) };
}

/** A storage that never throws: `localStorage`, or this page's memory when it is blocked or full. */
export function safeStorage(getStorage: () => KeyValueStorage): KeyValueStorage {
  const memory = new Map<string, string>();
  let storage: KeyValueStorage | null = null;
  try {
    storage = getStorage();
    void storage.length;
  } catch {
    storage = null;
  }
  const keys = () => {
    const stored: string[] = [];
    for (let index = 0; index < (storage?.length ?? 0); index += 1) {
      const key = storage?.key(index);
      if (key != null && !memory.has(key)) stored.push(key);
    }
    return [...stored, ...memory.keys()];
  };
  return {
    get length() { return keys().length; },
    key: (index) => keys()[index] ?? null,
    getItem: (key) => memory.get(key) ?? storage?.getItem(key) ?? null,
    removeItem: (key) => {
      memory.delete(key);
      storage?.removeItem(key);
    },
    setItem: (key, value) => {
      try {
        if (!storage) throw new Error("No storage");
        storage.setItem(key, value);
        memory.delete(key);
      } catch {
        memory.set(key, value);
      }
    },
  };
}
