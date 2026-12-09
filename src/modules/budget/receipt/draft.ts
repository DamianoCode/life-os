import { z } from "zod";
import { parseIsoDay } from "../../../lib/iso-day";
import { todayInWarsaw } from "../../../lib/warsaw-date";
import { categoryCodes, categoryLabels, parseAmount, type CategoryCode } from "../plan";
import { ReceiptError } from "./errors";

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

/** Same limit as an expense title in the expense form. */
export const sellerMaxLength = 160;

/**
 * Shape every provider is asked to return. All fields are required and nullable, so the same
 * schema works with strict structured outputs (OpenAI/OpenRouter) and Anthropic `output_config.format`.
 * Lengths and formats are enforced afterwards by `normalizeReceipt`, not by the provider.
 */
export const receiptOutputSchema = {
  type: "object",
  properties: {
    seller: { anyOf: [{ type: "string" }, { type: "null" }], description: "Seller name as printed on the document." },
    purchaseDate: { anyOf: [{ type: "string" }, { type: "null" }], description: "Purchase or sale date, YYYY-MM-DD." },
    totalAmount: {
      anyOf: [{ type: "string" }, { type: "null" }],
      description: "Gross total to pay, digits with a decimal comma or point, e.g. \"123,45\". No currency symbol.",
    },
    currency: { anyOf: [{ type: "string" }, { type: "null" }], description: "ISO 4217 code, e.g. PLN." },
    category: { anyOf: [{ type: "string", enum: [...categoryCodes] }, { type: "null" }] },
  },
  required: ["seller", "purchaseDate", "totalAmount", "currency", "category"],
  additionalProperties: false,
} as const;

const rawText = z.string().max(2000).nullable();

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

/**
 * Turns the model's amount text into grosze using the expense form's parser.
 * Accepts spaces (also non-breaking) and `.`/`,` as thousands separators when the decimal
 * separator is unambiguous: "1 234,56", "1.234,56", "1,234.56". Anything else is `null`.
 */
export function parseReceiptAmount(text: string): bigint | null {
  let value = text.replace(/[\s  ']/g, "");
  const lastComma = value.lastIndexOf(",");
  const lastPoint = value.lastIndexOf(".");
  if (lastComma >= 0 && lastPoint >= 0) {
    const decimalAt = Math.max(lastComma, lastPoint);
    const thousands = lastComma > lastPoint ? "." : ",";
    const whole = value.slice(0, decimalAt);
    if (!new RegExp(`^\\d{1,3}(\\${thousands}\\d{3})+$`).test(whole)) return null;
    value = `${whole.split(thousands).join("")}.${value.slice(decimalAt + 1)}`;
  } else {
    const separator = lastComma >= 0 ? "," : lastPoint >= 0 ? "." : null;
    if (separator && value.split(separator).length > 2) {
      if (!new RegExp(`^\\d{1,3}(\\${separator}\\d{3})+$`).test(value)) return null;
      value = value.split(separator).join("");
    }
  }
  return parseAmount(value);
}

const plnAliases = new Set(["PLN", "ZŁ", "ZL"]);

type CurrencyReading =
  | { kind: "missing" }
  | { kind: "pln" }
  /** `code` is set for an ISO code; `label` is a short safe text for the warning. */
  | { kind: "foreign"; code: string | null; label: string | null };

/**
 * Anything non-empty that is not PLN counts as foreign ("€", "$", "euro", "Kč"), so its amount is
 * never taken as złote. Only a missing currency gets the milder "check if it is PLN" warning.
 */
function readCurrency(text: string | null | undefined): CurrencyReading {
  const value = text ? cleanText(text).replace(/\.$/, "") : "";
  if (!value) return { kind: "missing" };
  const upper = value.toUpperCase();
  if (plnAliases.has(upper)) return { kind: "pln" };
  if (/^[A-Z]{3}$/.test(upper)) return { kind: "foreign", code: upper, label: upper };
  return { kind: "foreign", code: null, label: /^[\p{L}\p{Sc}]{1,4}$/u.test(value) ? value : null };
}

function normalizeDate(text: string, now: Date): { date: string | null; warning?: string } {
  const value = cleanText(text);
  try {
    parseIsoDay(value);
  } catch {
    return { date: null, warning: "Nie odczytano daty zakupu. Uzupełnij ją ręcznie." };
  }
  if (value > todayInWarsaw(now)) {
    return { date: null, warning: "Odczytana data zakupu jest z przyszłości. Sprawdź ją i wpisz ręcznie." };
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

  const sellerText = field(input, "seller");
  const seller = sellerText ? truncate(cleanText(sellerText), sellerMaxLength) || null : null;
  if (!seller) warnings.push("Nie odczytano sprzedawcy. Uzupełnij opis ręcznie.");

  const dateText = field(input, "purchaseDate");
  let purchaseDate: string | null = null;
  if (dateText) {
    const result = normalizeDate(dateText, now);
    purchaseDate = result.date;
    if (result.warning) warnings.push(result.warning);
  } else {
    warnings.push("Nie odczytano daty zakupu. Uzupełnij ją ręcznie.");
  }

  const currencyReading = readCurrency(field(input, "currency"));
  const currency = currencyReading.kind === "pln" ? "PLN" : currencyReading.kind === "foreign" ? currencyReading.code : null;

  const amountText = field(input, "totalAmount");
  let amountMinor = amountText ? parseReceiptAmount(amountText) : null;
  if (amountMinor === 0n) amountMinor = null;
  if (currencyReading.kind === "foreign") {
    amountMinor = null;
    warnings.push(
      currencyReading.label
        ? `Paragon w walucie ${currencyReading.label} — wpisz kwotę w PLN.`
        : "Paragon w obcej walucie — wpisz kwotę w PLN.",
    );
  } else if (amountMinor === null) {
    warnings.push("Nie odczytano kwoty do zapłaty. Wpisz ją ręcznie.");
  } else if (currencyReading.kind === "missing") {
    warnings.push("Nie rozpoznano waluty. Sprawdź, czy kwota jest w PLN.");
  }

  const categoryText = field(input, "category");
  const category = categoryText ? normalizeCategory(categoryText) : null;
  if (!category) warnings.push("Wybierz kategorię ręcznie.");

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
