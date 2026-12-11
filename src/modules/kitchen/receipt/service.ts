import { createAiProvider } from "../../ai/config";
import type { AiUsage } from "../../ai/provider";
import type { AiLimitDecision } from "../../ai/rate-limit";
import { normalizeReceipt, type ReceiptDraft } from "../../budget/receipt/draft";
import { ReceiptError } from "../../budget/receipt/errors";
import { checkReceiptFile, type ReceiptFile } from "../../budget/receipt/limits";
import type { VerifiedReceiptContext } from "../../budget/receipt/service";
import {
  ReceiptLinesTooLong, ReceiptReadCancelled, shoppingReceiptDeadlineMs, shoppingReceiptExtractor, shoppingReceiptLinesTimeoutMs,
  shoppingReceiptTotalsMinMs, type ShoppingReceiptExtractor,
} from "./extractor";
import { normalizeReceiptLines, receiptCandidatesMax, receiptLinesMax, type ReceiptCandidate, type ReceiptLine } from "./lines";

const totalOnly = "Odczytano tylko sumę, datę i sklep. Pozycje zaznacz sam.";
export const longListNotice = `Lista zakupów ma ponad ${receiptCandidatesMax} pozycji, więc paragonu nie dopasowano do listy. ${totalOnly}`;
export const longReceiptNotice = `Paragon ma za dużo pozycji (ponad ${receiptLinesMax}), żeby dopasować je do listy. ${totalOnly}`;
export const cutAnswerNotice = `Odpowiedź z pozycjami była za długa. ${totalOnly}`;
export const slowLinesNotice = `Odczyt pozycji trwał za długo. ${totalOnly}`;
const tooLate = "Odczyt paragonu trwał za długo. Wpisz dane ręcznie.";

/**
 * A read in Zakupy. `lines` is `null` when the receipt was read for its total only (`notice` says why); an empty array
 * means the model found no product lines. `usage` covers every call whose tokens are known; `usageComplete` is false
 * when a call was billed without a count (a cut or timed-out answer: at least the output limit, possibly less on a
 * timeout). `status` of a failure is the HTTP status.
 */
export type ShoppingReceiptResult =
  | { ok: true; draft: ReceiptDraft; lines: ReceiptLine[] | null; notice: string | null; usage: AiUsage | null; usageComplete: boolean }
  | { ok: false; error: string; status: number; cancelled?: true };

type Dependencies = {
  extractor?: ShoppingReceiptExtractor | null;
  now?: Date;
  /** The browser's request: aborted when the person stops the read or leaves; stops both calls. */
  signal?: AbortSignal;
  /** Takes one more read from the limits, for the total-only read after a failed lines call. */
  takeExtra: () => AiLimitDecision;
  /** Tests only: the clock the deadline is measured on. */
  clock?: () => number;
};

const add = (a: number | null, b: number | null) => (a === null && b === null ? null : (a ?? 0) + (b ?? 0));
function sumUsage(first: AiUsage | null, second: AiUsage | null): AiUsage | null {
  if (!first || !second) return first ?? second;
  return { inputTokens: add(first.inputTokens, second.inputTokens), outputTokens: add(first.outputTokens, second.outputTokens) };
}

/**
 * Reads one receipt with its product lines matched to `candidates` (the household's list, read by the server), within
 * one deadline (`shoppingReceiptDeadlineMs`) for everything:
 * - a list longer than `receiptCandidatesMax` is not sent: the receipt is read as in the budget;
 * - an answer cut at the output limit or a lines call out of time is followed by the budget's total-only read, if at
 *   least `shoppingReceiptTotalsMinMs` is left and the limits allow one more read (`takeExtra`); otherwise a clear error;
 * - an answer with more than `receiptLinesMax` lines keeps only its five fields, without another call;
 * - an aborted request stops the call in flight and is logged quietly.
 * Nothing is stored; the log gets only codes.
 */
export async function readShoppingReceipt(
  context: VerifiedReceiptContext,
  file: ReceiptFile,
  candidates: readonly ReceiptCandidate[],
  dependencies: Dependencies,
): Promise<ShoppingReceiptResult> {
  const clock = dependencies.clock ?? Date.now;
  const deadline = clock() + shoppingReceiptDeadlineMs;
  const { signal } = dependencies;
  const extractor = dependencies.extractor === undefined
    ? (() => { const ai = createAiProvider(); return ai && shoppingReceiptExtractor(ai); })()
    : dependencies.extractor;
  if (!extractor) return { ok: false, error: "Odczyt paragonów jest wyłączony. Wpisz dane ręcznie.", status: 404 };
  const log = (code: string, detail?: string, quiet = false) => (quiet ? console.info : console.warn)(
    `[odczyt paragonów, zakupy] ${extractor.provider}/${extractor.model} gospodarstwo=${context.householdId}: ${code}${detail ? ` (${detail})` : ""}`,
  );
  try {
    const checked = checkReceiptFile(file);
    const totalsOnly = async (notice: string, earlier: AiUsage | null, complete: boolean): Promise<ShoppingReceiptResult> => {
      const result = await extractor.extractTotals(checked, { timeoutMs: deadline - clock(), signal });
      return {
        ok: true, draft: normalizeReceipt(result.raw, dependencies.now), lines: null, notice,
        usage: sumUsage(earlier, result.usage), usageComplete: complete,
      };
    };
    if (candidates.length > receiptCandidatesMax) return await totalsOnly(longListNotice, null, true);

    let result;
    try {
      result = await extractor.extractLines(checked, candidates, { timeoutMs: shoppingReceiptLinesTimeoutMs, signal });
    } catch (error) {
      const cut = error instanceof ReceiptLinesTooLong;
      if (!cut && !(error instanceof ReceiptError && error.code === "timeout")) throw error;
      log(cut ? "lines_too_long" : "lines_timeout");
      if (deadline - clock() < shoppingReceiptTotalsMinMs) return { ok: false, error: tooLate, status: 504 };
      const extra = dependencies.takeExtra();
      if (!extra.allowed) {
        return { ok: false, error: `${cut ? "Odpowiedź z pozycjami była za długa" : "Odczyt pozycji trwał za długo"}, a sumy nie odczytano. ${extra.error}`, status: 429 };
      }
      const earlier = cut ? error.usage : null;
      // Known only when the provider counted the cut call's output; a timeout or a missing counter leaves it unknown.
      return await totalsOnly(cut ? cutAnswerNotice : slowLinesNotice, earlier, earlier?.outputTokens != null);
    }
    const draft = normalizeReceipt(result.raw, dependencies.now);
    const raw = result.raw as Record<string, unknown>;
    const lines = normalizeReceiptLines(raw.lines, candidates);
    if (lines.status === "too_many") return { ok: true, draft, lines: null, notice: longReceiptNotice, usage: result.usage, usageComplete: true };
    return { ok: true, draft, lines: lines.lines, notice: null, usage: result.usage, usageComplete: true };
  } catch (error) {
    if (error instanceof ReceiptReadCancelled) {
      log("cancelled", undefined, true);
      return { ok: false, error: "Przerwano odczyt paragonu.", status: 499, cancelled: true };
    }
    const failure = error instanceof ReceiptError ? error : new ReceiptError("provider", undefined, "unexpected error");
    log(failure.code, failure.detail);
    return { ok: false, error: failure.message, status: 502 };
  }
}
