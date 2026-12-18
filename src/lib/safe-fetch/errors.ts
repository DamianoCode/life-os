/** Why a page could not be fetched. The code goes to the log; the person sees only the Polish message. */
export type SafeFetchErrorCode =
  | "invalid_url"
  | "blocked_address"
  | "timeout"
  | "too_large"
  | "not_html"
  | "http_error"
  | "too_many_redirects"
  | "network";

export const safeFetchMessages: Record<SafeFetchErrorCode, string> = {
  invalid_url: "To nie jest poprawny adres strony. Wklej pełny link zaczynający się od https://.",
  blocked_address: "Tego adresu nie mogę otworzyć. Wklej link do publicznej strony z przepisem.",
  timeout: "Strona odpowiada za długo. Spróbuj ponownie później albo dodaj przepis ręcznie.",
  too_large: "Ta strona jest za duża, żeby ją wczytać. Dodaj przepis ręcznie.",
  not_html: "Pod tym linkiem nie ma strony z przepisem (to np. plik albo obrazek).",
  http_error: "Strona nie otworzyła się (np. nie istnieje albo wymaga logowania). Sprawdź link.",
  too_many_redirects: "Strona przekierowuje zbyt wiele razy. Wklej końcowy adres przepisu.",
  network: "Nie udało się połączyć ze stroną. Sprawdź link albo spróbuj ponownie później.",
};

export class SafeFetchError extends Error {
  constructor(readonly code: SafeFetchErrorCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = "SafeFetchError";
  }
}
