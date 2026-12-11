/**
 * The "Z paragonu" sheet's groups: what a read's lines mean for the list as it is now. Pure and safe for the browser;
 * the lines live only in the sheet's memory.
 */
import type { ShoppingReceiptLine } from "./request";

type Item = { id: string };

export type ReceiptGroups<T extends Item> = {
  /** Items to buy that the receipt shows: ticked off with the expense unless the person unticks them. */
  toTick: { item: T; line: ShoppingReceiptLine }[];
  /** Bought items without an expense that the receipt shows: settled with it unless unticked. */
  onReceipt: { item: T; line: ShoppingReceiptLine }[];
  /** Bought items without an expense that the receipt does not show, probably from another shop: left out unless ticked. */
  notOnReceipt: T[];
  /** Receipt lines that match nothing on the list: added as bought only when ticked. `index` is the line's place in the read. */
  offList: { index: number; line: ShoppingReceiptLine }[];
  /** Items to buy the receipt did not match: offered for a manual match, left out unless ticked. */
  otherToBuy: T[];
};

/**
 * Groups the lines by the list as it is now, not as it was at the read: an item ticked, deleted or settled since then
 * moves to its new group by itself, without another paid read. A line whose item is gone becomes a line off the list;
 * a line whose item was settled meanwhile (`known` but neither bought without an expense nor to buy) is left out.
 */
export function receiptGroups<T extends Item>(
  lines: readonly ShoppingReceiptLine[], unsettled: readonly T[], toBuy: readonly T[], known: ReadonlySet<string>,
): ReceiptGroups<T> {
  const toBuyById = new Map(toBuy.map((item) => [item.id, item]));
  const boughtById = new Map(unsettled.map((item) => [item.id, item]));
  const groups: ReceiptGroups<T> = { toTick: [], onReceipt: [], notOnReceipt: [], offList: [], otherToBuy: [] };
  const matched = new Set<string>();
  lines.forEach((line, index) => {
    const id = line.itemId;
    const item = id === null ? undefined : toBuyById.get(id) ?? boughtById.get(id);
    if (id !== null && item && !matched.has(id)) {
      matched.add(id);
      (toBuyById.has(id) ? groups.toTick : groups.onReceipt).push({ item, line });
    } else if (id === null || !known.has(id)) {
      groups.offList.push({ index, line });
    }
  });
  groups.notOnReceipt = unsettled.filter(({ id }) => !matched.has(id));
  groups.otherToBuy = toBuy.filter(({ id }) => !matched.has(id));
  return groups;
}

/** Checkbox keys of the sheet: which field a tick sends and for what. */
export const receiptKey = {
  toBuy: (id: string) => `buy:${id}`,
  bought: (id: string) => `item:${id}`,
  added: (index: number) => `add:${index}`,
};

/** Keys ticked when the sheet shows the read: what the receipt matched. The rest starts unticked. */
export function receiptDefaults<T extends Item>(groups: ReceiptGroups<T>): Set<string> {
  return new Set([
    ...groups.toTick.map(({ item }) => receiptKey.toBuy(item.id)),
    ...groups.onReceipt.map(({ item }) => receiptKey.bought(item.id)),
  ]);
}
