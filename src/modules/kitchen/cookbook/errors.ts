import { aiErrorMessage, type AiError, type AiErrorCode } from "../../ai/errors";

export const cookbookFailure = "Nie udało się odczytać przepisów z tego fragmentu. Spróbuj ponownie później.";

/** Cookbook wording for AI failures; the code itself is ours (never a provider detail), so the browser may act on it. */
const cookbookMessages: Partial<Record<AiErrorCode, string>> = {
  input_too_long: "Ten fragment książki jest za długi dla modelu. Wybierz mniej stron naraz.",
  timeout: "Odczyt fragmentu trwał za długo. Spróbuj ponownie.",
  refused: "Dostawca AI odmówił odczytu tego fragmentu.",
  provider: cookbookFailure,
  invalid_response: cookbookFailure,
  empty_input: "Ten fragment nie ma tekstu.",
  cancelled: "Przerwano odczyt.",
  file_unsupported: cookbookFailure,
};

export const cookbookErrorMessage = (error: AiError) => aiErrorMessage(error, cookbookMessages);
