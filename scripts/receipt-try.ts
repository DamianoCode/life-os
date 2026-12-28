// Ręczna próba odczytu paragonu: pnpm run receipt:try <plik> [--pozycje "mleko, chleb, jajka 10 szt"]
// Bez --pozycje: tryb Budżetu (pięć pól). Z --pozycje: tryb Zakupów, z liniami paragonu dopasowanymi do podanej listy.
// Czyta AI_* z .env i wywołuje skonfigurowanego dostawcę (płatne zapytanie). Nie działa w CI.
import "dotenv/config";
import { open } from "node:fs/promises";
import { inputAmount } from "../src/modules/budget/plan";
import { readAiConfig } from "../src/modules/ai/config";
import { createReceiptExtractor } from "../src/modules/budget/receipt/config";
import { receiptMaxBytes, sniffReceiptMediaType } from "../src/modules/budget/receipt/limits";
import { readReceiptDraft } from "../src/modules/budget/receipt/service";
import { createAiProvider } from "../src/modules/ai/config";
import { formatQuantity, parseIngredientList } from "../src/modules/kitchen/ingredients";
import { shoppingReceiptExtractor, shoppingReceiptMaxOutputTokens } from "../src/modules/kitchen/receipt/extractor";
import type { ReceiptDraft } from "../src/modules/budget/receipt/draft";
import { baseLabels, measureLine, pricePerBase } from "../src/modules/kitchen/prices/package";
import { resolveShop } from "../src/modules/kitchen/prices/shops";
import type { ReceiptCandidate, ReceiptLine } from "../src/modules/kitchen/receipt/lines";
import { pricesInZloty } from "../src/modules/kitchen/receipt/request";
import { readShoppingReceipt } from "../src/modules/kitchen/receipt/service";

/** "mleko, chleb, jajka 10 szt" → the list the model sees, parsed as the shopping list's quick add parses lines. */
function candidatesFrom(text: string): ReceiptCandidate[] {
  return parseIngredientList(text.split(",").join("\n")).map((item, index) => ({
    id: `pozycja-${index + 1}`, name: item.name, quantity: item.quantity, unit: item.unit, checked: false, version: new Date(0).toISOString(),
  }));
}

/** What the price history would keep: the price of a kilogram, litre or piece, only of a package, or why nothing. */
function priceOf(line: ReceiptLine, draft: ReceiptDraft): string {
  if (line.amountMinor === null) return "bez ceny";
  if (!pricesInZloty(draft)) return "nie PLN";
  if (line.priceUnsure) return "pominięta: niejasny rabat";
  const { total, packs } = measureLine(line);
  if (total) return `${inputAmount(pricePerBase(line.amountMinor, total.milli))} zł/${baseLabels[total.base]}`;
  return packs === null ? "bez porównania" : `${inputAmount(pricePerBase(line.amountMinor, packs * 1000))} zł za opakowanie`;
}

async function main() {
  const args = process.argv.slice(2);
  const listAt = args.indexOf("--pozycje");
  const listText = listAt >= 0 ? args[listAt + 1] ?? "" : null;
  const path = args.find((_, index) => listAt < 0 || (index !== listAt && index !== listAt + 1));
  if (!path || listText === "") {
    console.error("Użycie: pnpm run receipt:try <plik.jpg|png|webp|pdf> [--pozycje \"mleko, chleb, jajka 10 szt\"]");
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

  if (listText !== null) return tryShopping(bytes, mediaType, candidatesFrom(listText));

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

/** The read of Zakupy: time, tokens and every line with the list entry it matched. */
async function tryShopping(bytes: Uint8Array, mediaType: string, candidates: ReceiptCandidate[]) {
  const ai = createAiProvider();
  if (!ai) return;
  console.log(`Tryb Zakupów, lista (${candidates.length}): ${candidates.map(({ name, quantity, unit }) => [name, formatQuantity(quantity, unit)].filter(Boolean).join(" ")).join(", ")}`);
  const started = Date.now();
  const result = await readShoppingReceipt(
    { userId: "receipt-try", householdId: "receipt-try" }, { bytes, mediaType }, candidates,
    // The script has no limits of its own: a total-only read after a failed lines call is always allowed.
    { extractor: shoppingReceiptExtractor(ai), takeExtra: () => ({ allowed: true }) },
  );
  console.log(`Czas: ${((Date.now() - started) / 1000).toFixed(1)} s`);
  if (!result.ok) {
    console.error(`Błąd: ${result.error}`);
    process.exitCode = 1;
    return;
  }
  const { draft, lines, notice, usage, usageComplete } = result;
  console.log({
    sprzedawca: draft.seller,
    data: draft.purchaseDate,
    kwota: draft.amountMinor === null ? null : `${inputAmount(draft.amountMinor)} PLN`,
    ostrzeżenia: notice ? [...draft.warnings, notice] : draft.warnings,
  });
  if (lines) {
    const names = new Map(candidates.map(({ id, name }) => [id, name]));
    console.table(lines.map((line) => ({
      paragon: line.receiptName,
      nazwa: line.name,
      ilość: formatQuantity(line.quantity, line.unit),
      kwota: line.amountMinor === null ? "" : inputAmount(line.amountMinor),
      cena: priceOf(line, draft),
      lista: line.itemId ? names.get(line.itemId) : "(spoza listy)",
    })));
    const shop = resolveShop({ title: draft.seller ?? "", seller: draft.seller, shop: null }, new Map());
    console.log(`Historia cen: sklep ${shop ?? "nieznany"}, ceny ${pricesInZloty(draft) ? lines.filter((line) => line.amountMinor !== null && !line.priceUnsure).length : 0} z ${lines.length} linii`);
    const matched = lines.filter(({ itemId }) => itemId).length;
    console.log(`Dopasowania: ${matched} z ${lines.length} linii; bez pary na liście: ${candidates.length - matched} z ${candidates.length} pozycji`);
  }
  console.log(usage ? `Tokeny: wejście ${usage.inputTokens ?? "?"}, wyjście ${usage.outputTokens ?? "?"}` : "Tokeny: brak danych");
  if (!usageComplete) {
    console.log(`Uwaga: zużycie wywołania z pozycjami, które przerwano, jest nieznane (przy uciętej odpowiedzi co najmniej ${shoppingReceiptMaxOutputTokens} tokenów wyjścia). Liczby wyżej to tylko odczyt sumy.`);
  }
}

main().catch((error: unknown) => {
  console.error(`Nieoczekiwany błąd: ${error instanceof Error ? error.name : "nieznany"}`);
  process.exitCode = 1;
});
