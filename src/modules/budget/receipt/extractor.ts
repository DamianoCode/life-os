import type { CheckedReceiptFile } from "./limits";

export type ReceiptUsage = { inputTokens: number | null; outputTokens: number | null };

/** What a provider returned: unvalidated JSON (normalised later by `normalizeReceipt`) and token usage. */
export type ExtractionResult = { raw: unknown; usage: ReceiptUsage | null };

/**
 * One provider. Receives a file that already passed `checkReceiptFile`; never stores it.
 * Throws `ReceiptError` with a user-safe message on any failure.
 */
export interface ReceiptExtractor {
  readonly provider: string;
  readonly model: string;
  extract(file: CheckedReceiptFile): Promise<ExtractionResult>;
}

export function base64(bytes: Uint8Array) {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
}

export function dataUrl(file: CheckedReceiptFile) {
  return `data:${file.mediaType};base64,${base64(file.bytes)}`;
}
