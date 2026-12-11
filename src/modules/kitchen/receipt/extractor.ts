import { AiError } from "../../ai/errors";
import type { AiProvider, AiResult, AiUsage } from "../../ai/provider";
import { receiptErrorFromAi } from "../../budget/receipt/errors";
import { receiptExtractor, type ReceiptExtractor } from "../../budget/receipt/extractor";
import type { CheckedReceiptFile } from "../../budget/receipt/limits";
import { shoppingReceiptOutputSchema, type ReceiptCandidate } from "./lines";
import { shoppingReceiptSystemPrompt, shoppingReceiptUserPrompt } from "./prompt";

/**
 * Output token limit of the read with lines, the same for every provider. A product line is about 40 tokens of JSON,
 * so 150 lines (`receiptLinesMax`) take about 6000; 2000 more leave room for reasoning (Chat Completions) and adaptive
 * thinking (Anthropic). At about 125 tokens a second the whole limit takes about 65 s, which is the lines call's time
 * (`shoppingReceiptLinesTimeoutMs`): an answer cut at this limit comes back in time for the total-only read.
 */
export const shoppingReceiptMaxOutputTokens = 8000;

/** One deadline for the whole read in Zakupy, both calls together (the budget's read keeps its 30 s). */
export const shoppingReceiptDeadlineMs = 90_000;
/** The lines call: the deadline minus the time the total-only read needs. */
export const shoppingReceiptLinesTimeoutMs = 65_000;
/** Below this much time left the total-only read is not started: it would most likely time out too. */
export const shoppingReceiptTotalsMinMs = 20_000;

/** The answer with lines did not fit `shoppingReceiptMaxOutputTokens`. `usage` when the provider counted it. */
export class ReceiptLinesTooLong extends Error {
  constructor(readonly usage: AiUsage | null) {
    super("receipt lines did not fit the output limit");
    this.name = "ReceiptLinesTooLong";
  }
}

/** The person stopped the read (the request was aborted); nobody waits for an answer. */
export class ReceiptReadCancelled extends Error {
  constructor() {
    super("receipt read cancelled");
    this.name = "ReceiptReadCancelled";
  }
}

type CallOptions = { timeoutMs: number; signal?: AbortSignal };

/** Reads one receipt with its lines, or (`totals`) only the five expense fields, as the budget does. */
export interface ShoppingReceiptExtractor {
  readonly provider: string;
  readonly model: string;
  /** Throws `ReceiptLinesTooLong` when the answer was cut, `ReceiptReadCancelled` when stopped, `ReceiptError` otherwise. */
  extractLines(file: CheckedReceiptFile, candidates: readonly ReceiptCandidate[], options: CallOptions): Promise<AiResult>;
  /** The budget's five fields; same errors as `extractLines`, without `ReceiptLinesTooLong`. */
  extractTotals(file: CheckedReceiptFile, options: CallOptions): Promise<AiResult>;
}

/** A cancelled call is its own error: the service logs it quietly and answers nobody. */
function cancelled(error: unknown, signal?: AbortSignal) {
  return signal?.aborted && (error instanceof AiError ? error.code === "cancelled" : true);
}

export function shoppingReceiptExtractor(ai: AiProvider): ShoppingReceiptExtractor {
  const totals: ReceiptExtractor = receiptExtractor(ai);
  return {
    provider: ai.provider,
    model: ai.model,
    async extractLines(file, candidates, { timeoutMs, signal }) {
      try {
        return await ai.generate({
          system: shoppingReceiptSystemPrompt,
          text: shoppingReceiptUserPrompt(candidates),
          file,
          output: { name: "shopping_receipt", schema: shoppingReceiptOutputSchema },
          timeoutMs,
          maxOutputTokens: shoppingReceiptMaxOutputTokens,
          effort: "low",
          ...(signal ? { signal } : {}),
        });
      } catch (error) {
        if (cancelled(error, signal)) throw new ReceiptReadCancelled();
        if (error instanceof AiError && error.code === "output_too_long") throw new ReceiptLinesTooLong(error.usage ?? null);
        throw error instanceof AiError ? receiptErrorFromAi(error) : error;
      }
    },
    async extractTotals(file, { timeoutMs, signal }) {
      try {
        return await totals.extract(file, { timeoutMs, signal });
      } catch (error) {
        if (cancelled(error, signal)) throw new ReceiptReadCancelled();
        throw error;
      }
    },
  };
}
