import { createReceiptExtractor } from "./config";
import { normalizeReceipt, type ReceiptDraft } from "./draft";
import { ReceiptError } from "./errors";
import type { ReceiptExtractor, ReceiptUsage } from "./extractor";
import { checkReceiptFile, type ReceiptFile } from "./limits";

/**
 * Who asks. The caller has already checked it: the server action of step 2 verifies the session
 * (`auth.api.getSession`) and active membership in `householdId` before calling this service,
 * exactly like `addExpenseAction`. This module does not touch the database.
 */
export type VerifiedReceiptContext = { userId: string; householdId: string };

export type ReceiptReadResult =
  | { ok: true; draft: ReceiptDraft; usage: ReceiptUsage | null }
  | { ok: false; error: string };

type Dependencies = { extractor?: ReceiptExtractor | null; now?: Date };

/**
 * Reads one receipt or invoice into an expense draft. The file stays in memory and is never
 * stored; it is sent only to the configured provider. Returns a Polish error message instead
 * of throwing, so the server action can show it as is.
 */
export async function readReceiptDraft(
  context: VerifiedReceiptContext,
  file: ReceiptFile,
  dependencies: Dependencies = {},
): Promise<ReceiptReadResult> {
  const extractor = dependencies.extractor === undefined ? createReceiptExtractor() : dependencies.extractor;
  if (!extractor) return { ok: false, error: "Odczyt paragonów jest wyłączony. Wpisz dane ręcznie." };
  try {
    const checked = checkReceiptFile(file);
    const result = await extractor.extract(checked);
    return { ok: true, draft: normalizeReceipt(result.raw, dependencies.now), usage: result.usage };
  } catch (error) {
    const failure = error instanceof ReceiptError ? error : new ReceiptError("provider", undefined, "unexpected error");
    // Only our own code and detail are logged: no file, response body or API key.
    console.warn(
      `[odczyt paragonów] ${extractor.provider}/${extractor.model} gospodarstwo=${context.householdId}: ${failure.code}${failure.detail ? ` (${failure.detail})` : ""}`,
    );
    return { ok: false, error: failure.message };
  }
}
