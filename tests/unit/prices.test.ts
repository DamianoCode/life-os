import { describe, expect, it } from "vitest";
import { normalizeReceipt } from "../../src/modules/budget/receipt/draft";
import { parseReceiptPrices, priceFieldNames, type PriceLine } from "../../src/modules/kitchen/prices/input";
import { measureLine, pricePerBase, productKey, readPackage, withoutPackage } from "../../src/modules/kitchen/prices/package";
import { guessShop, resolveShop, shopKey } from "../../src/modules/kitchen/prices/shops";
import { estimateItem, priceTrend, productPrices, shopPrices, summarize, type PriceRow } from "../../src/modules/kitchen/prices/stats";
import { receiptGroups, receiptPriceLines } from "../../src/modules/kitchen/receipt/groups";
import { normalizeReceiptLines } from "../../src/modules/kitchen/receipt/lines";
import { pricesInZloty, type ShoppingReceiptLine } from "../../src/modules/kitchen/receipt/request";
import type { IngredientUnit } from "../../src/modules/kitchen/vocabulary";

const today = "2026-12-28";

/** Made-up receipts, as a model answers for each way shops print them; `expected`: "price/base", "package price" or why there is none. */
type Answer = [receiptName: string, quantity: number | null, unit: string | null, amount: string | null, expected: string];
const receipts: { layout: string; seller: string; shop: string; currency: string | null; lines: Answer[] }[] = [
  {
    layout: "Biedronka: OPUST pod produktem, model odjął go od ceny", seller: "BIEDRONKA 1234 SP. Z O.O.", shop: "Biedronka", currency: "PLN",
    lines: [["MLEKO UHT 3,2% 1L", 2, "szt", "6,98", "349/l"], ["MASŁO EXTRA 200G", 1, "szt", "5,99", "2995/kg"], ["CHLEB ŻYTNI 500G", null, null, "4,49", "?"]],
  },
  {
    layout: "Biedronka: model wypisał OPUST jako linię, więc cena nad nim jest niepewna", seller: "Jeronimo Martins Polska S.A.", shop: "Biedronka", currency: "PLN",
    lines: [["KAWA ZIARN. 1KG", 1, "szt", "49,99", "unsure"], ["OPUST", null, null, "-10,00", "dropped"], ["JAJKA L 10SZT", 1, "szt", "11,99", "120/szt"]],
  },
  {
    layout: "Lidl: „Lidl Plus rabat” na końcu mógł dotyczyć ostatniego produktu", seller: "LIDL SP. Z O.O. SP.K.", shop: "Lidl", currency: "PLN",
    lines: [["Ser Gouda plastry 300g", 1, "szt", "8,49", "2830/kg"], ["Jogurt naturalny 4x125g", 1, "szt", "3,99", "798/kg"], ["Bułka", 3, "szt", "2,97", "unsure"], ["Lidl Plus rabat", null, null, "1,50-", "dropped"]],
  },
  {
    layout: "Towar na wagę: 0,535 kg x 16,80", seller: "Kaufland Polska Markety", shop: "Kaufland", currency: "PLN",
    lines: [["POMIDORY LUZ", 0.535, "kg", "8,99", "1680/kg"], ["BANANY", 1235, "g", "7,40", "599/kg"], ["PAPRYKA CZERW", 0.312, null, "4,99", "?"]],
  },
  {
    layout: "Kaucja i zwrot opakowań: cena napoju bez kaucji", seller: "ŻABKA Z1234", shop: "Żabka", currency: "PLN",
    lines: [
      ["WODA GAZ. 6x1,5L", 1, "opak", "11,94", "133/l"], ["KAUCJA PET", 6, "szt", "3,00", "dropped"],
      ["PIWO JASNE 0,5L", 4, "szt", "15,96", "798/l"], ["ZWROT KAUCJI", 2, "szt", "-1,00", "dropped"],
    ],
  },
  {
    layout: "Zwrot towaru i storno: cena tego produktu się nie liczy", seller: "CARREFOUR EXPRESS 77", shop: "Carrefour", currency: "PLN",
    lines: [["RYŻ BIAŁY 1KG", 1, "szt", "5,49", "unsure"], ["CUKIER 1KG", 1, "szt", "3,99", "unsure"], ["RYŻ BIAŁY 1KG", 1, "szt", "-5,49", "dropped"]],
  },
  {
    layout: "Sztuki bez wielkości i opakowania bez wielkości", seller: "PIEKARNIA U ANI SP. Z O.O.", shop: "Piekarnia U Ani", currency: null,
    lines: [["KAJZERKA", 5, "szt", "2,50", "50/szt"], ["SERNIK", 1, "opak", "24,00", "pack 2400"], ["DROŻDŻÓWKA", null, null, "4,20", "?"]],
  },
  {
    layout: "Niejasne wielkości: gratis, masa odsączona, sześciopak policzony na sztuki", seller: "DINO POLSKA S.A.", shop: "Dino", currency: "PLN",
    lines: [
      ["MAKARON 500G+100G", 1, "szt", "4,99", "pack 499"], ["TUŃCZYK 170G/120G", 2, "szt", "13,98", "pack 699"], ["WODA 6x1,5L", 6, "szt", "11,94", "?"],
      ["CUKIER 1KG", 1.5, "kg", "3,99", "?"], ["BUŁKI 2SZT", 2, "szt", "3,00", "?"],
    ],
  },
  { layout: "Inna waluta", seller: "Café Berlin", shop: "Café Berlin", currency: "EUR", lines: [["MILCH 1L", 1, "szt", "1,19", "unsure"]] },
];

