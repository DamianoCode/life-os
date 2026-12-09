import type { ReceiptExtractor } from "../../src/modules/budget/receipt/extractor";

/** Tests only: returns the given provider answer without any network call. Not selectable from env. */
export function createFakeExtractor(raw: unknown): ReceiptExtractor & { calls: number } {
  const extractor = {
    provider: "fake",
    model: "fake",
    calls: 0,
    async extract() {
      extractor.calls += 1;
      return { raw: structuredClone(raw), usage: { inputTokens: 0, outputTokens: 0 } };
    },
  };
  return extractor;
}
