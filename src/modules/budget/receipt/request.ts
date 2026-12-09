import { ReceiptError } from "./errors";
import { receiptDraftToFormValues, type ReceiptFormValues } from "./form-fields";
import { checkReceiptFile, receiptMaxBytes, type ReceiptFile } from "./limits";
import { rateLimitMessage, type RateDecision } from "./rate-limit";
import type { ReceiptReadResult, VerifiedReceiptContext } from "./service";

/** What the browser gets back: form values and warnings, never provider details. */
export type ReceiptFormResponse =
  | { ok: true; values: ReceiptFormValues; warnings: string[] }
  | { ok: false; error: string };

export type ReceiptRequestDependencies = {
  enabled: () => boolean;
  isMember: (userId: string, householdId: string) => Promise<boolean>;
  limiter: { take(key: string): RateDecision };
  read: (context: VerifiedReceiptContext, file: ReceiptFile) => Promise<ReceiptReadResult>;
};

const disabled = "Odczyt paragonów jest wyłączony. Wpisz dane ręcznie.";
const unavailable = "To gospodarstwo jest już niedostępne.";
const noFile = "Wybierz zdjęcie paragonu albo plik PDF.";
const tooLarge = `Plik jest za duży. Maksymalny rozmiar to ${receiptMaxBytes / 1024 / 1024} MB.`;

/**
 * Checks one read request of a signed-in person, in order of cost: feature switch, household
 * membership, file size (before the bytes are read), file type, the per-person limit and only
 * then the paid read. Nothing is stored.
 */
export async function readReceiptForForm(
  userId: string,
  form: FormData,
  dependencies: ReceiptRequestDependencies,
): Promise<ReceiptFormResponse> {
  if (!dependencies.enabled()) return { ok: false, error: disabled };
  const householdId = form.get("householdId");
  if (typeof householdId !== "string" || householdId.length === 0 || householdId.length > 128) {
    return { ok: false, error: unavailable };
  }
  if (!(await dependencies.isMember(userId, householdId))) return { ok: false, error: unavailable };

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: noFile };
  if (file.size > receiptMaxBytes) return { ok: false, error: tooLarge };
  const receipt = { bytes: new Uint8Array(await file.arrayBuffer()), mediaType: file.type };
  try {
    // An unreadable file does not use up the limit.
    checkReceiptFile(receipt);
  } catch (error) {
    if (error instanceof ReceiptError) return { ok: false, error: error.message };
    throw error;
  }

  const decision = dependencies.limiter.take(userId);
  if (!decision.allowed) return { ok: false, error: rateLimitMessage(decision.retryAfterMs) };

  const result = await dependencies.read({ userId, householdId }, receipt);
  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true, values: receiptDraftToFormValues(result.draft), warnings: result.draft.warnings };
}
