/**
 * Words the rules of "Dodaj cokolwiek" know. Everything is compared folded: lowercase, without Polish letters, because
 * people type "zadzwonic do lekarza". Pure.
 */
import { categoryCodes, type CategoryCode } from "../budget/plan";
import { guessAisle } from "../kitchen/aisles";

/** Lowercase without diacritics, one character for one, so a place found in the folded text is the same place in the original. */
export function fold(text: string): string {
  return Array.from({ length: text.length }, (_, index) => {
    const char = text[index];
    const lower = char.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace("ł", "l");
    return lower.length === 1 ? lower : char;
  }).join("");
}

/** A place already read: a day, an hour, a repeat. */
export const readMark = "\u0001";
/** A number that belongs to something else (an amount of money, "2 kg", "3,2%"), so it is never read as an hour. */
export const numberMark = "\u0002";

/** One written entry while it is being read: `key` is the folded text with the parts already read covered. */
export class Piece {
  key: string;
  private readonly cut: [number, number][] = [];

  constructor(readonly raw: string) {
    this.key = fold(raw);
  }

  private cover(start: number, end: number, mark: string) {
    this.key = this.key.slice(0, start) + mark.repeat(end - start) + this.key.slice(end);
  }

  /** Finds, covers and leaves out of the text. `accept` may refuse what the pattern alone cannot tell. */
  take(pattern: RegExp, accept: (match: RegExpExecArray) => boolean = () => true): RegExpExecArray | null {
    const match = pattern.exec(this.key);
    if (!match || match[0].length === 0 || !accept(match)) return null;
    this.remove(match.index, match.index + match[0].length);
    return match;
  }

  remove(start: number, end: number) {
    this.cover(start, end, readMark);
    this.cut.push([start, end]);
  }

  /** Covers without leaving it out of the text. */
  hide(pattern: RegExp) {
    this.key = this.key.replace(pattern, (found) => numberMark.repeat(found.length));
  }

  /** What is left of the original text. */
  text(): string {
    let result = "";
    for (let index = 0; index < this.raw.length; index += 1) {
      result += this.cut.some(([start, end]) => index >= start && index < end) ? "\n" : this.raw[index];
    }
    return result.replace(/\n+/g, " ").replace(/\s+([,.;:!?])/g, "$1").replace(/\s+/g, " ")
      .replace(/^[\s,.;:–—-]+|[\s,;:–—-]+$/g, "").replace(/(?<!(?:^|[^\p{L}])\p{L}{1,3})\.$/u, "")
      // "spotkanie w <piątek>": a preposition left alone at the end belonged to what was read.
      .replace(/(?:\s+(?:w|we|o|na|do|od|dnia|godz\.?|i|a))+$/i, "").replace(/^(?:i|oraz)\s+/i, "").trim();
  }

  words(): string[] {
    return fold(this.text()).split(/[^a-z0-9]+/).filter(Boolean);
  }
}

const numbers: Record<string, number> = {
  jeden: 1, jedna: 1, dwa: 2, dwie: 2, trzy: 3, cztery: 4, piec: 5, szesc: 6, siedem: 7, osiem: 8, dziewiec: 9, dziesiec: 10,
  dwanascie: 12, pietnascie: 15, dwadziescia: 20, drugi: 2, druga: 2, drugie: 2, trzeci: 3, trzecia: 3, czwarty: 4,
};
export const numberWord = `\\d{1,3}|${Object.keys(numbers).join("|")}`;
export const numberOf = (word: string | undefined, fallback = 1) => word === undefined ? fallback : numbers[word] ?? Number(word);

const startsWithAny = (word: string, stems: readonly string[]) => stems.some((stem) => word.startsWith(stem));

