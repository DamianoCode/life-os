import { itemKey, tidy } from "../kitchen/merge";
import { sortBatchesFefo, type PantryBatch } from "./group";
import { guessLocation } from "./locations";
import type { PantryAddInput } from "./validation";
import type { PantryLocation } from "./vocabulary";

export type PantryAddPlan = {
  updates: { id: string; quantity: number; expiresOn?: string | null; location?: PantryLocation }[];
  inserts: (Required<Omit<PantryAddInput, "location">> & { location: PantryLocation })[];
};

type Working = PantryBatch & { isNew: boolean };
type Update = PantryAddPlan["updates"][number];

/** New rows sort after every existing row of the same date, so the location of an existing batch wins. */
const NEW_ROW_CREATED_AT = new Date(8.64e15);

/**
 * Merges new stock into the pantry, item by item in the order given (so duplicates in `incoming` merge too):
 * 1. same product and same expiry as a batch in stock -> add to it;
 * 2. else the product has an emptied placeholder row -> reuse it (quantity, expiry, location if given);
 * 3. else insert a new batch; location is the given one, else the product's current one, else a guess.
 */
export function planPantryAdd(existing: readonly PantryBatch[], incoming: readonly PantryAddInput[]): PantryAddPlan {
  const byProduct = new Map<string, Working[]>();
  for (const batch of existing) {
    const key = itemKey(batch.name, batch.unit);
    const list = byProduct.get(key) ?? [];
    list.push({ ...batch, isNew: false });
    byProduct.set(key, list);
  }

  const updates = new Map<string, Update>();
  const touch = (id: string, quantity: number, extra: Partial<Update> = {}) => {
    updates.set(id, { ...updates.get(id), id, quantity, ...extra });
  };
  const inserts: Working[] = [];

  for (const item of incoming) {
    if (!Number.isFinite(item.quantity) || item.quantity <= 0) throw new RangeError(`Quantity must be positive, got ${item.quantity}`);
    const quantity = tidy(item.quantity);
    const key = itemKey(item.name, item.unit);
    const batches = byProduct.get(key) ?? [];
    byProduct.set(key, batches);

    const sameExpiry = batches.find((batch) => batch.quantity > 0 && batch.expiresOn === item.expiresOn);
    if (sameExpiry) {
      sameExpiry.quantity = tidy(sameExpiry.quantity + quantity);
      if (!sameExpiry.isNew) touch(sameExpiry.id, sameExpiry.quantity);
      continue;
    }

    const placeholder = sortBatchesFefo(batches).find((batch) => batch.quantity === 0);
    if (placeholder) {
      placeholder.quantity = quantity;
      placeholder.expiresOn = item.expiresOn;
      if (item.location) placeholder.location = item.location;
      touch(placeholder.id, quantity, { expiresOn: item.expiresOn, ...(item.location ? { location: item.location } : {}) });
      continue;
    }

    const created: Working = {
      id: `new:${inserts.length}`,
      name: item.name.trim(),
      quantity,
      unit: item.unit,
      location: item.location ?? sortBatchesFefo(batches)[0]?.location ?? guessLocation(item.name),
      expiresOn: item.expiresOn,
      createdAt: NEW_ROW_CREATED_AT,
      isNew: true,
    };
    batches.push(created);
    inserts.push(created);
  }

  return {
    updates: [...updates.values()],
    inserts: inserts.map(({ name, quantity, unit, location, expiresOn }) => ({ name, quantity, unit, location, expiresOn })),
  };
}
