// Ręczna próba odczytu paragonu: pnpm run receipt:try <plik>
// Czyta RECEIPT_* z .env i wywołuje skonfigurowanego dostawcę (płatne zapytanie). Nie działa w CI.
import "dotenv/config";
import { readFile } from "node:fs/promises";
import { inputAmount } from "../src/modules/budget/plan";
import { readReceiptConfig, createReceiptExtractor } from "../src/modules/budget/receipt/config";
import { sniffReceiptMediaType } from "../src/modules/budget/receipt/limits";
import { readReceiptDraft } from "../src/modules/budget/receipt/service";

async function main() {
  const path = process.argv[2];
  if (!path) {
    console.error("Użycie: pnpm run receipt:try <plik.jpg|png|webp|pdf>");
    process.exitCode = 1;
    return;
  }
  const config = readReceiptConfig();
  if (!config.enabled) {
    console.error(`Odczyt paragonów jest wyłączony. ${config.reason ?? "Ustaw RECEIPT_PROVIDER w .env (docs/rozwoj.md)."}`);
    process.exitCode = 1;
    return;
  }
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await readFile(path));
  } catch {
    console.error(`Nie można odczytać pliku ${path}.`);
    process.exitCode = 1;
    return;
  }
  const mediaType = sniffReceiptMediaType(bytes) ?? "application/octet-stream";
  console.log(`Dostawca: ${config.provider}, model: ${config.model}, plik: ${mediaType}, ${bytes.length} B`);

  const started = Date.now();
  const result = await readReceiptDraft(
    { userId: "receipt-try", householdId: "receipt-try" },
    { bytes, mediaType },
    { extractor: createReceiptExtractor() },
  );
  console.log(`Czas: ${((Date.now() - started) / 1000).toFixed(1)} s`);
  if (!result.ok) {
    console.error(`Błąd: ${result.error}`);
    process.exitCode = 1;
    return;
  }
  const { draft, usage } = result;
  console.log({
    sprzedawca: draft.seller,
    data: draft.purchaseDate,
    kwota: draft.amountMinor === null ? null : `${inputAmount(draft.amountMinor)} PLN`,
    waluta: draft.currency,
    kategoria: draft.category,
    ostrzeżenia: draft.warnings,
  });
  console.log(usage ? `Tokeny: wejście ${usage.inputTokens ?? "?"}, wyjście ${usage.outputTokens ?? "?"}` : "Tokeny: brak danych");
}

main().catch((error: unknown) => {
  console.error(`Nieoczekiwany błąd: ${error instanceof Error ? error.name : "nieznany"}`);
  process.exitCode = 1;
});