/** Nouns ending like an infinitive. */
const notVerbs = new Set([
  "lisc", "kosc", "smierc", "lokiec", "paznokiec", "nac", "nic", "gosc", "ksiadz", "czesc", "wiadomosc", "milosc", "zolc", "chec", "piec",
  "rec", "szesc", "dziewiec", "dziesiec", "trzydziesci", "powiesc", "siec", "pamiec", "sosc", "ciec", "plec", "niedzwiedz", "nieobecnosc",
  "platnosc", "naleznosc", "odleglosc", "goraczosc", "przyszlosc",
]);
/** Infinitives and orders written without Polish letters, where the ending alone does not tell a verb from a noun. */
const verbStems = [
  "zadzwon", "odebra", "odbier", "podla", "podlej", "podlew", "zaplac", "oplac", "umyc", "umyj", "myc ", "posprzat", "sprzat", "wyniesc", "wynies", "wyrzuc",
  "wyslac", "wyslij", "wysla", "napisa", "napisz", "zrob", "oddac", "oddaj", "odda", "odwiez", "zawiez", "przywiez", "naprawi", "napraw", "wymieni", "wymien",
  "umowic", "umow", "sprawdzi", "sprawdz", "przygotow", "ugotow", "ugotuj", "upiec", "upiecz", "wypra", "wypier", "odkurz", "nakarm", "wyprowadz",
  "zapisa", "zapisz", "zarezerw", "zamow", "zalatw", "zlozy", "zloz", "podpis", "przelac", "przelej", "przelew ", "wyplac", "wplac", "odpis",
  "powiesi", "przykreci", "pomalow", "skosi", "kosi", "zgrab", "odsniez", "zatankow", "zatankuj", "naladow", "naladuj", "przeczyta",
  "nauczy", "pocwicz", "cwiczy", "pobiega", "pojsc", "pojechac", "jechac", "isc", "przyjsc", "wyjsc", "wrocic", "obejrz", "znalez", "poszuk",
  "zmieni", "zmien", "ustawi", "ustaw", "usunac", "usun", "skonczy", "dokonczy", "przynies", "zanies", "wziac", "wez", "zabra", "zabier",
  "kupi", "dokupi", "uzupeln", "wypelni", "wypeln", "pomoc ", "pomoz", "spakow", "spakuj", "rozpakow", "prasow", "wyprasow", "uprasow",
  "poprasow", "powiedzie", "zapyta", "spyta", "przypomn", "pamieta", "zapomn", "oplewi", "plewi", "posadzi", "posia", "wyjac", "wyjmij", "wlozy", "wloz",
  "wlacz", "wylacz", "zwrocic", "reklamow", "zareklamow", "wydrukow", "wydrukuj", "zeskanow", "wykapac", "kapac", "obciac", "ogoli", "wyczysci", "wyczysc", "wyszorow",
  "zmyc", "pozmywa", "zetrzec", "odmrozi", "rozmrozi", "dolac", "dolej", "doladow", "zglosi", "zglos", "zlozyc", "zdecydow", "wybra", "wybier", "dopilnow", "dopisa",
  "trzeba", "musze", "musimy", "powinn",
].map((stem) => stem.trim());

/**
 * An infinitive or an order: "zadzwonić", "zadzwon", "umyj". With "ć" the ending decides; without Polish letters only
 * known verbs count, because "koc" and "piec" end the same way.
 */
export function isVerb(raw: string): boolean {
  const word = fold(raw);
  if (notVerbs.has(word) || (isEventWord(word) && !word.endsWith("c"))) return false;
  if (raw.length > 2 && raw.toLowerCase().endsWith("ć")) return !/(?:o|y)ść$/i.test(raw) || startsWithAny(word, verbStems);
  // "kupiłem", "odebrała": done already.
  if (/^(?:kupion|zaplacon|oplacon)/.test(word) || /[aeiyuo]l(?:em|am|es|as|ismy|ysmy|iscie|a|o|i|y)?$/.test(word)) return false;
  return startsWithAny(word, verbStems) && !/^(?:zadzwonil|zaplacil|oplaty?|oplat|przelew(?:y|u|em|ow)?$|zamowieni|podpisany|odbior|naprawa|naprawy|wymiana|wymiany|umowa$|umowy$|umowe$|zmian[aey]$|ustawa)/.test(word);
}

