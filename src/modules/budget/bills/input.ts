/** The bill forms: what they send, checked, and what they say when it cannot be saved. Pure, so tests and forms share it. */
import { z } from "zod";
import { categoryCodes, householdDay, lastDayOfMonth, monthSchema, parseAmount } from "../plan";
import type { BillChange, BillDetails, BillSchedule, PaymentSource } from "./service";

/** How often a bill may come back, in months. */
export const billIntervals = [1, 2, 3, 6, 12] as const;
export const billNoteMaxLength = 500;
/** `dueDay` of a bill due on the last day of every month. */
export const monthEndDay = 31;

export type BillField = "name" | "amount" | "category" | "payer" | "first" | "interval" | "fromMonth" | "lastDay" | "note" | "expenseDate" | "expenseId";
export type BillFieldErrors = Partial<Record<BillField, string>>;

const text = (form: FormData, name: string, max = 2000) => {
  const value = form.get(name);
  return typeof value === "string" ? value.slice(0, max) : "";
};

const valueFields = ["name", "amount", "variable", "category", "payer", "first", "monthEnd", "interval", "fromMonth", "lastDay", "note", "expenseDate", "expenseId"] as const;
/** The form as typed, so a refused one is shown again, also without JavaScript. */
export type BillFormValues = Partial<Record<(typeof valueFields)[number], string>>;
export const submittedBill = (form: FormData): BillFormValues => Object.fromEntries(valueFields.map((name) => [name, text(form, name)]));

const day = z.iso.date().refine((value) => value >= "2000-01-01" && value <= "2100-12-31");
const amountError = "Podaj kwotę większą od zera, np. 12,50.";

const positiveAmount = (form: FormData) => {
  const amount = parseAmount(form.get("amount"));
  return amount !== null && amount > 0n ? amount : null;
};

/** "pool", "member:<user id>" or "goal:<goal id>": one list, so choosing works without JavaScript. */
export function parsePaymentSource(value: FormDataEntryValue | null): PaymentSource | null {
  if (value === "pool") return { source: "pool" };
  if (typeof value !== "string") return null;
  const [kind, id] = [value.slice(0, value.indexOf(":")), value.slice(value.indexOf(":") + 1)];
  if (kind === "member" && id.length >= 1 && id.length <= 128) return { source: "private", payerId: id };
  if (kind === "goal" && z.uuid().safeParse(id).success) return { source: "goal", goalId: id };
  return null;
}

export const sourceValue = (payerId: string | null) => payerId === null ? "pool" : `member:${payerId}`;

type ParsedBill<T> = { ok: true; details: BillDetails } & T | { ok: false; fieldErrors: BillFieldErrors };

function readDetails(form: FormData, errors: BillFieldErrors): BillDetails | null {
  const name = z.string().trim().min(1).max(160).safeParse(form.get("name"));
  if (!name.success) errors.name = "Wpisz nazwę opłaty, maksymalnie 160 znaków.";
  const category = z.enum(categoryCodes).safeParse(form.get("category"));
  if (!category.success) errors.category = "Wybierz kategorię budżetu.";
  const payer = parsePaymentSource(form.get("payer"));
  if (!payer || payer.source === "goal") errors.payer = "Wybierz, kto zwykle płaci.";
  const rawLastDay = text(form, "lastDay");
  const lastDay = rawLastDay === "" ? null : day.safeParse(rawLastDay);
  if (lastDay && !lastDay.success) errors.lastDay = "Wpisz prawidłowy dzień albo zostaw puste.";
  const note = text(form, "note", 10_000).replace(/\r\n?/g, "\n").trim();
  if (note.length > billNoteMaxLength) errors.note = `Notatka może mieć najwyżej ${billNoteMaxLength} znaków.`;
  if (!name.success || !category.success || !payer || payer.source === "goal") return null;
  return {
    name: name.data, category: category.data, payerId: payer.source === "pool" ? null : payer.payerId,
    note: note || null, lastDay: lastDay?.success ? lastDay.data : null,
  };
}

/** A term day as the forms give it: a date, and for the last day of a shorter month whether it means "always the last day". */
function readFirst(form: FormData, errors: BillFieldErrors): { month: string; dueDay: number } | null {
  const first = day.safeParse(form.get("first"));
  if (!first.success) {
    errors.first = "Wpisz prawidłowy dzień.";
    return null;
  }
  const month = first.data.slice(0, 7);
  if (form.get("monthEnd") !== "on") return { month, dueDay: Number(first.data.slice(8)) };
  if (first.data !== lastDayOfMonth(month)) {
    errors.first = "To nie jest ostatni dzień miesiąca. Popraw datę albo odznacz „Zawsze ostatniego dnia miesiąca”.";
    return null;
  }
  return { month, dueDay: monthEndDay };
}

function readAmountAndInterval(form: FormData, errors: BillFieldErrors) {
  const amountMinor = positiveAmount(form);
  if (amountMinor === null) errors.amount = amountError;
  const intervalMonths = billIntervals.find((value) => String(value) === form.get("interval"));
  if (!intervalMonths) errors.interval = "Wybierz, jak często wraca opłata.";
  return amountMinor === null || !intervalMonths ? null : { amountMinor, intervalMonths, variable: form.get("variable") === "yes" };
}

export function parseNewBill(form: FormData): ParsedBill<{ schedule: BillSchedule }> {
  const fieldErrors: BillFieldErrors = {};
  const details = readDetails(form, fieldErrors);
  const terms = readAmountAndInterval(form, fieldErrors);
  const first = readFirst(form, fieldErrors);
  if (!details || !terms || !first || Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors };
  return { ok: true, details, schedule: { ...terms, firstMonth: first.month, dueDay: first.dueDay } };
}

/** A bill with no open term left sends no `fromMonth`: only its own fields can change. */
export function parseBillChange(form: FormData): ParsedBill<{ change: BillChange | null }> {
  const fieldErrors: BillFieldErrors = {};
  const details = readDetails(form, fieldErrors);
  let change: BillChange | null = null;
  if (form.has("fromMonth")) {
    const fromMonth = monthSchema.safeParse(form.get("fromMonth"));
    if (!fromMonth.success) fieldErrors.fromMonth = "Wybierz termin, od którego działa zmiana.";
    const terms = readAmountAndInterval(form, fieldErrors);
    const first = text(form, "first") === "" ? null : readFirst(form, fieldErrors);
    if (fromMonth.success && terms) change = { ...terms, fromMonth: fromMonth.data, first };
  }
  if (!details || Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors };
  return { ok: true, details, change };
}

export type ParsedPayment =
  | { ok: true; payment: { amountMinor: bigint; expenseDate: string } & PaymentSource }
  | { ok: false; fieldErrors: BillFieldErrors };

/** The payment sheet: any amount, day and source, as in "Dodaj wydatek". */
export function parsePayment(form: FormData, today = householdDay()): ParsedPayment {
  const fieldErrors: BillFieldErrors = {};
  const amountMinor = positiveAmount(form);
  if (amountMinor === null) fieldErrors.amount = amountError;
  const date = z.iso.date().safeParse(form.get("expenseDate"));
  if (!date.success || date.data > today || date.data < "2000-01-01") fieldErrors.expenseDate = "Wybierz dzień zapłaty, najpóźniej dzisiaj.";
  const source = parsePaymentSource(form.get("payer"));
  if (!source) fieldErrors.payer = "Wybierz źródło płatności.";
  if (amountMinor === null || !date.success || !source || fieldErrors.expenseDate) return { ok: false, fieldErrors };
  return { ok: true, payment: { amountMinor, expenseDate: date.data, ...source } };
}
