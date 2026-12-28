import { todayInWarsaw } from "../../../lib/warsaw-date";
import { formatAmount, inputAmount } from "../../budget/plan";
import { receiptDraftToFormValues, type ReceiptFormValues } from "../../budget/receipt/form-fields";
import type { ReceiptDraft } from "../../budget/receipt/draft";
import type { ReceiptFile } from "../../budget/receipt/limits";
import { checkReceiptUpload, receiptHouseholdUnavailable, type ReceiptUploadDependencies } from "../../budget/receipt/request";
import type { VerifiedReceiptContext } from "../../budget/receipt/service";
import type { IngredientUnit } from "../vocabulary";
import type { AiLimitDecision } from "../../ai/rate-limit";
import type { ReceiptCandidate, ReceiptMatchedItem } from "./lines";
import type { ShoppingReceiptResult } from "./service";

/**
 * A product line as the browser gets it: the amount as text in the receipt's currency ("3,49 zł" only for PLN), the
 * matched list entry by id and as it was when the server read the list (`readAs`), so the sheet can tell a later change.
 */
export type ShoppingReceiptLine = {
  receiptName: string;
  name: string;
  quantity: number | null;
  unit: IngredientUnit | null;
  amount: string | null;
  /** Whole grosze as text when the price can be kept: read for sure and in złoty. */
  priceMinor: string | null;
  itemId: string | null;
  readAs: ReceiptMatchedItem | null;
};

/** "3,49 zł" for PLN, "3,49 EUR" for another recognised currency, "3,49" when none was read: never converted. */
export function lineAmountText(amountMinor: bigint | null, currency: string | null): string | null {
  if (amountMinor === null) return null;
  if (currency === "PLN") return formatAmount(amountMinor);
  return currency ? `${inputAmount(amountMinor)} ${currency}` : inputAmount(amountMinor);
}

/**
 * What the browser gets back: the expense form values and warnings as `POST /budzet/paragon` gives them, plus `lines`
 * (`null`: read for the total only, with the reason among the warnings). `status` is the HTTP status.
 */
export type ShoppingReceiptResponse =
  | { ok: true; values: ReceiptFormValues; warnings: string[]; today: string; seller: string | null; lines: ShoppingReceiptLine[] | null }
  | { ok: false; error: string; status: number };

/** A receipt in złoty, or without a currency but with a total the budget took as złoty; any other keeps no prices. */
export const pricesInZloty = ({ currency, amountMinor }: Pick<ReceiptDraft, "currency" | "amountMinor">) =>
  currency === "PLN" || (currency === null && amountMinor !== null);

export type ShoppingReceiptDependencies = ReceiptUploadDependencies & {
  /** The household's entries to buy and bought without an expense, read by the server; `null` when not a member. */
  candidates: (userId: string, householdId: string) => Promise<ReceiptCandidate[] | null>;
  read: (
    context: VerifiedReceiptContext, file: ReceiptFile, candidates: readonly ReceiptCandidate[], now: Date,
    call: { signal?: AbortSignal; takeExtra: () => AiLimitDecision },
  ) => Promise<ShoppingReceiptResult>;
  now?: () => Date;
};

/**
 * `POST /zakupy/paragon` after the HTTP checks: the same checks and limits as the budget's read (`checkReceiptUpload`),
 * then the list from the database (never from the browser) and the paid read. Nothing is stored.
 */
export async function readShoppingReceiptForSheet(
  userId: string,
  form: FormData,
  dependencies: ShoppingReceiptDependencies,
  signal?: AbortSignal,
): Promise<ShoppingReceiptResponse> {
  const upload = await checkReceiptUpload(userId, form, dependencies);
  if (!upload.ok) return upload;
  const candidates = await dependencies.candidates(userId, upload.householdId);
  if (!candidates) return { ok: false, error: receiptHouseholdUnavailable, status: 403 };

  const now = dependencies.now?.() ?? new Date();
  // A total-only read after a failed lines call is one more paid call: it takes its own place in the same limits.
  const result = await dependencies.read({ userId, householdId: upload.householdId }, upload.receipt, candidates, now, {
    signal, takeExtra: () => dependencies.limits.take(userId),
  });
  if (!result.ok) return { ok: false, error: result.error, status: result.status };
  const warnings = result.notice ? [...result.draft.warnings, result.notice] : result.draft.warnings;
  return {
    ok: true,
    values: receiptDraftToFormValues(result.draft),
    warnings,
    today: todayInWarsaw(now),
    seller: result.draft.seller,
    lines: result.lines && result.lines.map(({ amountMinor, priceUnsure, ...line }) => ({
      ...line,
      amount: lineAmountText(amountMinor, result.draft.currency),
      priceMinor: amountMinor !== null && !priceUnsure && pricesInZloty(result.draft) ? String(amountMinor) : null,
    })),
  };
}
