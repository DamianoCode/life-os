import { AiError } from "../../ai/errors";
import type { AiProvider, AiProviderName, AiResult } from "../../ai/provider";
import { receiptErrorFromAi } from "../../budget/receipt/errors";
import { receiptExtractor, type ReceiptExtractor } from "../../budget/receipt/extractor";
import type { CheckedReceiptFile } from "../../budget/receipt/limits";
import { shoppingReceiptOutputSchema, type ReceiptCandidate } from "./lines";
import { shoppingReceiptSystemPrompt, shoppingReceiptUserPrompt } from "./prompt";

/**
 * Output token limit of the read with lines. A product line is about 40 tokens of JSON, so 150 lines (`receiptLinesMax`)
 * take about 6000; the rest is the margin the budget's read keeps for reasoning (Chat Completions) and adaptive
 * thinking (Anthropic). Below Anthropic's limit for a non-streaming call without a timeout, though one is always given.
 */
export const shoppingReceiptMaxOutputTokens: Record<AiProviderName, number> = {
  "openai-compatible": 10_000,
  openrouter: 10_000,
  anthropic: 12_000,
};

/** A long answer takes time: about a minute for 150 lines on a small model. The budget's read keeps its 30 s. */
export const shoppingReceiptTimeoutMs = 90_000;

/** The answer did not fit `shoppingReceiptMaxOutputTokens`: too many lines. The service falls back to the total only. */
export class ReceiptLinesTooLong extends Error {
  constructor() {
    super("receipt lines did not fit the output limit");
    this.name = "ReceiptLinesTooLong";
  }
}

/** Reads one receipt with its lines, or (`totals`) only the five expense fields, as the budget does. */
export interface ShoppingReceiptExtractor {
  readonly provider: string;
  readonly model: string;
  /** Throws `ReceiptLinesTooLong` when the answer was cut, `ReceiptError` on any other failure. */
  extractLines(file: CheckedReceiptFile, candidates: readonly ReceiptCandidate[]): Promise<AiResult>;
  totals: ReceiptExtractor;
}

export function shoppingReceiptExtractor(ai: AiProvider, options: { timeoutMs?: number } = {}): ShoppingReceiptExtractor {
  const timeoutMs = options.timeoutMs ?? shoppingReceiptTimeoutMs;
  return {
    provider: ai.provider,
    model: ai.model,
    totals: receiptExtractor(ai),
    async extractLines(file, candidates) {
      try {
        return await ai.generate({
          system: shoppingReceiptSystemPrompt,
          text: shoppingReceiptUserPrompt(candidates),
          file,
          output: { name: "shopping_receipt", schema: shoppingReceiptOutputSchema },
          timeoutMs,
          maxOutputTokens: shoppingReceiptMaxOutputTokens[ai.provider],
          effort: "low",
        });
      } catch (error) {
        if (error instanceof AiError && error.code === "output_too_long") throw new ReceiptLinesTooLong();
        throw error instanceof AiError ? receiptErrorFromAi(error) : error;
      }
    },
  };
}
