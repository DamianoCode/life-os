export type AiErrorCode = "file_unsupported" | "timeout" | "refused" | "provider" | "invalid_response";

/**
 * Short Polish texts safe to show to the user. A feature may show its own text for a code
 * (e.g. receipts say "Wpisz dane ręcznie"), see `aiErrorMessage`.
 */
export const aiErrorMessages: Record<AiErrorCode, string> = {
  file_unsupported: "Ten dostawca AI nie obsługuje tego rodzaju pliku.",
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
  ) {
    super(aiErrorMessages[code]);
    this.name = "AiError";
  }
}

export function aiTimeoutError() {
  return new AiError("timeout", "request timed out");
}

/** The text a feature shows for an AI failure: its own text for the code, otherwise the default. */
export function aiErrorMessage(error: AiError, messages: Partial<Record<AiErrorCode, string>> = {}) {
  return messages[error.code] ?? aiErrorMessages[error.code];
}
