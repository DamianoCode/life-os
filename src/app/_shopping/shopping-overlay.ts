import { itemNameKey } from "../../modules/kitchen/merge";
import type { SeenItem } from "@/modules/kitchen/changes/protocol";
import type { SyncState } from "@/modules/kitchen/changes/sender";
import type { ShoppingRowData } from "./shopping-row";

/** To buy again: neither bought nor in the pantry nor settled, as the server does it. */
const toBuyAgain = {
  checked: false, checkedAt: null, transferred: false, settled: false, expense: null, expenseId: null, bought: null,
} as const;

function confirmedRow(item: ShoppingRowData, confirmed: SyncState["confirmed"]): ShoppingRowData {
  const entry = confirmed.get(item.id)?.item;
  if (!entry || entry.updatedAt <= item.updatedAt) return item;
  if (!entry.checked) return { ...item, ...toBuyAgain, updatedAt: entry.updatedAt };
  const sameExpense = entry.expenseId === item.expenseId;
  return {
    ...item, ...entry,
    // The label of a new expense comes with the page's next data.
    settled: sameExpense ? item.settled : entry.expenseId !== null,
    expense: sameExpense ? item.expense : null,
  };
}

/** The page's data as the server is known to have it: rows it confirmed after this data was read. */
export const knownItems = (items: readonly ShoppingRowData[], { confirmed }: Pick<SyncState, "confirmed">) =>
  items.map((item) => confirmedRow(item, confirmed));

/**
 * What the list shows: the server's rows with the waiting changes on top, so a refresh never takes a tick back. A row
 * that became another product meanwhile shows as it is; the server will refuse that change.
 */
export function overlayChanges(items: readonly ShoppingRowData[], { changes }: Pick<SyncState, "changes">): ShoppingRowData[] {
  const byItem = new Map(changes.map((change) => [change.itemId, change]));
  return items.map((item) => {
    const change = byItem.get(item.id);
    if (!change || change.checked === item.checked || itemNameKey(change.seen.name) !== itemNameKey(item.name)) return item;
    return change.checked ? { ...item, checked: true, checkedAt: new Date(change.at).toISOString() } : { ...item, ...toBuyAgain };
  });
}

/** What the person sees of the server's row when choosing (without their own waiting changes). */
export const seenItem = ({ name, checked, updatedAt, expenseId, transferred }: ShoppingRowData): SeenItem =>
  ({ name, checked, updatedAt, expenseId, transferred });
