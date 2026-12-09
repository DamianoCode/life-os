// Ręczna próba odczytu paragonu: pnpm run receipt:try <plik>
// Czyta AI_* z .env i wywołuje skonfigurowanego dostawcę (płatne zapytanie). Nie działa w CI.
import "dotenv/config";
import { open } from "node:fs/promises";
import { inputAmount } from "../src/modules/budget/plan";
import { readAiConfig } from "../src/modules/ai/config";
import { createReceiptExtractor } from "../src/modules/budget/receipt/config";
import { receiptMaxBytes, sniffReceiptMediaType } from "../src/modules/budget/receipt/limits";
import { readReceiptDraft } from "../src/modules/budget/receipt/service";

async function main() {
  const path = process.argv[2];
  if (!path) {
    console.error("Użycie: pnpm run receipt:try <plik.jpg|png|webp|pdf>");
    process.exitCode = 1;
    return;
  }
  const config = readAiConfig();
  if (!config.enabled) {
    console.error(`Odczyt paragonów jest wyłączony. ${config.reason ?? "Ustaw AI_PROVIDER w .env (docs/rozwoj.md)."}`);
    process.exitCode = 1;
    return;
  }
  let bytes: Uint8Array;
  try {
    // At most one byte over the limit, so the service reports "too large" without loading a huge file.
    const handle = await open(path, "r");
    try {
      const buffer = Buffer.alloc(receiptMaxBytes + 1);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      bytes = buffer.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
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