const eventStems = [
  "dentyst", "stomatolog", "lekarz", "lekark", "ortodon", "okulist", "pediatr", "kardiolog", "dermatolog", "ginekolog", "ortoped", "psycholog",
  "psychiatr", "terapi", "fizjoterap", "rehabilit", "laryngolog", "neurolog", "alergolog", "logoped", "weterynarz", "fryzjer", "kosmetyczk", "manicure",
  "masaz", "wizyt", "spotkani", "zebrani", "wywiadowk", "urodzin", "imienin", "rocznic", "slub", "wesel", "chrzcin", "komuni", "pogrzeb",
  "koncert", "teatr", "mecz", "trening", "basen", "silowni", "joga", "jogi", "lekcj", "korepetycj", "angielski", "zajeci", "egzamin", "sprawdzian",
  "kartkowk", "klasowk", "szczepieni", "badani", "samolot", "pociag", "wyjazd", "wycieczk", "wakacj", "urlop", "ferie", "delegacj",
  "konferencj", "szkoleni", "webinar", "randk", "imprez", "kolacj", "obiad", "lunch", "grill", "wigili", "sylwest", "pilates", "zumb", "logoped", "ortoptyst", "rezonans", "maraton", "turniej", "przedstawieni", "jaselk",
  "narad", "telekonferencj", "przeglad", "dyzur", "warsztat", "wystaw", "festyn", "polkoloni", "koloni",
];
const eventWords = new Set(["kino", "kina", "lot", "bal", "call", "meeting", "kurs", "msza", "usg", "rtg", "rezonans", "autobus", "spektakl", "wf"]);
export const isEventWord = (word: string) => eventWords.has(word) || startsWithAny(word, eventStems);

/** Names that begin like a product of the shopping list but are not one ("paczka", "kaszel", "serwis"). */
const notProducts = /^(?:serw|seri|paczk|makij|solar|winiet|sosn|kaszel|kaszl|mleczak|kawalerk|kawal|sercow|serc|maka?luch|wodoci|wodomierz|wodno|jajeczkow|malar|sokol|rybak|chlebak|solidarn|maklow|mami|mama|makiet|woda w|worki pod|porzadk|porada|pora |folder)/;

/** A thing one buys for the kitchen or the bathroom, known by its first word. */
export function isProduct(name: string): boolean {
  const key = fold(name).trim();
  // "pączki" are pastry, "paczki" are parcels; written without Polish letters nobody can tell.
  if (/^paczk/.test(key)) return /^pączk/i.test(name.trim());
  return !notProducts.test(key) && guessAisle(key.split(/\s+/).slice(0, 2).join(" ")) !== "inne" && guessAisle(key.split(/\s+/)[0]) !== "inne";
}

const nominatives: Record<string, string> = {
  malin: "maliny", truskawek: "truskawki", borowek: "borówki", wisni: "wiśnie", czeresni: "czereśnie", sliwek: "śliwki", gruszek: "gruszki",
  pieczarek: "pieczarki", kajzerek: "kajzerki", rzodkiewek: "rzodkiewki", twarogu: "twaróg", kefiru: "kefir", boczku: "boczek", kurczaka: "kurczak",
  kaszy: "kasza", soli: "sól", miodu: "miód", winogron: "winogrona", pomaranczy: "pomarańcze", mandarynek: "mandarynki", kielbasy: "kiełbasa",
  mleka: "mleko", jajek: "jajka", jaj: "jajka", chleba: "chleb", masla: "masło", maki: "mąka", cukru: "cukier", ryzu: "ryż", sera: "ser",
  wody: "woda", ziemniakow: "ziemniaki", pomidorow: "pomidory", jablek: "jabłka", bananow: "banany", bulek: "bułki", cebuli: "cebula",
  smietany: "śmietana", jogurtow: "jogurty", kawy: "kawa", herbaty: "herbata", soku: "sok", miesa: "mięso", cytryn: "cytryny",
  ogorkow: "ogórki", makaronu: "makaron", oleju: "olej", szynki: "szynka", ziemniaczkow: "ziemniaki", marchewek: "marchewki", papryk: "papryki",
};

/**
 * The name for a list: "wodę" → "woda", "białą czekoladę" → "biała czekolada", "2 l mleka" → "mleko". Only endings that
 * cannot mean anything else, and a few common words after an amount; everything else stays as written.
 */
export function listName(name: string, counted: boolean): string {
  const [first, ...rest] = name.split(" ");
  const known = counted && rest.every((word) => /^[\d,.%]+$/.test(word)) ? nominatives[fold(first)] : undefined;
  if (known) return [known, ...rest].join(" ");
  if (!/\p{L}ę(?!\p{L})/u.test(name) || /(?:^|\s)(?:imię|się|zwierzę|cielę|prosię|jagnię)(?:\s|$)/iu.test(name)) return name;
  // "zeszyt w kratkę", "bułki z szynką": what follows a preposition is already as it should be.
  const [thing] = name.split(/\s(?=(?:w|we|na|do|dla|z|ze|od|bez|pod|po|przez)\s)/iu);
  return thing.replace(/(\p{L}{2,})ę(?!\p{L})/gu, "$1a").replace(/(\p{L}{2,})ą(?!\p{L})/gu, "$1a") + name.slice(thing.length);
}

