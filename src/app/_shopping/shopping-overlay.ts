import { guessAisle } from "../../modules/kitchen/aisles";
import { addQuantities, itemKey, itemNameKey, mergeTargets } from "../../modules/kitchen/merge";
import { guessLocation } from "../../modules/pantry/locations";
import type { SeenItem } from "@/modules/kitchen/changes/protocol";
import type { ConfirmedItem } from "@/modules/kitchen/changes/queue";
import type { SyncState } from "@/modules/kitchen/changes/sender";
import type { ShoppingRowData, ShownRow } from "./shopping-row";

/** To buy again: neither bought nor in the pantry nor settled, as the server does it. */
const toBuyAgain = {
  checked: false, checkedAt: null, transferred: false, settled: false, expense: null, expenseId: null, bought: null,
} as const;

/** A row written on this list, before the page's data has it: the aisle and the place guessed as the server does. */
const newRow = (row: Pick<ShoppingRowData, "id" | "name" | "quantity" | "unit" | "updatedAt">): ShoppingRowData => ({
  ...row, ...toBuyAgain, aisle: guessAisle(row.name), recipeTitle: null, pantryLocation: guessLocation(row.name),
});

function confirmedRow(item: ShoppingRowData, entry: ConfirmedItem | undefined): ShoppingRowData {
  if (!entry || entry.item.updatedAt <= item.updatedAt) return item;
  const known = { ...item, ...entry.row };
  if (!entry.item.checked) return { ...known, ...toBuyAgain, updatedAt: entry.item.updatedAt };
  const sameExpense = entry.item.expenseId === item.expenseId;
  return {
    ...known, ...entry.item,
    // The label of a new expense comes with the page's next data.
    settled: sameExpense ? item.settled : entry.item.expenseId !== null,
    expense: sameExpense ? item.expense : null,
  };
}

/** The page's data as the server is known to have it: rows it confirmed or added after this data was read. */
export function knownItems(items: readonly ShoppingRowData[], { confirmed }: Pick<SyncState, "confirmed">): ShoppingRowData[] {
  const ids = new Set(items.map(({ id }) => id));
  return [
    ...items.map((item) => confirmedRow(item, confirmed.get(item.id))),
    ...[...confirmed.values()].flatMap((entry) =>
      entry.row && !ids.has(entry.row.id) ? [confirmedRow(newRow({ ...entry.row, updatedAt: "" }), entry)] : []),
  ];
}

/**
 * What the list shows: the server's rows with the waiting changes on top, so a refresh never takes a tick back. The
 * changes are replayed in the order the server will apply them, with the same rules: an added item is summed into an
 * unticked one of the same name and unit, a later tick then belongs to both. A row that became another product meanwhile
 * shows as it is; the server will refuse that change.
 */
export function overlayChanges(items: readonly ShoppingRowData[], { changes }: Pick<SyncState, "changes">): ShownRow[] {
  const rows: ShownRow[] = [...items];
  /** The row each waiting addition went to. */
  const addedTo = new Map<string, string>();
  for (const change of changes) {
    if (change.kind === "add") {
      if (change.removed) continue;
      const { id, name, quantity, unit, at } = change;
      const target = mergeTargets(rows).get(itemKey(name, unit));
      if (target) {
        rows[rows.indexOf(target)] = {
          ...target, quantity: addQuantities(target.quantity, quantity),
          waiting: { ...(target.waiting ?? { saved: target }), added: [...(target.waiting?.added ?? []), { id, quantity, unit }] },
        };
      } else {
        rows.push({ ...newRow({ id, name, quantity, unit, updatedAt: new Date(at).toISOString() }), waiting: { saved: null, added: [{ id, quantity, unit }] } });
      }
      addedTo.set(id, target?.id ?? id);
      continue;
    }
    const index = rows.findIndex(({ id }) => id === (addedTo.get(change.itemId) ?? change.itemId));
    const row = rows[index];
    if (!row || change.checked === row.checked || itemNameKey(change.seen.name) !== itemNameKey(row.name)) continue;
    rows[index] = change.checked ? { ...row, checked: true, checkedAt: new Date(change.at).toISOString() } : { ...row, ...toBuyAgain };
  }
  return rows;
}

/** What the person sees of the server's row when choosing (without their own waiting changes). */
export const seenItem = ({ name, checked, updatedAt, expenseId, transferred }: ShoppingRowData): SeenItem =>
  ({ name, checked, updatedAt, expenseId, transferred });
