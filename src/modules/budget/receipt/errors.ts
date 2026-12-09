import { AiError, aiErrorMessage, type AiErrorCode } from "../../ai/errors";

export type ReceiptErrorCode =
  | "empty_file"
  | "too_large"
  | "unsupported_type"
  | "pdf_unsupported"
  | "timeout"
  | "refused"
  | "provider"
  | "invalid_response";

export const genericReceiptFailure = "Nie udało się odczytać paragonu. Wpisz dane ręcznie.";
export const receiptPdfUnsupported = "Ten dostawca nie obsługuje PDF. Wybierz zdjęcie paragonu.";
const receiptTimeout = "Odczyt paragonu trwał za długo. Wpisz dane ręcznie.";

/**
 * `message` is a short Polish text safe to show to the user. `detail` is for server logs only:
 * an HTTP status or SDK error class, never a response body, request or API key.
 */
export class ReceiptError extends Error {
  constructor(
    readonly code: ReceiptErrorCode,
    message: string = genericReceiptFailure,
    readonly detail?: string,
  ) {
    super(message);
    this.name = "ReceiptError";
  }
}

export function receiptTimeoutError() {
  return new ReceiptError("timeout", receiptTimeout, "request timed out");
}

const fromAiCode: Record<AiErrorCode, ReceiptErrorCode> = {
  file_unsupported: "pdf_unsupported",
  timeout: "timeout",
  refused: "refused",
  provider: "provider",
  invalid_response: "invalid_response",
};

const receiptMessages: Record<AiErrorCode, string> = {
  file_unsupported: receiptPdfUnsupported,
  timeout: receiptTimeout,
  refused: genericReceiptFailure,
  provider: genericReceiptFailure,
  invalid_response: genericReceiptFailure,
};

/** A failure of the shared AI layer in receipt wording; `detail` stays as the AI layer gave it. */
export function receiptErrorFromAi(error: AiError): ReceiptError {
  return new ReceiptError(fromAiCode[error.code], aiErrorMessage(error, receiptMessages), error.detail);
}
