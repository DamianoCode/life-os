/**
 * Settling bought shopping items with an expense ("Zapisz wydatek"). Pure: which items a save may settle,
 * what to say when the list changed underneath, and the counts the list shows.
 */
import { z } from "zod";
import { itemNameKey } from "./merge";
import { receiptLinesMax, receiptLineUnits } from "./receipt/lines";
import { normalizeQuantityInput, shoppingItemInputSchema } from "./validation";
import type { IngredientUnit } from "./vocabulary";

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

/**
 * An item still to buy that the "Z paragonu" sheet ticks off with the expense (`buy` field, `id@updatedAt`). The time
 * of its last change tells the item the sheet showed from one someone edited, ticked or re-added since.
 */
export type ToBuyChoice = { id: string; updatedAt: string };

/** The `buy` checkbox value of an item to buy in the "Z paragonu" sheet. */
export const toBuyChoiceValue = ({ id, updatedAt }: ToBuyChoice) => `${id}@${updatedAt}`;

/** A receipt line not on the list that the "Z paragonu" sheet adds as bought with the expense (`add` fields). */
export type AddedItem = { name: string; quantity: number | null; unit: IngredientUnit | null };

/** Form field names of the added line with index `index` in the "Z paragonu" sheet. */
export const addedFieldNames = (index: number) => ({ name: `addName.${index}`, quantity: `addQuantity.${index}`, unit: `addUnit.${index}` });

const addedSchema = shoppingItemInputSchema.omit({ aisle: true });

/**
 * The receipt part of the "Z paragonu" form: items to buy to tick off (`buy`, without repeats) and lines to add as
 * bought (`add` checkboxes with the line's index, its name, quantity and unit in `addName.N`, `addQuantity.N`,
 * `addUnit.N`). Names come from the browser, so they are checked again here as any list name. `emptyName` when a
 * ticked line has no name left; any other malformed input fails as a whole.
 */
export function parseReceiptSelection(form: FormData) {
  const buyValues = form.getAll("buy");
  const addValues = form.getAll("add");
  if (buyValues.length > settlementMaxItems || addValues.length > receiptLinesMax) return { success: false as const, tooMany: true, emptyName: false };
  const buy = choicesSchema.safeParse(buyValues);
  const indexes = z.array(z.string().regex(/^\d{1,3}$/).transform(Number)).safeParse(addValues);
  if (!buy.success || !indexes.success) return { success: false as const, tooMany: false, emptyName: false };
  const added: AddedItem[] = [];
  for (const index of new Set(indexes.data)) {
    const fields = addedFieldNames(index);
    const name = form.get(fields.name);
    if (typeof name === "string" && name.trim() === "") return { success: false as const, tooMany: false, emptyName: true };
    const unit = form.get(fields.unit);
    const parsed = addedSchema.safeParse({
      name,
      quantity: normalizeQuantityInput(form.get(fields.quantity) ?? ""),
      unit: typeof unit === "string" && unit !== "" ? unit : null,
    });
    if (!parsed.success) return { success: false as const, tooMany: false, emptyName: false };
    added.push(parsed.data);
  }
  return {
    success: true as const,
    toBuy: buy.data.map(({ id, checkedAt }): ToBuyChoice => ({ id, updatedAt: checkedAt })),
    added,
  };
}

/**
 * What a receipt line says was bought for a matched list item ("Z paragonu": 2 szt of "mleko"), kept next to the list's
 * own quantity for "Przenieś do zapasów". The model read it, so it is only trusted to be within the list's limits.
 * `name` is the item's name as the sheet showed it: the amount belongs to that product, not to whatever the row is
 * called by the time it is saved (`settlementConflict`).
 */
export type ReceiptBought = { id: string; name: string; quantity: number; unit: IngredientUnit | null };

/** Form field names of the receipt's quantity for the matched item `id` in the "Z paragonu" sheet. */
export const boughtFieldNames = (id: string) => ({ name: `boughtName.${id}`, quantity: `boughtQuantity.${id}`, unit: `boughtUnit.${id}` });

/**
 * The amount and unit of one matched line: the list's quantity limits (positive, at most 9 999 999,999, three decimals
 * as in `numeric(10,3)`) and a unit a receipt may give (`receiptLineUnits`), never a unit without an amount.
 */
export const receiptBoughtSchema = z.strictObject({
  id: z.uuid(),
  name: shoppingItemInputSchema.shape.name,
  quantity: shoppingItemInputSchema.shape.quantity.unwrap(),
  unit: z.enum(receiptLineUnits).nullable(),
});

/**
 * The receipt's quantities of the chosen items (`ids`: the `item` and `buy` ids of the same form), read only for those
 * ids, never by walking the form. An item without a quantity field has none. A unit without an amount, an amount the
 * list would refuse or a unit no receipt gives fails the whole form, as any other malformed field.
 */
