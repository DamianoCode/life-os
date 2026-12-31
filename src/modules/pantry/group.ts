import type { PackageColumns } from "../kitchen/amounts";
import { itemKey, tidy } from "../kitchen/merge";
import type { IngredientUnit } from "../kitchen/vocabulary";
import { expiryStatus, type ExpiryStatus } from "./expiry";
import { pantryLocations, type PantryLocation } from "./vocabulary";

/** One pantry row: a product (name + unit) with at most one expiry date and one size of its packages. */
export type PantryBatch = PackageColumns & {
  id: string;
  name: string;
  quantity: number;
  unit: IngredientUnit | null;
  location: PantryLocation;
  expiresOn: string | null;
  createdAt: Date;
};

export type PantryProduct<T extends PantryBatch = PantryBatch> = {
  key: string;
  name: string;
  unit: IngredientUnit | null;
  total: number;
  location: PantryLocation;
  nearestExpiry: string | null;
  status: ExpiryStatus;
  batches: T[];
};

/** First Expired, First Out: earliest expiry first, no expiry last, then oldest row, then id. */
export function sortBatchesFefo<T extends PantryBatch>(batches: readonly T[]): T[] {
  return [...batches].sort((a, b) => {
    if (a.expiresOn !== b.expiresOn) {
      if (a.expiresOn === null) return 1;
      if (b.expiresOn === null) return -1;
      return a.expiresOn < b.expiresOn ? -1 : 1;
    }
    const byCreated = a.createdAt.getTime() - b.createdAt.getTime();
    if (byCreated !== 0) return byCreated;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

export function groupPantry<T extends PantryBatch>(rows: readonly T[], today: string): PantryProduct<T>[] {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = itemKey(row.name, row.unit);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }

  const products = [...groups].map(([key, group]): PantryProduct<T> => {
    const batches = sortBatchesFefo(group);
    const first = batches[0];
    const inStock = batches.filter((batch) => batch.quantity > 0);
    const total = tidy(batches.reduce((sum, batch) => sum + batch.quantity, 0));
    const nearestExpiry = inStock.find((batch) => batch.expiresOn !== null)?.expiresOn ?? null;
    return {
      key,
      name: first.name,
      unit: first.unit,
      total,
      location: (inStock[0] ?? first).location,
      nearestExpiry,
      status: total === 0 ? "none" : expiryStatus(nearestExpiry, today),
      batches,
    };
  });

  return products.sort(
    (a, b) => pantryLocations.indexOf(a.location) - pantryLocations.indexOf(b.location) || a.name.localeCompare(b.name, "pl"),
  );
}
