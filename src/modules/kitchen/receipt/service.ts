import { createAiProvider } from "../../ai/config";
import type { AiUsage } from "../../ai/provider";
import { normalizeReceipt, type ReceiptDraft } from "../../budget/receipt/draft";
import { ReceiptError } from "../../budget/receipt/errors";
import { checkReceiptFile, type ReceiptFile } from "../../budget/receipt/limits";
import type { VerifiedReceiptContext } from "../../budget/receipt/service";
import { ReceiptLinesTooLong, shoppingReceiptExtractor, type ShoppingReceiptExtractor } from "./extractor";
import { normalizeReceiptLines, receiptCandidatesMax, receiptLinesMax, type ReceiptCandidate, type ReceiptLine } from "./lines";

export const longListNotice =
  `Lista zakupów ma ponad ${receiptCandidatesMax} pozycji, więc paragonu nie dopasowano do listy. Odczytano tylko sumę, datę i sklep.`;
export const longReceiptNotice =
  `Paragon ma za dużo pozycji (ponad ${receiptLinesMax}), żeby dopasować je do listy. Odczytano tylko sumę, datę i sklep.`;

/**
 * A read in Zakupy. `lines` is `null` when the receipt was read for its total only (`notice` says why); an empty array
 * means the model found no product lines. `usage` sums both calls when the total had to be read again.
 */
export type ShoppingReceiptResult =
  | { ok: true; draft: ReceiptDraft; lines: ReceiptLine[] | null; notice: string | null; usage: AiUsage | null }
  | { ok: false; error: string };

type Dependencies = { extractor?: ShoppingReceiptExtractor | null; now?: Date };

const add = (a: number | null | undefined, b: number | null | undefined) => (a ?? null) === null && (b ?? null) === null ? null : (a ?? 0) + (b ?? 0);
function sumUsage(first: AiUsage | null, second: AiUsage | null): AiUsage | null {
  if (!first || !second) return first ?? second;
  return { inputTokens: add(first.inputTokens, second.inputTokens), outputTokens: add(first.outputTokens, second.outputTokens) };
}

/**
 * Reads one receipt with its product lines matched to `candidates` (the household's list, read by the server).
 * A list longer than `receiptCandidatesMax` is not sent: the receipt is read as in the budget. An answer cut at the
 * output limit is read once more as in the budget (one more paid call, still one attempt against the limits), and an
 * answer with more than `receiptLinesMax` lines keeps only its five fields. Nothing is stored; the log gets only codes.
 */
export async function readShoppingReceipt(
  context: VerifiedReceiptContext,
  file: ReceiptFile,
  candidates: readonly ReceiptCandidate[],
  dependencies: Dependencies = {},
): Promise<ShoppingReceiptResult> {
  const extractor = dependencies.extractor === undefined
    ? (() => { const ai = createAiProvider(); return ai && shoppingReceiptExtractor(ai); })()
    : dependencies.extractor;
  if (!extractor) return { ok: false, error: "Odczyt paragonów jest wyłączony. Wpisz dane ręcznie." };
  const log = (code: string, detail?: string) => console.warn(
    `[odczyt paragonów, zakupy] ${extractor.provider}/${extractor.model} gospodarstwo=${context.householdId}: ${code}${detail ? ` (${detail})` : ""}`,
  );
  try {
    const checked = checkReceiptFile(file);
    const totalsOnly = async (notice: string, earlier: AiUsage | null): Promise<ShoppingReceiptResult> => {
      const result = await extractor.totals.extract(checked);
      return { ok: true, draft: normalizeReceipt(result.raw, dependencies.now), lines: null, notice, usage: sumUsage(earlier, result.usage) };
    };
    if (candidates.length > receiptCandidatesMax) return await totalsOnly(longListNotice, null);

    let result;
    try {
      result = await extractor.extractLines(checked, candidates);
    } catch (error) {
      if (!(error instanceof ReceiptLinesTooLong)) throw error;
      log("lines_too_long");
      return await totalsOnly(longReceiptNotice, null);
    }
    const draft = normalizeReceipt(result.raw, dependencies.now);
    const raw = result.raw as Record<string, unknown>;
    const lines = normalizeReceiptLines(raw.lines, candidates);
    if (lines.status === "too_many") return { ok: true, draft, lines: null, notice: longReceiptNotice, usage: result.usage };
    return { ok: true, draft, lines: lines.lines, notice: null, usage: result.usage };
  } catch (error) {
    const failure = error instanceof ReceiptError ? error : new ReceiptError("provider", undefined, "unexpected error");
    log(failure.code, failure.detail);
    return { ok: false, error: failure.message };
  }
}
