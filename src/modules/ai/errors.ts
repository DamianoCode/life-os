export type AiErrorCode =
  | "empty_input"
  | "file_unsupported"
  | "input_too_long"
  | "output_too_long"
  | "cancelled"
  | "timeout"
  | "refused"
  | "provider"
  | "invalid_response";

/**
 * Short Polish texts safe to show to the user. A feature may show its own text for a code
 * (e.g. receipts say "Wpisz dane ręcznie"), see `aiErrorMessage`.
 */
export const aiErrorMessages: Record<AiErrorCode, string> = {
  empty_input: "Brak treści do odczytania.",
  file_unsupported: "Ten dostawca AI nie obsługuje tego rodzaju pliku.",
  input_too_long: "Tekst jest za długi dla modelu. Podziel go na mniejsze części.",
  output_too_long: "Odpowiedź modelu nie zmieściła się w limicie. Podziel tekst na mniejsze części.",
  cancelled: "Przerwano.",
  timeout: "Dostawca AI odpowiadał za długo. Spróbuj ponownie później.",
  refused: "Dostawca AI odmówił odpowiedzi.",
  provider: "Nie udało się połączyć z dostawcą AI. Spróbuj ponownie później.",
  invalid_response: "Dostawca AI zwrócił nieczytelną odpowiedź.",
};

/**
 * Any failure of a provider call. `message` is the default Polish text for `code`. `detail` is for
 * server logs only: an HTTP status or SDK error class, never a response body, request or API key.
 */
export class AiError extends Error {
  constructor(
    readonly code: AiErrorCode,
    readonly detail?: string,
    /**
     * Tokens the failed call still used, when the provider said so: an answer cut at the output limit
     * (`output_too_long`) is billed in full. Only counts, never content.
     */
    readonly usage?: { inputTokens: number | null; outputTokens: number | null } | null,
  ) {
    super(aiErrorMessages[code]);
    this.name = "AiError";
  }
}

/** The error for a call that ended because its time ran out or because the caller aborted it. */
export function abortError(timedOut: boolean) {
  return timedOut ? new AiError("timeout", "request timed out") : new AiError("cancelled", "aborted by the caller");
}

/** The text a feature shows for an AI failure: its own text for the code, otherwise the default. */
export function aiErrorMessage(error: AiError, messages: Partial<Record<AiErrorCode, string>> = {}) {
  return messages[error.code] ?? aiErrorMessages[error.code];
}
