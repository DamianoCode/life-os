/**
 * The "Z paragonu" sheet's groups: what a read's lines mean for the list as it is now. Pure and safe for the browser;
 * the lines live only in the sheet's memory.
 */
import { itemNameKey } from "../merge";
import type { PriceLine } from "../prices/input";
import type { ShoppingReceiptLine } from "./request";

/** A list item as the sheet has it now (`ShoppingRowData`). */
type Item = { id: string; name: string; checked: boolean; checkedAt: string | null; updatedAt: string };

/**
 * A list item a line stands for. `version` goes into the form: the one read with the receipt, so a save after a change
 * is refused (`items_changed`). `changed`: the item is no longer what the receipt was matched to (other name, bought
 * again, edited or un-ticked since the read): shown with a note and left unticked. `index`: the line's place in the read.
 */
export type MatchedEntry<T> = { index: number; item: T; line: ShoppingReceiptLine; version: string; changed: boolean };

export type ReceiptGroups<T extends Item> = {
  /** Items to buy that the receipt shows: ticked off with the expense unless the person unticks them. */
  toTick: MatchedEntry<T>[];
  /** Bought items without an expense that the receipt shows: settled with it unless unticked. */
  onReceipt: MatchedEntry<T>[];
  /** Bought items without an expense that the receipt does not show, probably from another shop: left out unless ticked. */
  notOnReceipt: T[];
  /** Receipt lines that match nothing on the list: added as bought only when ticked. `index` is the line's place in the read. */
  offList: { index: number; line: ShoppingReceiptLine }[];
  /** Items to buy the receipt did not match: offered for a manual match, left out unless ticked. */
  otherToBuy: T[];
};

/** The version the save checks: tick time of a bought item, last change of one to buy. */
export const currentVersion = (item: Item) => (item.checked && item.checkedAt ? item.checkedAt : item.updatedAt);

function entry<T extends Item>(index: number, item: T, line: ShoppingReceiptLine): MatchedEntry<T> {
  const now = currentVersion(item);
  const read = line.readAs;
  // Matched by name on this side (no read version): the item as it is now.
  if (!read) return { index, item, line, version: now, changed: false };
  if (read.name !== item.name) return { index, item, line, version: read.version, changed: true };
  if (read.checked === item.checked && read.version === now) return { index, item, line, version: now, changed: false };
  // To buy at the read and ticked off since (someone in the shop, or the person's own refused save): the receipt is
  // exactly what proves that purchase, so it stays matched with its tick time.
  if (!read.checked && item.checked) return { index, item, line, version: now, changed: false };
  return { index, item, line, version: read.version, changed: true };
}

/**
 * Groups the lines by the list as it is now, not as it was at the read: an item ticked, deleted or settled since then
 * moves to its new group by itself, without another paid read, and an item changed since then loses its tick
 * (`MatchedEntry.changed`). A line whose item is gone becomes a line off the list; a line whose item was settled
 * meanwhile (`known` but neither bought without an expense nor to buy) is left out. A line the model left unmatched
 * whose name is an item still to buy ("Chleb" and "chleb", `itemNameKey`) is matched to it, so ticking it never adds
 * the same thing twice.
 */
export function receiptGroups<T extends Item>(
  lines: readonly ShoppingReceiptLine[], unsettled: readonly T[], toBuy: readonly T[], known: ReadonlySet<string>,
): ReceiptGroups<T> {
  const toBuyById = new Map(toBuy.map((item) => [item.id, item]));
  const boughtById = new Map(unsettled.map((item) => [item.id, item]));
  const groups: ReceiptGroups<T> = { toTick: [], onReceipt: [], notOnReceipt: [], offList: [], otherToBuy: [] };
  const matched = new Set<string>();
  const unmatched: { index: number; line: ShoppingReceiptLine }[] = [];
  lines.forEach((line, index) => {
    const id = line.itemId;
    const item = id === null ? undefined : toBuyById.get(id) ?? boughtById.get(id);
    if (id !== null && item && !matched.has(id)) {
      matched.add(id);
      (toBuyById.has(id) ? groups.toTick : groups.onReceipt).push(entry(index, item, line));
    } else if (id === null || !known.has(id)) {
      unmatched.push({ index, line });
    }
  });
  for (const off of unmatched) {
    const keys = new Set([itemNameKey(off.line.name), itemNameKey(off.line.receiptName)]);
    const same = toBuy.find((item) => !matched.has(item.id) && keys.has(itemNameKey(item.name)));
    if (same) {
      matched.add(same.id);
      groups.toTick.push(entry(off.index, same, { ...off.line, itemId: same.id, readAs: null }));
    } else {
      groups.offList.push(off);
    }
  }
  groups.notOnReceipt = unsettled.filter(({ id }) => !matched.has(id));
  groups.otherToBuy = toBuy.filter(({ id }) => !matched.has(id));
  return groups;
}

/**
 * Keys of the person's choices: by the item's id, whichever group it is in now (a refresh that moves it from "to buy"
 * to "bought" keeps the choice), and by the line's place for lines off the list. The form field (`buy` or `item`)
 * follows from the group when rendered.
 */
export const receiptKey = {
  item: (id: string) => `item:${id}`,
  line: (index: number) => `line:${index}`,
};

/** Keys ticked when the sheet shows the read: what the receipt matched and is unchanged. The rest starts unticked. */
export function receiptDefaults<T extends Item>(groups: ReceiptGroups<T>): Set<string> {
  return new Set([...groups.toTick, ...groups.onReceipt].filter(({ changed }) => !changed).map(({ item }) => receiptKey.item(item.id)));
}

/** Every key the sheet offers now, to count what is ticked. */
export function receiptKeys<T extends Item>(groups: ReceiptGroups<T>): string[] {
  return [
    ...[...groups.toTick, ...groups.onReceipt].map(({ item }) => receiptKey.item(item.id)),
    ...[...groups.notOnReceipt, ...groups.otherToBuy].map(({ id }) => receiptKey.item(id)),
    ...groups.offList.map(({ index }) => receiptKey.line(index)),
  ];
}

/**
 * Every line whose price can be kept, for the save's price history. A ticked line has the name of its list item or the
 * one the person typed; an unticked one, perhaps matched wrong, keeps the name read from the receipt.
 */
export function receiptPriceLines<T extends Item>(
  lines: readonly ShoppingReceiptLine[], groups: ReceiptGroups<T>, isChecked: (key: string) => boolean, names: ReadonlyMap<number, string>,
): PriceLine[] {
  const chosen = new Map<number, string>();
  for (const { index, item } of [...groups.toTick, ...groups.onReceipt]) if (isChecked(receiptKey.item(item.id))) chosen.set(index, item.name);
  for (const { index, line } of groups.offList) if (isChecked(receiptKey.line(index))) chosen.set(index, (names.get(index) ?? line.name).trim() || line.name);
  return lines.flatMap(({ receiptName, name, quantity, unit, priceMinor }, position) => priceMinor === null ? [] : [{
    position, receiptName, name: chosen.get(position) ?? name, quantity, unit, amount: priceMinor, chosen: chosen.has(position),
  }]);
}
