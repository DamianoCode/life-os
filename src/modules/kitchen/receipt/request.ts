import { todayInWarsaw } from "../../../lib/warsaw-date";
import { formatAmount } from "../../budget/plan";
import { receiptDraftToFormValues, type ReceiptFormValues } from "../../budget/receipt/form-fields";
import type { ReceiptFile } from "../../budget/receipt/limits";
import { checkReceiptUpload, receiptHouseholdUnavailable, type ReceiptUploadDependencies } from "../../budget/receipt/request";
import type { VerifiedReceiptContext } from "../../budget/receipt/service";
import type { IngredientUnit } from "../vocabulary";
import type { ReceiptCandidate } from "./lines";
import type { ShoppingReceiptResult } from "./service";

/** A product line as the browser gets it: the amount as text ("3,49 zł"), the matched list entry by id. */
export type ShoppingReceiptLine = {
  receiptName: string;
  name: string;
  quantity: number | null;
  unit: IngredientUnit | null;
  amount: string | null;
  itemId: string | null;
};

/**
 * What the browser gets back: the expense form values and warnings as `POST /budzet/paragon` gives them, plus `lines`
 * (`null`: read for the total only, with the reason among the warnings). `status` is the HTTP status.
 */
export type ShoppingReceiptResponse =
  | { ok: true; values: ReceiptFormValues; warnings: string[]; today: string; lines: ShoppingReceiptLine[] | null }
  | { ok: false; error: string; status: number };

export type ShoppingReceiptDependencies = ReceiptUploadDependencies & {
  /** The household's entries to buy and bought without an expense, read by the server; `null` when not a member. */
  candidates: (userId: string, householdId: string) => Promise<ReceiptCandidate[] | null>;
  read: (context: VerifiedReceiptContext, file: ReceiptFile, candidates: readonly ReceiptCandidate[], now: Date) => Promise<ShoppingReceiptResult>;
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
): Promise<ShoppingReceiptResponse> {
  const upload = await checkReceiptUpload(userId, form, dependencies);
  if (!upload.ok) return upload;
  const candidates = await dependencies.candidates(userId, upload.householdId);
  if (!candidates) return { ok: false, error: receiptHouseholdUnavailable, status: 403 };

  const now = dependencies.now?.() ?? new Date();
  const result = await dependencies.read({ userId, householdId: upload.householdId }, upload.receipt, candidates, now);
  if (!result.ok) return { ok: false, error: result.error, status: 502 };
  const warnings = result.notice ? [...result.draft.warnings, result.notice] : result.draft.warnings;
  return {
    ok: true,
    values: receiptDraftToFormValues(result.draft),
    warnings,
    today: todayInWarsaw(now),
    lines: result.lines && result.lines.map(({ amountMinor, ...line }) => ({ ...line, amount: amountMinor === null ? null : formatAmount(amountMinor) })),
  };
}
