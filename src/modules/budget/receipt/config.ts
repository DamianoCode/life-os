import { aiEnabled, aiPdfSupported, createAiProvider } from "../../ai/config";
import { receiptExtractor, type ReceiptExtractor } from "./extractor";

type Env = Record<string, string | undefined>;

/** Receipt reading is on whenever the shared AI provider is configured (`AI_*`, see `src/modules/ai/config.ts`). */
export function receiptExtractionEnabled(env: Env = process.env): boolean {
  return aiEnabled(env);
}

/** The configured provider for receipts, or `null` when the feature is off. */
export function createReceiptExtractor(env: Env = process.env): ReceiptExtractor | null {
  const ai = createAiProvider(env);
  return ai && receiptExtractor(ai);
}

/** What the expense form may offer, or `null` when the feature is off. Never names the provider or model. */
export function receiptFormOptions(env: Env = process.env): { pdf: boolean } | null {
  if (!receiptExtractionEnabled(env)) return null;
  return { pdf: aiPdfSupported(env) };
}

/** Whether the configured provider reads PDF files. */
export function receiptPdfSupported(env: Env = process.env): boolean {
  return aiPdfSupported(env);
}
