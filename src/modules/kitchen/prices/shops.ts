/** One name per shop: "BIEDRONKA 1234 SP. Z O.O." and "Jeronimo Martins Polska S.A." are "Biedronka". Pure. */
import { itemNameKey } from "../merge";

/** The settlement sheet's own title: says nothing about the shop. */
export const defaultShoppingTitle = "Zakupy spożywcze";
export const shopNameMax = 60;

const fold = (text: string) => itemNameKey(text).replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Popular chains, by whole words of the folded text; the first match wins (the drogerie belong to another chain of the same owner). */
const chains: readonly [string, RegExp][] = ([
  ["Hebe", "hebe|jeronimo martins drogerie"],
  ["Biedronka", "biedronka|jeronimo martins"],
  ["Lidl", "lidl"],
  ["Kaufland", "kaufland"],
  ["Auchan", "auchan"],
  ["Carrefour", "carrefour"],
  ["Dino", "dino"],
  ["Żabka", "zabka"],
  ["Netto", "netto"],
  ["Aldi", "aldi"],
  ["Stokrotka", "stokrotka"],
  ["Lewiatan", "lewiatan"],
  ["Polomarket", "polomarket|polo market"],
  ["Intermarché", "intermarche"],
  ["Delikatesy Centrum", "delikatesy centrum"],
  ["E.Leclerc", "leclerc"],
  ["Spar", "spar|eurospar"],
  ["Makro", "makro"],
  ["Selgros", "selgros"],
  ["Rossmann", "rossmann"],
  ["Super-Pharm", "super pharm|superpharm"],
  ["Pepco", "pepco"],
] as const).map(([name, words]) => [name, new RegExp(`(?:^| )(?:${words})(?: |$)`)]);

export function knownChain(text: string | null): string | null {
  if (!text) return null;
  const key = fold(text);
  return chains.find(([, pattern]) => pattern.test(key))?.[0] ?? null;
}

/** Company forms and shop numbers at the end of a name. */
const legal = /[\s,]+(?:sp(?:\.|ó[łl]ka)?\s*(?:z\s*o\.?\s*o\.?|jawna|komandytowa|akcyjna|k\.?|j\.?)|s\.?\s?a\.?|s\.?\s?c\.?|nr\s*\d+|\d+)[\s.,]*$/iu;

/** A shop that is no known chain, as people would write it: "PIEKARNIA U ANI SP. Z O.O." → "Piekarnia U Ani". */
function tidy(text: string): string | null {
  let name = text.normalize("NFC").replace(/\s+/g, " ").trim();
  for (let previous = ""; previous !== name && legal.test(name);) {
    previous = name;
    name = name.replace(legal, "").trim();
  }
  if (!/\p{L}/u.test(name)) return null;
  if (name === name.toLocaleUpperCase("pl-PL")) {
    name = name.toLocaleLowerCase("pl-PL").replace(/(^|[\s\-„"(])(\p{L})/gu, (_, start: string, letter: string) => start + letter.toLocaleUpperCase("pl-PL"));
  }
  return [...name].slice(0, shopNameMax).join("").trim();
}

/** The key of a shop's name for corrections. */
export const shopKey = (name: string) => fold(name) || itemNameKey(name);

export type ReceiptShop = { title: string; seller: string | null; shop: string | null };

/**
 * The shop the app works out for a receipt, before the household's corrections. The expense's title comes first, because
 * the person may have changed it: a chain in the title, then a chain in the seller, then the title in their own words.
 * Without either the shop is not known.
 */
export function guessShop({ title, seller }: Omit<ReceiptShop, "shop">): string | null {
  const own = shopKey(title) === shopKey(defaultShoppingTitle) ? null : title;
  return knownChain(own) ?? knownChain(seller) ?? (own && tidy(own)) ?? (seller && tidy(seller)) ?? null;
}

/** With the household's corrections: one set for this receipt, then the shop's name for all of them. */
export function resolveShop(receipt: ReceiptShop, corrections: ReadonlyMap<string, string>): string | null {
  if (receipt.shop) return receipt.shop;
  const guess = guessShop(receipt);
  return guess && (corrections.get(shopKey(guess)) ?? guess);
}