describe("receipt layouts", () => {
  it.each(receipts)("$layout", ({ seller, shop, currency, lines }) => {
    const raw = { seller, purchaseDate: today, totalAmount: "50,00", currency, category: "food" };
    const draft = normalizeReceipt(raw, new Date(`${today}T12:00:00Z`));
    const read = normalizeReceiptLines(lines.map(([receiptName, quantity, unit, amount]) => ({ receiptName, name: null, quantity, unit, amount, item: null })), []);
    if (read.status !== "ok") throw new Error("too many");
    const zloty = pricesInZloty(draft);
    const kept = read.lines.map((line) => {
      if (!zloty || line.priceUnsure || line.amountMinor === null) return "unsure";
      const { total, packs } = measureLine(line);
      return total ? `${pricePerBase(line.amountMinor, total.milli)}/${total.base}` : packs === null ? "?" : `pack ${line.amountMinor / BigInt(packs)}`;
    });
    expect(kept).toEqual(lines.map(([, , , , expected]) => expected).filter((expected) => expected !== "dropped"));
    expect(guessShop({ title: seller, seller })).toBe(shop);
  });
});

describe("package sizes", () => {
  it.each([
    ["MLEKO UHT3,2% 1L", "l", 1000, 1], ["MLEKO UHT 3,2%1L", "l", 1000, 1], ["MASŁO 200G", "kg", 200, 1], ["MASŁO 20 dag", "kg", 200, 1], ["WODA 6x1,5L", "l", 1500, 6],
    ["WODA 1,5L x6", "l", 1500, 6], ["PIWO 0.5 l.", "l", 500, 1], ["SOK 33CL", "l", 330, 1], ["JAJKA L 10SZT", "szt", 10000, 1], ["PAPIER 8 ROLEK", "szt", 8000, 1],
  ])("%s", (name, base, milli, multipack) => {
    expect(readPackage(name)).toEqual({ kind: "size", size: { base, milli }, multipack });
  });
  it.each([["SER GOUDA WAG.", "none"], ["MĄKA TYP 650", "none"], ["COCA-COLA", "none"], ["KAWA 1.000G", "unclear"], ["CUKIER 500KG", "unclear"], ["PARÓWKI 5SZT 250G", "unclear"]])(
    "%s: %s", (name, kind) => expect(readPackage(name).kind).toBe(kind));

  it("one product whatever the size, case or ending; other products stay apart", () => {
    expect(withoutPackage("Masło extra 200 g")).toBe("Masło extra");
    expect(withoutPackage("1L")).toBe("1L");
    expect(new Set(["Masło extra 200 g", "masło extra", "MASŁO EXTRA 300G", "masła extra"].map(productKey)).size).toBe(1);
    expect(new Set(["masło", "masło extra", "maślanka", "mąka", "makaron", "ser", "serek", "mleko 2%", "mleko 3,2%"].map(productKey)).size).toBe(9);
  });
});

describe("shops", () => {
  it("follows the expense's title, then the seller, then the household's corrections", () => {
    expect(guessShop({ title: "Zakupy spożywcze", seller: "JERONIMO MARTINS POLSKA S.A." })).toBe("Biedronka");
    expect(guessShop({ title: "Lidl", seller: "BIEDRONKA 1234" })).toBe("Lidl");
    expect(guessShop({ title: "Zakupy na grilla", seller: "LIDL SP. Z O.O." })).toBe("Lidl");
    expect(guessShop({ title: "Warzywniak", seller: "F.H.U. JAN" })).toBe("Warzywniak");
    expect(guessShop({ title: "Zakupy spożywcze", seller: null })).toBeNull();
    expect(guessShop({ title: "Jeronimo Martins Drogerie i Farmacja", seller: null })).toBe("Hebe");
    expect(guessShop({ title: "Lidlowa Chata", seller: null })).toBe("Lidlowa Chata");
    const corrections = new Map([[shopKey("Warzywniak"), "Warzywa u Oli"]]);
    expect(resolveShop({ title: "WARZYWNIAK", seller: null, shop: null }, corrections)).toBe("Warzywa u Oli");
    expect(resolveShop({ title: "Warzywniak", seller: null, shop: "Targ" }, corrections)).toBe("Targ");
  });
});

