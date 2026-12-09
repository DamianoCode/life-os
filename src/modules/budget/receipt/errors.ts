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
  return new ReceiptError("timeout", "Odczyt paragonu trwał za długo. Wpisz dane ręcznie.", "request timed out");
}
