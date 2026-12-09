import { todayInWarsaw } from "../../../lib/warsaw-date";
import { ReceiptError } from "./errors";
import { receiptDraftToFormValues, type ReceiptFormValues } from "./form-fields";
import { checkReceiptFile, receiptMaxBytes, type CheckedReceiptFile, type ReceiptFile } from "./limits";
import type { ReceiptLimitDecision } from "./rate-limit";
import type { ReceiptReadResult, VerifiedReceiptContext } from "./service";

/**
 * What the browser gets back: form values, warnings and the Warsaw day of the read (the same
 * instant the draft was checked against), never provider details. `status` is the HTTP status.
 */
export type ReceiptFormResponse =
  | { ok: true; values: ReceiptFormValues; warnings: string[]; today: string }
  | { ok: false; error: string; status: number };

export type ReceiptRequestDependencies = {
  enabled: () => boolean;
  pdfSupported: () => boolean;
  isMember: (userId: string, householdId: string) => Promise<boolean>;
  limits: { take(userId: string): ReceiptLimitDecision };
  read: (context: VerifiedReceiptContext, file: ReceiptFile, now: Date) => Promise<ReceiptReadResult>;
  now?: () => Date;
};

export const receiptPdfUnsupported = "Ten dostawca nie obsługuje PDF. Wybierz zdjęcie paragonu.";
const disabled = "Odczyt paragonów jest wyłączony. Wpisz dane ręcznie.";
const unavailable = "To gospodarstwo jest już niedostępne.";
const noFile = "Wybierz zdjęcie paragonu albo plik PDF.";
const tooLarge = `Plik jest za duży. Maksymalny rozmiar to ${receiptMaxBytes / 1024 / 1024} MB.`;
const failure = (error: string, status: number) => ({ ok: false as const, error, status });

/**
 * Checks one read request of a signed-in person, in order of cost: feature switch, household
 * membership, file size (before copying the bytes), file type and whether the provider reads it,
 * the limits and only then the paid read. Nothing is stored.
 */
export async function readReceiptForForm(
  userId: string,
  form: FormData,
  dependencies: ReceiptRequestDependencies,
): Promise<ReceiptFormResponse> {
  if (!dependencies.enabled()) return failure(disabled, 404);
  const householdId = form.get("householdId");
  if (typeof householdId !== "string" || householdId.length === 0 || householdId.length > 128) {
    return failure(unavailable, 403);
  }
  if (!(await dependencies.isMember(userId, householdId))) return failure(unavailable, 403);

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return failure(noFile, 400);
  if (file.size > receiptMaxBytes) return failure(tooLarge, 413);
  let receipt: CheckedReceiptFile;
  try {
    // The type the bytes confirm goes on, also when the browser gave none.
    receipt = checkReceiptFile({ bytes: new Uint8Array(await file.arrayBuffer()), mediaType: file.type });
  } catch (error) {
    if (error instanceof ReceiptError) return failure(error.message, 415);
    throw error;
  }
  // A file the provider cannot read does not use up the limits.
  if (receipt.mediaType === "application/pdf" && !dependencies.pdfSupported()) return failure(receiptPdfUnsupported, 415);

  const decision = dependencies.limits.take(userId);
  if (!decision.allowed) return failure(decision.error, 429);

  const now = dependencies.now?.() ?? new Date();
  const result = await dependencies.read({ userId, householdId }, receipt, now);
  if (!result.ok) return failure(result.error, 502);
  return { ok: true, values: receiptDraftToFormValues(result.draft), warnings: result.draft.warnings, today: todayInWarsaw(now) };
}