export function parseReceiptQuantities(form: FormData, ids: readonly string[]) {
  const bought: ReceiptBought[] = [];
  for (const id of new Set(ids)) {
    const fields = boughtFieldNames(id);
    const quantity = form.get(fields.quantity);
    const unit = form.get(fields.unit);
    const blankQuantity = quantity === null || quantity === "";
    const blankUnit = unit === null || unit === "";
    if (blankQuantity && blankUnit) continue;
    const parsed = receiptBoughtSchema.safeParse({
      id,
      name: form.get(fields.name),
      quantity: blankQuantity ? null : normalizeQuantityInput(quantity),
      unit: blankUnit ? null : unit,
    });
    if (!parsed.success) return { success: false as const };
    bought.push(parsed.data);
  }
  return { success: true as const, bought };
}

/** A chosen item as it is now, read under the list lock; `settled` counts only an expense that was not cancelled. */
export type SettlementCandidate = { id: string; name: string; checked: boolean; checkedAt: Date | null; settled: boolean };

/** An item to buy chosen in the "Z paragonu" sheet as it is now, read under the list lock. */
export type ToBuyCandidate = { id: string; name: string; checked: boolean; updatedAt: Date };

/**
 * What changed since the person opened the sheet; every part must be empty for the save to go on. `ticked` and
 * `changed` are items to buy of the "Z paragonu" sheet that someone ticked off or edited in the meantime.
 */
export type SettlementConflict = {
  removed: number; unchecked: string[]; rebought: string[]; settled: string[]; ticked: string[]; changed: string[];
};

/**
 * The chosen items as they are now (`rows`, read under the list lock): all must still be on the list, bought in the
 * same purchase as the sheet showed (same tick time) and without an expense. An item that gets the receipt's amount
 * (`bought`) must also still be the product the sheet showed: a bought item renamed since ("mleko" → "jogurt") keeps its
 * tick time, so its name is compared (`itemNameKey`: "Mleko" and "mleko" are the same). `null` when the save may go on.
 */
export function settlementConflict(
  chosen: readonly SettlementChoice[],
  rows: readonly SettlementCandidate[],
  toBuy: readonly ToBuyChoice[] = [],
  toBuyRows: readonly ToBuyCandidate[] = [],
  bought: readonly Pick<ReceiptBought, "id" | "name">[] = [],
): SettlementConflict | null {
  const found = new Map(rows.map((row) => [row.id, row]));
  const conflict: SettlementConflict = { removed: 0, unchecked: [], rebought: [], settled: [], ticked: [], changed: [] };
  // Items already counted above, so a renamed one is not named twice.
  const counted = new Set<string>();
  for (const { id, checkedAt } of chosen) {
    const row = found.get(id);
    if (!row) conflict.removed += 1;
    else if (!row.checked) conflict.unchecked.push(row.name);
    else if (row.checkedAt?.toISOString() !== checkedAt) conflict.rebought.push(row.name);
    else if (row.settled) conflict.settled.push(row.name);
    else continue;
    counted.add(id);
  }
  // Compared in JavaScript, as the tick time above: the database keeps microseconds, the sheet's value milliseconds.
  const toBuyFound = new Map(toBuyRows.map((row) => [row.id, row]));
  for (const { id, updatedAt } of toBuy) {
    const row = toBuyFound.get(id);
    if (!row) conflict.removed += 1;
    else if (row.checked) conflict.ticked.push(row.name);
    else if (row.updatedAt.toISOString() !== updatedAt) conflict.changed.push(row.name);
    else continue;
    counted.add(id);
  }
  for (const { id, name } of bought) {
    const row = found.get(id) ?? toBuyFound.get(id);
    if (row && !counted.has(id) && itemNameKey(row.name) !== itemNameKey(name)) conflict.changed.push(row.name);
  }
  const changed = conflict.removed + conflict.unchecked.length + conflict.rebought.length + conflict.settled.length
    + conflict.ticked.length + conflict.changed.length;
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

export function settlementConflictMessage({ removed, unchecked, rebought, settled, ticked, changed }: SettlementConflict): string {
  const parts = [
    removed > 0 && `z listy ${form(removed, "zniknęła", "zniknęły", "zniknęło")} ${removed} ${form(removed, "pozycja", "pozycje", "pozycji")}`,
    unchecked.length > 0 && `znów do kupienia: ${names(unchecked)}`,
    rebought.length > 0 && `kupione ponownie: ${names(rebought)}`,
    settled.length > 0 && `już z wydatkiem: ${names(settled)}`,
    ticked.length > 0 && `już odhaczone przez kogoś: ${names(ticked)}`,
    changed.length > 0 && `zmienione na liście: ${names(changed)}`,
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