let nextId = 0;
const row = (day: string, shop: string | null, receiptName: string, amount: number, quantity: number | null = 1, unit: IngredientUnit | null = "szt", expenseId = `e${++nextId}`): PriceRow =>
  ({ id: `r${++nextId}`, expenseId, day, shop, receiptName, quantity, unit, amountMinor: BigInt(amount) });

describe("comparisons", () => {
  it("never mixes bases, and a piece next to a known size is only a package", () => {
    const prices = productPrices([
      row("2026-10-01", "Lidl", "MASŁO 200G", 800), row("2026-11-01", "Biedronka", "MASŁO", 100), row("2026-12-01", "Lidl", "MASŁO 250G", 900),
    ], today);
    expect(prices.base).toBe("kg");
    expect(prices.purchases.map(({ priceMinor }) => priceMinor)).toEqual([4000n, 3600n]);
    expect(prices.rows[1]).toMatchObject({ baseMinor: null, packMinor: 100n });
    expect(summarize(prices, today)).toMatchObject({ range: { min: 3600n, max: 4000n }, cheapest: null });
  });

  it("counts lines of one receipt as one purchase", () => {
    const prices = productPrices([row("2026-12-01", "Lidl", "MLEKO 1L", 400, 1, "szt", "x"), row("2026-12-01", "Lidl", "MLEKO 1L", 200, 1, "szt", "x")], today);
    expect(prices.purchases).toEqual([{ expenseId: "x", day: "2026-12-01", shop: "Lidl", priceMinor: 300n }]);
  });

  it("names the cheapest shop only among two known shops of the recent months that differ", () => {
    const at = (rows: PriceRow[]) => summarize(productPrices(rows, today), today)!.cheapest;
    const lidl = row("2026-12-01", "Lidl", "MLEKO 1L", 300);
    expect(at([lidl, row("2026-12-02", "Dino", "MLEKO 1L", 350)])).toEqual({ shop: "Lidl", priceMinor: 300n, count: 1 });
    expect(at([lidl, row("2026-12-02", "Dino", "MLEKO 1L", 300)])).toBeNull();
    expect(at([lidl, row("2026-12-02", null, "MLEKO 1L", 350)])).toBeNull();
    expect(at([lidl, row("2026-01-02", "Dino", "MLEKO 1L", 350)])).toBeNull();
  });

  it("a trend needs three purchases in the same shop and 5%, and is rounded", () => {
    const trend = (...prices: [string, string | null, number][]) =>
      priceTrend(productPrices(prices.map(([day, shop, amount]) => row(day, shop, "MLEKO 1L", amount)), today).purchases, today);
    expect(trend(["2026-10-01", "Lidl", 300], ["2026-11-01", "Lidl", 300], ["2026-12-01", "Lidl", 336])).toEqual({ shop: "Lidl", direction: "up", percent: 10 });
    expect(trend(["2026-10-01", "Lidl", 300], ["2026-11-01", "Lidl", 300], ["2026-12-01", "Lidl", 270])).toEqual({ shop: "Lidl", direction: "down", percent: 10 });
    expect(trend(["2026-11-01", "Lidl", 300], ["2026-12-01", "Lidl", 400])).toBeNull();
    // A dearer shop is no rise.
    expect(trend(["2026-10-01", "Lidl", 300], ["2026-11-01", "Lidl", 300], ["2026-12-01", "Żabka", 500])).toBeNull();
    expect(trend(["2026-10-01", "Lidl", 300], ["2026-11-01", "Lidl", 300], ["2026-12-01", "Lidl", 310])).toBeNull();
    expect(trend(["2026-01-01", "Lidl", 300], ["2026-02-01", "Lidl", 300], ["2026-12-01", "Lidl", 400])).toBeNull();
    expect(trend(["2026-10-01", null, 300], ["2026-11-01", null, 300], ["2026-12-01", null, 400])).toBeNull();
    expect(shopPrices([], today)).toEqual([]);
  });
});

