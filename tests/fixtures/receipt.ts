// Syntetyczne dane do testów odczytu paragonów. Żadnych prawdziwych paragonów.

const bytes = (...parts: (number[] | string)[]) =>
  new Uint8Array(parts.flatMap((part) => (typeof part === "string" ? [...part].map((c) => c.charCodeAt(0)) : part)));

export const syntheticJpeg = bytes([0xff, 0xd8, 0xff, 0xe0], "synthetic jpeg");
export const syntheticPng = bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], "synthetic png");
export const syntheticWebp = bytes("RIFF", [0x10, 0, 0, 0], "WEBPVP8 ");
export const syntheticPdf = bytes("%PDF-1.7\n% synthetic invoice\n%%EOF");

/** A provider answer for a fictional grocery receipt. */
export const syntheticReceiptAnswer = {
  seller: "Sklep Testowy Sp. z o.o.",
  purchaseDate: "2026-03-14",
  totalAmount: "123,45",
  currency: "PLN",
  category: "food",
};

/**
 * A provider answer for a fictional grocery receipt read in Zakupy, matched to the list
 * `["mleko", "chleb", "jajka"]` (numbers 1–3). Shop, products and prices are made up.
 */
export const syntheticShoppingReceiptAnswer = {
  ...syntheticReceiptAnswer,
  totalAmount: "23,45",
  lines: [
    { receiptName: "MLEKO UHT3,2% 1L", name: "Mleko UHT 3,2%", quantity: 1, unit: "l", amount: "3,49", item: 1 },
    { receiptName: "CHLEB ZYTNI 500G", name: "Chleb żytni", quantity: null, unit: null, amount: "5,99", item: 2 },
    { receiptName: "BATON CZEKOL. 50G", name: "Baton czekoladowy", quantity: 2, unit: "szt", amount: "5,98", item: null },
  ],
};
