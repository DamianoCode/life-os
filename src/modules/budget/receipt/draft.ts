import { z } from "zod";
import { parseIsoDay } from "../../../lib/iso-day";
import { todayInWarsaw } from "../../../lib/warsaw-date";
import { categoryCodes, categoryLabels, expenseTitleMaxLength, parseAmount, type CategoryCode } from "../plan";
import { ReceiptError } from "./errors";
import { missingCategoryWarning, missingSellerWarning } from "./warnings";

/**
 * Draft of an expense read from one receipt or invoice. Every field may be `null`:
 * unreadable or rejected values are left for the person to fill in, with a reason in `warnings`.
 */
export type ReceiptDraft = {
  seller: string | null;
  /** ISO `YYYY-MM-DD`, a real calendar day not after today in Europe/Warsaw. */
  purchaseDate: string | null;
  /** Gross total in grosze, only for PLN. */
  amountMinor: bigint | null;
  /** ISO 4217 code, e.g. `PLN`. */
  currency: string | null;
  category: CategoryCode | null;
  warnings: string[];
};

/** The seller becomes the expense title, so it shares the form's limit. */
export const sellerMaxLength = expenseTitleMaxLength;

const nullableString = { anyOf: [{ type: "string" }, { type: "null" }] };

/**
 * Shape every provider is asked to return. All fields are required and nullable, so the same
 * schema works with strict structured outputs (OpenAI/OpenRouter) and Anthropic `output_config.format`.
 * The fields are described only in the prompt; lengths and formats are enforced by `normalizeReceipt`.
 */
export const receiptOutputSchema = {
  type: "object",
  properties: {
    seller: nullableString,
    purchaseDate: nullableString,
    totalAmount: nullableString,
    currency: nullableString,
    category: { anyOf: [{ type: "string", enum: [...categoryCodes] }, { type: "null" }] },
  },
  required: ["seller", "purchaseDate", "totalAmount", "currency", "category"],
  additionalProperties: false,
} as const;

const rawTextMaxLength = 2000;
const rawText = z.string().max(rawTextMaxLength).nullable();

function cleanText(value: string) {
  return value.replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim();
}

/** Cuts to `maxLength` UTF-16 units (as zod `.max()` in the expense form counts) without splitting a surrogate pair. */
function truncate(value: string, maxLength: number) {
  if (value.length <= maxLength) return value;
  let result = "";
  for (const character of value) {
    if (result.length + character.length > maxLength) break;
    result += character;
  }
  return result.trimEnd();
}

const groupSeparators = new Set([" ", " ", " ", "'", ".", ","]);

/**
 * Turns the model's amount text into grosze using the expense form's parser. A thousands
 * separator (space, non-breaking space, apostrophe, `.` or `,`) is accepted only between whole
 * groups of three digits before the decimal part: "1 234,56", "1'234,56", "1.234,56", "1,234.56".
 * "12 34,56", a lone "1.234" (ambiguous) and anything else is `null`.
 */