describe("the list's estimate", () => {
  const estimate = (rows: PriceRow[], quantity: number | null, unit: IngredientUnit | null) => estimateItem(productPrices(rows, today), { quantity, unit }, today);
  const milk = [row("2026-12-01", "Lidl", "MLEKO 1L", 399)];
  const flour = [row("2026-12-01", "Lidl", "MĄKA 1KG", 450)];
  const eggs = [row("2026-12-01", "Lidl", "JAJKA 10SZT", 1200)];
  const cheese = [row("2026-12-01", "Lidl", "SER WAG.", 1000, 0.25, "kg")];
  const rolls = [row("2026-12-01", "Lidl", "KAJZERKA", 250, 5)];
  const cake = [row("2026-12-01", "Lidl", "SERNIK", 2400, 1, "opak")];

  it("buys whole packages and weighs what is weighed", () => {
    expect(estimate(milk, null, null)).toBe(399n);
    expect(estimate(milk, 2, "l")).toBe(798n);
    expect(estimate(milk, 2, "szt")).toBe(798n);
    expect(estimate(flour, 200, "g")).toBe(450n);
    expect(estimate(flour, 1.2, "kg")).toBe(900n);
    expect(estimate(eggs, 10, "szt")).toBe(1200n);
    expect(estimate(eggs, 12, null)).toBe(2400n);
    expect(estimate(eggs, 1, "opak")).toBe(1200n);
    expect(estimate(cheese, null, null)).toBe(1000n);
    expect(estimate(cheese, 0.5, "kg")).toBe(2000n);
    expect(estimate(rolls, 6, "szt")).toBe(300n);
    expect(estimate(cake, null, null)).toBe(2400n);
    // No count on the receipt: what was paid at once.
    expect(estimate([row("2026-12-01", "Lidl", "CHLEB", 399, null, null)], null, null)).toBe(399n);
  });

  it("says nothing when it cannot know", () => {
    expect(estimate(milk, 2, "kg")).toBeNull();
    expect(estimate(flour, 2, "lyzka")).toBeNull();
    expect(estimate(cheese, 2, "szt")).toBeNull();
    expect(estimate(cake, 1, "kg")).toBeNull();
    expect(estimate([row("2026-01-01", "Lidl", "MLEKO 1L", 399)], null, null)).toBeNull();
    expect(estimate([row("2026-12-01", "Lidl", "CHLEB", 399, null, null)], 2, "szt")).toBeNull();
  });
});

describe("the sheet's prices", () => {
  const line = (receiptName: string, itemId: string | null, priceMinor: string | null = "100"): ShoppingReceiptLine =>
    ({ receiptName, name: receiptName.toLowerCase(), quantity: 1, unit: "szt", amount: "1,00", priceMinor, itemId, readAs: null });
  const item = (id: string, name: string) => ({ id, name, checked: false, checkedAt: null, updatedAt: "2026-12-28T10:00:00.000Z" });

  it("names a ticked line after the list or the person, an unticked one after the receipt, and skips unsure prices", () => {
    const lines = [line("MLEKO UHT", "a"), line("CHLEB", "b"), line("BATON", null), line("KAWA", null, null)];
    const groups = receiptGroups(lines, [], [item("a", "mleko"), item("b", "bułki")], new Set(["a", "b"]));
    const ticked = new Set(["item:a", "line:2"]);
    expect(receiptPriceLines(lines, groups, (key) => ticked.has(key), new Map([[2, "Batonik"]])).map(({ position, name, chosen }) => [position, name, chosen]))
      .toEqual([[0, "mleko", true], [1, "chleb", false], [2, "Batonik", true]]);
  });

  const form = (lines: unknown, all = true) => {
    const data = new FormData();
    data.set(priceFieldNames.lines, typeof lines === "string" ? lines : JSON.stringify(lines));
    data.set(priceFieldNames.seller, " LIDL ");
    if (all) data.set(priceFieldNames.all, "on");
    return data;
  };
  const price: PriceLine = { position: 0, receiptName: "MLEKO", name: "mleko", quantity: 1, unit: "szt", amount: "349", chosen: true };

  it("keeps lines not ticked only when asked, and refuses anything malformed", () => {
    const both = [price, { ...price, position: 1, chosen: false }];
    expect(parseReceiptPrices(form(both))).toEqual({ success: true, prices: { seller: "LIDL", lines: both } });
    expect(parseReceiptPrices(form(both, false))).toEqual({ success: true, prices: { seller: "LIDL", lines: [price] } });
    expect(parseReceiptPrices(form([both[1]], false))).toEqual({ success: true, prices: null });
    expect(parseReceiptPrices(new FormData())).toEqual({ success: true, prices: null });
    for (const bad of ["{", "{}", [price, price], [{ ...price, amount: "-1" }], [{ ...price, amount: "0" }], [{ ...price, name: " " }], [{ ...price, quantity: null }], [{ ...price, more: 1 }]]) {
      expect(parseReceiptPrices(form(bad))).toEqual({ success: false });
    }
  });
});
