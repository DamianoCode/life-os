import { AiError } from "../../ai/errors";
import type { AiProvider, AiProviderName, AiResult, AiUsage } from "../../ai/provider";
import { receiptOutputSchema } from "./draft";
import { receiptErrorFromAi } from "./errors";
import { receiptRequestTimeoutMs, type CheckedReceiptFile } from "./limits";
import { receiptSystemPrompt, receiptUserPrompt } from "./prompt";

export type ReceiptUsage = AiUsage;

/** What a provider returned: unvalidated JSON (normalised later by `normalizeReceipt`) and token usage. */
export type ExtractionResult = AiResult;

/**
 * Reads one receipt. Receives a file that already passed `checkReceiptFile`; never stores it.
 * Throws `ReceiptError` with a user-safe message on any failure.
 */
export interface ReceiptExtractor {
  readonly provider: string;
  readonly model: string;
  /**
   * `options` only for a caller with its own deadline (the shopping list's total-only fallback): a shorter time and a
   * signal to stop. The budget's read leaves them out and keeps its 30 s.
   */
  extract(file: CheckedReceiptFile, options?: { timeoutMs?: number; signal?: AbortSignal }): Promise<ExtractionResult>;
}

/**
 * Output token limit per provider. The draft is a few dozen tokens; the margin covers models that count
 * reasoning in this limit (Chat Completions) and adaptive thinking (Anthropic).
 */
export const receiptMaxOutputTokens: Record<AiProviderName, number> = {
  "openai-compatible": 2048,
  openrouter: 2048,
  anthropic: 4096,
};

/** Receipt reading on top of the shared AI provider: the receipt prompt, schema and limits. */
export function receiptExtractor(ai: AiProvider, options: { timeoutMs?: number } = {}): ReceiptExtractor {
  const timeoutMs = options.timeoutMs ?? receiptRequestTimeoutMs;
  const maxOutputTokens = receiptMaxOutputTokens[ai.provider];
  return {
    provider: ai.provider,
    model: ai.model,
    async extract(file, callOptions = {}): Promise<ExtractionResult> {
      try {
        return await ai.generate({
          system: receiptSystemPrompt,
          text: receiptUserPrompt,
          file,
          output: { name: "receipt_draft", schema: receiptOutputSchema },
          timeoutMs: Math.min(timeoutMs, callOptions.timeoutMs ?? timeoutMs),
          ...(callOptions.signal ? { signal: callOptions.signal } : {}),
          maxOutputTokens,
          effort: "low",
        });
      } catch (error) {
        // The adapters throw only `AiError`; anything else is passed on as is (the service maps it).
        throw error instanceof AiError ? receiptErrorFromAi(error) : error;
      }
    },
  };
}
