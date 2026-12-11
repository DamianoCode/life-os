/**
 * Settling bought shopping items with an expense ("Zapisz wydatek"). Pure: which items a save may settle,
 * what to say when the list changed underneath, and the counts the list shows.
 */
import { z } from "zod";

/** The most items one expense settles; the sheet blocks a larger selection and says so, the server refuses it. */
export const settlementMaxItems = 500;

export const settlementTooManyMessage =
  `Można rozliczyć najwyżej ${settlementMaxItems} pozycji naraz. Odznacz część i zapisz resztę osobnym wydatkiem.`;

/**
 * A ticked item of the "Zapisz wydatek" form: its id and when it was ticked off (`id@checkedAt`). The time tells this
 * purchase from a later one of the same row: un-ticked and ticked again, it is a new purchase the receipt does not
 * cover.
 */
export type SettlementChoice = { id: string; checkedAt: string };

/** The checkbox value of an item in the sheet. */
export const settlementChoiceValue = ({ id, checkedAt }: SettlementChoice) => `${id}@${checkedAt}`;

const choiceSchema = z.string().max(80).transform((value, context) => {
  const at = value.indexOf("@");
  const id = z.uuid().safeParse(value.slice(0, at));
  const checkedAt = z.iso.datetime().safeParse(value.slice(at + 1));
  if (at < 0 || !id.success || !checkedAt.success) {
    context.addIssue({ code: "custom", message: "invalid item" });
    return z.NEVER;
  }
  return { id: id.data, checkedAt: checkedAt.data };
});
const choicesSchema = z.array(choiceSchema)
  .transform((choices) => [...new Map(choices.map((choice) => [choice.id, choice])).values()]);

/**
 * The ticked items of the "Zapisz wydatek" form (`item` checkboxes), without repeats; an empty selection is valid
 * input here. `tooMany` when the form sends more than one expense may settle.
 */
export function parseSettlementItems(form: FormData) {
  const values = form.getAll("item");
  if (values.length > settlementMaxItems) return { success: false as const, tooMany: true };
  const parsed = choicesSchema.safeParse(values);
  return parsed.success ? { success: true as const, data: parsed.data } : { success: false as const, tooMany: false };
}

/** A chosen item as it is now, read under the list lock; `settled` counts only an expense that was not cancelled. */
export type SettlementCandidate = { id: string; name: string; checked: boolean; checkedAt: Date | null; settled: boolean };

/** What changed since the person opened the sheet; every part must be empty for the save to go on. */
export type SettlementConflict = { removed: number; unchecked: string[]; rebought: string[]; settled: string[] };

/**
 * The chosen items as they are now (`rows`, read under the list lock): all must still be on the list, bought in the
 * same purchase as the sheet showed (same tick time) and without an expense. `null` when the save may go on.
 */
export function settlementConflict(chosen: readonly SettlementChoice[], rows: readonly SettlementCandidate[]): SettlementConflict | null {
  const found = new Map(rows.map((row) => [row.id, row]));
  const conflict: SettlementConflict = { removed: 0, unchecked: [], rebought: [], settled: [] };
  for (const { id, checkedAt } of chosen) {
    const row = found.get(id);
    if (!row) conflict.removed += 1;
    else if (!row.checked) conflict.unchecked.push(row.name);
    else if (row.checkedAt?.toISOString() !== checkedAt) conflict.rebought.push(row.name);
    else if (row.settled) conflict.settled.push(row.name);
  }
  const changed = conflict.removed + conflict.unchecked.length + conflict.rebought.length + conflict.settled.length;
  return changed > 0 ? conflict : null;
}

/** The bought items a "Wyczyść kupione" confirmation showed (`shown` fields: `id:1` settled, `id:0` not). */
export function parseShownBought(form: FormData) {
  return z.array(z.string().regex(/^[0-9a-f-]{36}:[01]$/i).transform((value) => ({ id: value.slice(0, 36), settled: value.endsWith(":1") })))
    .max(5000).pipe(z.array(z.object({ id: z.uuid(), settled: z.boolean() })))
    .safeParse(form.getAll("shown"));
}

/** The `shown` field value of a bought item in the "Wyczyść kupione" confirmation. */
export const shownBoughtValue = ({ id, settled }: { id: string; settled: boolean }) => `${id}:${settled ? 1 : 0}`;

const plurals = new Intl.PluralRules("pl");
const form = (count: number, one: string, few: string, many: string) => {
  const rule = plurals.select(count);
  return rule === "one" ? one : rule === "few" ? few : many;
};
const names = (list: readonly string[]) => list.map((name) => `„${name}”`).join(", ");

/** "2 pozycje", in the accusative the messages need ("rozliczono 1 pozycję"). */
export const itemsAccusative = (count: number) => `${count} ${form(count, "pozycję", "pozycje", "pozycji")}`;

export function settlementConflictMessage({ removed, unchecked, rebought, settled }: SettlementConflict): string {
  const parts = [
    removed > 0 && `z listy ${form(removed, "zniknęła", "zniknęły", "zniknęło")} ${removed} ${form(removed, "pozycja", "pozycje", "pozycji")}`,
    unchecked.length > 0 && `znów do kupienia: ${names(unchecked)}`,
    rebought.length > 0 && `kupione ponownie: ${names(rebought)}`,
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
 * Items the person left out of the expense, among those offered now. A refused save shows the list as it is and
 * nothing gets ticked on its own, also when nothing is left ticked: the amount typed in belongs to what was chosen.
 * Everything on offer starts ticked only when the sheet opens and after a save.
 */
export function skippedOnOffer(skipped: ReadonlySet<string>, offered: readonly string[]): ReadonlySet<string> {
  return new Set(offered.filter((id) => skipped.has(id)));
}

/** "3 kupione bez wydatku". */
export const unsettledLabel = (count: number) => `${count} ${form(count, "kupiona", "kupione", "kupionych")} bez wydatku`;

/** The note in the "Wyczyść kupione" confirmation when some bought items have no expense yet. */
export function clearUnsettledNote(bought: number, unsettled: number): string | null {
  if (unsettled === 0) return null;
  if (unsettled === bought) return bought === 1 ? "Ta pozycja nie ma wydatku." : "Żadna z nich nie ma wydatku.";
  return `${unsettled} z nich bez wydatku.`;
}