/** A stem ending with a space is the whole word: "obi" is a shop, "obiad" is not. */
const categoryStems: Record<CategoryCode, readonly string[]> = {
  transport: [
    "paliw", "benzyn", "diesel", "tankow", "ropa ", "ropy ", "rope ", "lpg ", "parking", "parkomat", "taxi", "taksow", "uber ", "ubera ", "uberem ", "bolt ", "autostrad", "winiet",
    "mechanik", "opony", "opon ", "myjni", "autobus", "pociag", "tramwaj", "metro ", "samolot", "warsztat", "miesieczn", "orlen", "lotos", "bp ", "shell", "circle ",
    "moya ", "amic ", "avia ", "pkp ", "intercity", "polregio", "mpk ", "ztm ", "flixbus", "hulajnog",
  ],
  bills: [
    "prad ", "pradu ", "gaz ", "gazu ", "internet", "abonament", "netflix", "spotify", "hbo ", "disney", "rachun", "ogrzewani", "smieci ", "ubezpieczen", "polisa", "polise",
    "polisy", "energi", "tauron", "enea ", "energa", "pge ", "pgnig", "veolia", "orange ", "play ", "netia", "vectra", "upc ",
  ],
  housing: ["czynsz", "kredyt", "remont", "ikea", "ikei", "mebl", "castoram", "leroy", "obi ", "jysk", "bricomarche", "farba ", "farby ", "farbe ", "hydraulik", "elektryk", "wynajem"],
  food: [
    "biedronk", "lidl", "zabka ", "zabce ", "zabki ", "zabke ", "auchan", "kaufland", "carrefour", "netto ", "aldi ", "dino ", "stokrotk", "lewiatan", "polomarket", "spar ", "intermarche",
    "makro ", "selgros", "delikates", "frisco", "spozywcz", "jedzeni", "piekarni", "cukierni", "obiad", "kolacj", "sniadani", "lunch", "restauracj", "pizz", "kebab", "sushi",
    "lody ", "lodow", "warzywniak", "miesny ", "kawa ", "kawy ", "kawe ", "kawiarni", "mcdonald", "kfc ", "starbucks", "pyszne", "glovo", "wolt ", "bulk",
  ],
  other: [
    "kino ", "kina ", "kinie ", "teatr", "koncert", "mecz ", "meczu ", "muzeum", "zoo ", "basen", "aquapark", "silowni", "karnet", "fryzjer", "dentyst", "lekarz", "aptek", "lekarstw", "pralni",
    "leki ", "lekow ", "ubran", "buty ", "butow ", "prezent", "kwiat", "ksiazk", "zabawk", "kosmety", "rossmann", "hebe ", "pepco", "action ", "decathlon", "empik", "smyk ",
    "ccc ", "reserved", "weterynarz", "wycieczk", "przedszkol", "szkol", "gazet", "karma ", "karme ", "zwirek", "korepetycj",
  ],
};
/** Words that fit more than one category: a phone bill or a new phone, water from a tap or a bottle. */
const openWords = /^(?:telefon\w*|wod[aeyo]\w*|bilet\w*|mieszkani\w*|kawalerk\w*|sprzet\w*)$/;

/**
 * The budget category the words point to; `null` when nothing does. `sure`: they point to one only. "bilet" alone says
 * nothing: a bus or a cinema.
 */
export function guessCategory(text: string): { code: CategoryCode; sure: boolean } | null {
  const words = fold(text).split(/[^a-z0-9]+/).filter(Boolean);
  const found = new Set(words.flatMap((word) => {
    const code = categoryCodes.find((category) => categoryStems[category].some((stem) => `${word} `.startsWith(stem)));
    return code ? [code] : [];
  }));
  const [first] = found;
  if (first) return { code: first, sure: found.size === 1 };
  if (words.some((word) => openWords.test(word))) return words.some((word) => /^(?:telefon|wod)/.test(word)) ? { code: "bills", sure: false } : null;
  if (!isProduct(text)) return null;
  return { code: guessAisle(text) === "chemia" ? "other" : "food", sure: true };
}

export const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase("pl-PL") + text.slice(1);