export function parseReceiptAmount(text: string): bigint | null {
  const match = /^(.+?)(?:([.,])(\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  const [, whole, decimal, fraction] = match;
  let digits = whole;
  if (!/^\d+$/.test(whole)) {
    const separator = whole.replace(/^\d+/, "")[0];
    if (!groupSeparators.has(separator) || separator === decimal) return null;
    const escaped = separator.replace(/[.\\]/g, "\\$&");
    if (!new RegExp(`^\\d{1,3}(?:${escaped}\\d{3})+$`).test(whole)) return null;
    // "1.234" or "12,345" without a decimal part could be a fraction: refuse to guess.
    if ((separator === "." || separator === ",") && !decimal && whole.split(separator).length === 2) return null;
    digits = whole.split(separator).join("");
  }
  return parseAmount(fraction === undefined ? digits : `${digits}.${fraction}`);
}

const plnNames = new Set(["pln", "zl", "zloty", "zlote", "zlotych", "plnzl", "zlpln"]);

/** Letters only, lower case, without Polish diacritics: "PLN zł." → "plnzl". */
function currencyKey(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").replace(/[łŁ]/g, "l").toLowerCase().replace(/[^a-z]/g, "");
}

type CurrencyReading =
  | { kind: "missing" }
  | { kind: "pln" }
  /** `code` for an ISO-like code; `label` is a short safe text for the warning, or `null` if unrecognised. */
  | { kind: "other"; code: string | null; label: string | null };

/**
 * Only a missing currency is treated as "probably PLN, please check". Any other value that is not a
 * Polish name of the złoty (a symbol, a word, a wrong type, overly long text) blocks the amount.
 */
function readCurrency(value: unknown): CurrencyReading {
  if (value === null || value === undefined) return { kind: "missing" };
  if (typeof value !== "string" || value.length > rawTextMaxLength) return { kind: "other", code: null, label: null };
  const text = cleanText(value).replace(/\.$/, "");
  if (!text) return { kind: "missing" };
  if (plnNames.has(currencyKey(text))) return { kind: "pln" };
  if (/^[A-Za-z]{3}$/.test(text)) return { kind: "other", code: text.toUpperCase(), label: text.toUpperCase() };
  if (/^\p{Sc}$/u.test(text) || /^[\p{L}\p{Sc}]{2,4}$/u.test(text)) return { kind: "other", code: null, label: text };
  return { kind: "other", code: null, label: null };
}

/** Same calendar day one year earlier; Feb 29 compares correctly as a string. */
function oneYearBefore(day: string) {
  return `${Number(day.slice(0, 4)) - 1}${day.slice(4)}`;
}

function normalizeDate(text: string, now: Date): { date: string | null; warning?: string } {
  const value = cleanText(text);
  try {
    parseIsoDay(value);
  } catch {
    return { date: null, warning: "Nie odczytano daty zakupu. Uzupełnij ją ręcznie." };
  }
  const today = todayInWarsaw(now);
  if (value > today) {
    return { date: null, warning: "Odczytana data zakupu jest z przyszłości. Sprawdź ją i wpisz ręcznie." };
  }
  if (value < oneYearBefore(today)) {
    return { date: value, warning: "Sprawdź datę zakupu: paragon jest starszy niż 12 miesięcy." };
  }
  return { date: value };
}

function normalizeCategory(text: string): CategoryCode | null {
  const value = cleanText(text);
  const byCode = categoryCodes.find((code) => code === value.toLowerCase());
  if (byCode) return byCode;
  return categoryCodes.find((code) => categoryLabels[code].toLowerCase() === value.toLowerCase()) ?? null;
}

function field(raw: Record<string, unknown>, name: string): string | null | undefined {
  const parsed = rawText.safeParse(raw[name] ?? null);
  return parsed.success ? parsed.data : undefined;
}

/**
 * Builds a draft from whatever a provider returned. The document is untrusted input: only the
 * five known fields are read, each is validated on its own (one bad field does not discard the
 * others), and nothing the model writes is passed on as a warning or instruction.
 */
export function normalizeReceipt(raw: unknown, now = new Date()): ReceiptDraft {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new ReceiptError("invalid_response", undefined, "response is not a JSON object");
  }
  const input = raw as Record<string, unknown>;
  const warnings: string[] = [];

  // A very long seller name is cut, not dropped: the start is what the person needs.
  const sellerText = typeof input.seller === "string" ? input.seller.slice(0, rawTextMaxLength) : null;
  const seller = sellerText ? truncate(cleanText(sellerText), sellerMaxLength) || null : null;
  if (!seller) warnings.push(missingSellerWarning);

  const dateText = field(input, "purchaseDate");
  let purchaseDate: string | null = null;
  if (dateText) {
    const result = normalizeDate(dateText, now);
    purchaseDate = result.date;
    if (result.warning) warnings.push(result.warning);
  } else {
    warnings.push("Nie odczytano daty zakupu. Uzupełnij ją ręcznie.");
  }

  const currencyReading = readCurrency(input.currency);
  const currency = currencyReading.kind === "pln" ? "PLN" : currencyReading.kind === "other" ? currencyReading.code : null;

  const amountText = field(input, "totalAmount");
  let amountMinor = amountText ? parseReceiptAmount(amountText) : null;
  if (amountMinor === 0n) amountMinor = null;
  if (currencyReading.kind === "other") {
    amountMinor = null;
    warnings.push(
      currencyReading.label
        ? `Paragon w walucie ${currencyReading.label} — wpisz kwotę w PLN.`
        : "Nie rozpoznano waluty paragonu — wpisz kwotę w PLN.",
    );
  } else if (amountMinor === null) {
    warnings.push("Nie odczytano kwoty do zapłaty. Wpisz ją ręcznie.");
  } else if (currencyReading.kind === "missing") {
    warnings.push("Nie rozpoznano waluty. Sprawdź, czy kwota jest w PLN.");
  }

  const categoryText = field(input, "category");
  const category = categoryText ? normalizeCategory(categoryText) : null;
  if (!category) warnings.push(missingCategoryWarning);

  return { seller, purchaseDate, amountMinor, currency, category, warnings: [...new Set(warnings)] };
}

/** Parses the provider's text answer as JSON; anything else is an invalid response. */
export function parseProviderJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new ReceiptError("invalid_response", undefined, "response is not valid JSON");
  }
}
