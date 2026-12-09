import { parseIsoDay } from "../../lib/iso-day";
import { receiptFormFields, type ReceiptFormField, type ReceiptFormValues } from "../../modules/budget/receipt/form-fields";

/**
 * Receipt state rides in the expense form draft (`form-draft.ts`), next to the field values, so it
 * survives closing the sheet and reloading the page. Both keys stay out of the form submission.
 * `receiptFields` lists the fields the last read filled and the person has not changed since
 * (comma-separated); its presence means the draft came from a receipt.
 */
const fieldsKey = "receiptFields";
const warningsKey = "receiptWarnings";
/** Warsaw day on the server when the receipt was read; may be newer than the page's `today` after midnight. */
const todayKey = "receiptToday";
type Draft = Record<string, string>;

export function fromReceipt(draft: Draft) {
  return draft[fieldsKey] !== undefined;
}

export function receiptFilledFields(draft: Draft): ReceiptFormField[] {
  const listed = (draft[fieldsKey] ?? "").split(",");
  return receiptFormFields.filter((field) => listed.includes(field));
}

export function receiptWarnings(draft: Draft): string[] {
  try {
    const parsed: unknown = JSON.parse(draft[warningsKey] ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

/**
 * Puts what the receipt shows into the draft. Values a previous read filled and the person left
 * untouched are removed first, so nothing of an earlier receipt survives (an amount, date or
 * month that the new receipt does not show). Fields typed by hand and the payment source stay.
 */
export function applyReceipt(draft: Draft, values: ReceiptFormValues, warnings: string[], requestKey: string, today: string): Draft {
  const filled = receiptFormFields.filter((field) => values[field] !== undefined);
  const next: Draft = { ...draft, requestKey };
  for (const field of receiptFilledFields(draft)) delete next[field];
  for (const field of filled) next[field] = values[field] as string;
  next[fieldsKey] = filled.join(",");
  next[warningsKey] = JSON.stringify(warnings);
  next[todayKey] = today;
  return next;
}

/** After the person edits a field, it is no longer marked "z paragonu". */
export function unmarkReceiptField(draft: Draft, field: string): Draft {
  if (!fromReceipt(draft)) return draft;
  return { ...draft, [fieldsKey]: receiptFilledFields(draft).filter((name) => name !== field).join(",") };
}

function validDay(value: string) {
  try {
    parseIsoDay(value);
    return true;
  } catch {
    return false;
  }
}

/**
 * The later of the page's day and the day of the last read. A form left open over midnight
 * would otherwise refuse a receipt from the new day (date input `max`, target month).
 */
export function latestToday(today: string, draft: Draft) {
  const read = draft[todayKey];
  return read && validDay(read) && read > today ? read : today;
}

/**
 * Month the expense is saved to. A manual entry stays in the month the form was opened for.
 * With a receipt, the month follows the purchase date (up to today), so a receipt from last
 * month is saved there without switching screens; `addExpenseAction` still checks that the date
 * belongs to the submitted month.
 */
export function expenseTargetMonth({ openedMonth, expenseDate, receipt, today }: {
  openedMonth: string; expenseDate: string; receipt: boolean; today: string;
}) {
  if (!receipt || !validDay(expenseDate) || expenseDate > today) return openedMonth;
  return expenseDate.slice(0, 7);
}
