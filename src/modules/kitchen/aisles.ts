/**
 * Which shop aisle an item belongs to, guessed from its name. Good enough to sort a list the way a Polish
 * supermarket is laid out; the person can always move an item by hand.
 */
import { itemNameKey } from "./merge";
import type { AisleId } from "./vocabulary";

/**
 * Word stems per aisle, written without diacritics. A stem matches the start of any word in the name
 * ("mlek" → "mleko", "mleka"); a stem with a space matches that phrase. A match in an earlier word wins, then the
 * longer stem: "serwetki" (chemia) beats "ser" (nabiał), "sok pomarańczowy" is a drink. Any frozen stem wins outright.
 * To extend: add a stem to the right aisle, using the shortest prefix that does not catch other words.
 */
export const aisleStems: Record<Exclude<AisleId, "inne">, readonly string[]> = {
  "warzywa-owoce": [
    "pomidor", "ogor", "cebul", "czosn", "ziemniak", "ziemniacz", "jablk", "jablek", "banan", "salat", "pietrusz", "marchew", "marchw",
    "papryk", "cukini", "baklazan", "kapust", "brokul", "kalafior", "por ", "pory", "seler", "burak", "rzodkiew", "szpinak", "rukol",
    "koperek", "koper", "szczypior", "natk", "pieczark", "grzyb", "cytryn", "limonk", "pomarancz", "mandaryn", "gruszk", "gruszek",
    "sliwk", "sliwek", "truskaw", "malin", "borowk", "jagod", "winogron", "awokado", "imbir", "dyni", "dynia", "fasolka szparagowa",
    "szparag", "kiwi", "ananas", "arbuz", "melon", "brzoskwin", "morel", "wisni", "czeresn", "groszek cukrowy", "kalarep", "rabarbar",
  ],
  pieczywo: ["chleb", "bulk", "bulecz", "bulek", "bagiet", "rogal", "chalk", "tortill", "pita", "grzank", "pieczyw", "drozdzowk", "paczk"],
  nabial: [
    "mlek", "mleka", "mlecz", "jogurt", "ser", "twarog", "maslo", "masla", "smietan", "jajk", "jaj", "kefir", "maslank", "mozzarell",
    "parmezan", "feta", "fety", "mascarpone", "ricott", "budyn", "margaryn",
  ],
  "mieso-ryby": [
    "kurczak", "kurczecia", "kurze", "piers z kurczaka", "udk", "skrzydel", "schab", "karkowk", "boczek", "boczku", "mieso", "miesa",
    "mielone", "wolowin", "wieprzowin", "indyk", "indycz", "losos", "ryb", "dorsz", "tunczyk", "makrel", "sledz", "krewetk", "szynk",
    "kielbas", "parowk", "salam", "poledwic", "watrobk", "kabanos", "pasztet",
  ],
  suche: [
    "mak", "maka", "maki", "cukier", "cukru", "ryz", "makaron", "kasz", "olej", "oliw", "sol", "pieprz", "przypraw", "konserw", "platki",
    "musli", "kakao", "czekolad", "drozdz", "proszek do pieczenia", "soda oczyszczona", "ocet", "octu", "miod", "dzem", "ketchup",
    "musztard", "majonez", "sos", "bulion", "kostk rosol", "fasol", "ciecierzyc", "soczewic", "groch", "orzech", "migdal", "rodzynk",
    "slonecznik", "pestk", "bulka tarta", "bulki tartej", "przecier", "koncentrat", "passat", "papryka slodka", "papryka ostra",
    "oregano", "bazylia suszona", "cynamon", "kminek", "kurkum", "curry", "wanili", "ziele angielskie", "lisc laurowy", "liscie laurowe",
    "chrupk", "paluszk", "krakers", "herbatnik", "ciastk",
  ],
  mrozonki: ["mrozon", "lody", "lodow", "pierogi mrozone", "frytki"],
  napoje: ["woda", "wody", "wode", "sok", "soku", "kawa", "kawy", "kawe", "herbat", "piwo", "piwa", "wino", "wina", "napoj", "lemoniad", "cola", "coli", "syrop"],
  chemia: [
    "papier toaletowy", "papieru toaletowego", "recznik papierow", "reczniki papierowe", "plyn", "proszek", "kapsulk", "gabk", "gabek", "worki",
    "workow", "szampon", "mydl", "pasta do zebow", "szczoteczk", "dezodorant", "zmywak", "tabletki do zmywarki", "domestos", "odplamiacz",
    "plukan", "serwetk", "chusteczk", "folia", "folii", "pieluch", "patyczk", "wacik",
  ],
};

const entries = (Object.entries(aisleStems) as [AisleId, readonly string[]][])
  .flatMap(([aisle, stems]) => stems.map((stem) => ({ aisle, stem: stem.trim(), phrase: stem.trim().includes(" ") || stem.endsWith(" ") })));

/**
 * The aisle for an item name, `"inne"` when nothing matches. Compares lowercase without diacritics.
 * A stem ending with a space in the list ("por ") must be the whole word, so "por" does not catch "porcja".
 */
export function guessAisle(name: string): AisleId {
  const key = ` ${itemNameKey(name).replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
  let best: { aisle: AisleId; score: number } | undefined;
  for (const { aisle, stem, phrase } of entries) {
    const wholeWord = phrase && !stem.includes(" ");
    const at = key.indexOf(wholeWord ? ` ${stem} ` : ` ${stem}`);
    if (at < 0) continue;
    // Polish names lead with the noun ("sok pomarańczowy", "ser żółty"), so an earlier word beats a longer stem
    // later on. Frozen beats everything: "mrożona fasolka szparagowa" is in the freezer, not by the vegetables.
    const word = key.slice(0, at).split(" ").length - 1;
    const score = (aisle === "mrozonki" ? 10_000 : 0) - word * 100 + stem.length;
    if (!best || score > best.score) best = { aisle, score };
  }
  return best?.aisle ?? "inne";
}
