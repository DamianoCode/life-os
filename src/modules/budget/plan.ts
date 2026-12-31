import { z } from "zod";
import { currentMonthInWarsaw, todayInWarsaw } from "../../lib/warsaw-date";

export const categoryCodes = ["housing", "bills", "food", "transport", "other"] as const;
export type CategoryCode = (typeof categoryCodes)[number];
/** Longest expense title the form accepts, in UTF-16 units (zod `.max()`). */
export const expenseTitleMaxLength = 160;
export const categoryLabels: Record<CategoryCode, string> = {
  housing: "Mieszkanie",
  bills: "Rachunki",
  food: "Żywność",
  transport: "Transport",
  other: "Pozostałe",
};

export const monthSchema = z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/);
const monthFormat = new Intl.DateTimeFormat("pl-PL", { month: "long", year: "numeric", timeZone: "UTC" });
const monthNameFormat = new Intl.DateTimeFormat("pl-PL", { month: "long", timeZone: "UTC" });
const currency = new Intl.NumberFormat("pl-PL", { style: "currency", currency: "PLN" });

export function currentMonth(date = new Date()) {
  return currentMonthInWarsaw(date);
}

export function householdDay(date = new Date()) {
  return todayInWarsaw(date);
}

export function formatMonth(month: string) {
  return monthFormat.format(new Date(`${month}-01T00:00:00Z`));
}

/** The month without its year, e.g. "grudzień", for a list of one year's months. */
export function formatMonthName(month: string) {
  return monthNameFormat.format(new Date(`${month}-01T00:00:00Z`));
}

export function lastDayOfMonth(month: string) {
  const [year, monthNumber] = month.split("-").map(Number);
  return `${month}-${new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()}`;
}

export function parseAmount(value: FormDataEntryValue | null): bigint | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{1,12})(?:[,.](\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  return BigInt(match[1]) * 100n + BigInt((match[2] ?? "").padEnd(2, "0"));
}

export function inputAmount(amount: bigint) {
  return `${amount / 100n},${(amount % 100n).toString().padStart(2, "0")}`;
}

export function formatAmount(amount: bigint) {
  const negative = amount < 0n;
  const absolute = negative ? -amount : amount;
  const fraction = (absolute % 100n).toString().padStart(2, "0");
  const formatted = currency.formatToParts(absolute / 100n)
    .map((part) => part.type === "fraction" ? fraction : part.value).join("");
  return negative ? `−${formatted}` : formatted;
}
