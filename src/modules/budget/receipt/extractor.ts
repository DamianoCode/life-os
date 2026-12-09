import { AiError } from "../../ai/errors";
import type { AiProvider, AiResult, AiUsage } from "../../ai/provider";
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
  extract(file: CheckedReceiptFile): Promise<ExtractionResult>;
}

/**
 * Output token limit per provider. The draft is a few dozen tokens; the margin covers models that count
 * reasoning in this limit (Chat Completions) and adaptive thinking (Anthropic).
 */
export const receiptMaxOutputTokens = { chatCompletions: 2048, anthropic: 4096 } as const;

/** Receipt reading on top of the shared AI provider: the receipt prompt, schema and limits. */
export function receiptExtractor(ai: AiProvider, options: { timeoutMs?: number } = {}): ReceiptExtractor {
  const timeoutMs = options.timeoutMs ?? receiptRequestTimeoutMs;
  const maxOutputTokens = ai.provider === "anthropic" ? receiptMaxOutputTokens.anthropic : receiptMaxOutputTokens.chatCompletions;
  return {
    provider: ai.provider,
    model: ai.model,
    async extract(file): Promise<ExtractionResult> {
      try {
        return await ai.generate({
          system: receiptSystemPrompt,
          text: receiptUserPrompt,
          file,
          output: { name: "receipt_draft", schema: receiptOutputSchema },
          timeoutMs,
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
