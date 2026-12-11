/**
 * Settling bought shopping items with an expense ("Zapisz wydatek"). Pure: which items a save may settle,
 * what to say when the list changed underneath, and the counts the list shows.
 */
import { z } from "zod";

/** More than any list holds; keeps a forged request from sending an unbounded selection. */
export const settlementMaxItems = 500;

const itemIdsSchema = z.array(z.uuid()).max(settlementMaxItems).transform((ids) => [...new Set(ids)]);

/** The ticked items of the "Zapisz wydatek" form (`item` checkboxes); an empty selection is valid input here. */
export function parseSettlementItems(form: FormData) {
  return itemIdsSchema.safeParse(form.getAll("item"));
}

export type SettlementCandidate = { id: string; name: string; checked: boolean; expenseId: string | null };

/** What changed since the person opened the sheet; every part must be empty for the save to go on. */
export type SettlementConflict = { removed: number; unchecked: string[]; settled: string[] };

/**
 * The chosen items as they are now (`rows`, read under the list lock): all must still be on the list, bought
 * and without an expense. `null` when the save may go on, otherwise what changed.
 */
export function settlementConflict(chosen: readonly string[], rows: readonly SettlementCandidate[]): SettlementConflict | null {
  const found = new Map(rows.map((row) => [row.id, row]));
  const conflict: SettlementConflict = { removed: 0, unchecked: [], settled: [] };
  for (const id of chosen) {
    const row = found.get(id);
    if (!row) conflict.removed += 1;
    else if (!row.checked) conflict.unchecked.push(row.name);
    else if (row.expenseId !== null) conflict.settled.push(row.name);
  }
  return conflict.removed + conflict.unchecked.length + conflict.settled.length > 0 ? conflict : null;
}

const plurals = new Intl.PluralRules("pl");
const form = (count: number, one: string, few: string, many: string) => {
  const rule = plurals.select(count);
  return rule === "one" ? one : rule === "few" ? few : many;
};
const names = (list: readonly string[]) => list.map((name) => `„${name}”`).join(", ");

/** "2 pozycje", in the accusative the messages need ("rozliczono 1 pozycję"). */
export const itemsAccusative = (count: number) => `${count} ${form(count, "pozycję", "pozycje", "pozycji")}`;

export function settlementConflictMessage({ removed, unchecked, settled }: SettlementConflict): string {
  const parts = [
    removed > 0 && `z listy ${form(removed, "zniknęła", "zniknęły", "zniknęło")} ${removed} ${form(removed, "pozycja", "pozycje", "pozycji")}`,
    unchecked.length > 0 && `znów do kupienia: ${names(unchecked)}`,
    settled.length > 0 && `już z wydatkiem: ${names(settled)}`,
  ].filter(Boolean);
  return `Lista zmieniła się w międzyczasie: ${parts.join("; ")}. Nic nie zapisano. Sprawdź zaznaczone pozycje i zapisz jeszcze raz.`;
}

export type SettlementItem = { checked: boolean; settled: boolean };

/** Bought items without an expense: what the bar above the list counts and the sheet offers. */
export function unsettledItems<T extends SettlementItem>(items: readonly T[]): T[] {
  return items.filter(({ checked, settled }) => checked && !settled);
}

/**
 * Items the person left out of the expense, among those offered now, once the offer changed under the sheet. A
 * refused save shows the list as it is, and what was left out stays out. When nothing would be left ticked (e.g.
 * after saving the rest, only the left-out items remain), everything on offer is ticked again: the next expense is
 * for them. While the offer stays the same, the person's choice stands as it is, also with nothing ticked.
 */
export function skippedOnOffer(skipped: ReadonlySet<string>, offered: readonly string[]): ReadonlySet<string> {
  const kept = offered.filter((id) => skipped.has(id));
  return kept.length === offered.length ? new Set() : new Set(kept);
}

/** "3 kupione bez wydatku". */
export const unsettledLabel = (count: number) => `${count} ${form(count, "kupiona", "kupione", "kupionych")} bez wydatku`;

/** The note in the "Wyczyść kupione" confirmation when some bought items have no expense yet. */
export function clearUnsettledNote(bought: number, unsettled: number): string | null {
  if (unsettled === 0) return null;
  if (unsettled === bought) return bought === 1 ? "Ta pozycja nie ma wydatku." : "Żadna z nich nie ma wydatku.";
  return `${unsettled} z nich bez wydatku.`;
}
