/**
 * "Dodaj cokolwiek" without AI: splits a sentence into entries and reads each one. Runs on the device, at once and
 * without a connection. Better an honest "sprawdź" (and `ask`, for the model) than a wrong guess: what the rules do not
 * recognise becomes a task with the words as written. Pure.
 */
import { parseIngredientLine } from "../kitchen/ingredients";
import { countedInPackages } from "../kitchen/amounts";
import { tidy } from "../kitchen/merge";
import { readable } from "../kitchen/units";
import { readPackage } from "../pantry/package";
import type { PantryLocation } from "../pantry/vocabulary";
import { peopleNamed } from "./people";
import { capitalize, fold, guessCategory, isEventWord, isProduct, isVerb, listName, numberOf, Piece } from "./polish";
import { captureMaxEntries, emptyProposal, needsHousehold, type CaptureContext, type CaptureField, type CaptureReading, type Proposal } from "./types";
import { readWhen, type When } from "./when";

const shoppingStart = /^\s*(?:(?:trzeba|musze|musimy|prosze|pamietaj zeby|nie zapomnij)\s+)?(?:kup|kupic|kpuic|kpu|kupi[ec]|kupcie|kupmy|dokup|dokupic|do kupienia|(?:dopisz|dodaj|dorzuc)\s+do\s+(?:listy(?:\s+zakupow)?|zakupow)|(?:na\s+)?(?:lista|liste)\s+zakupow|(?:na\s+)?zakupy(?=\s*[:–-]))\b\s*[:–-]?\s*/;
const runOut = /^\s*(?:skonczyl[aoy]?\s+sie|konczy\s+sie|koncza\s+sie|brakuje|nie\s+ma\s+juz|potrzebujemy|potrzebne)\s+/;
const pantryStart = /^\s*(?:(?:dodaj|dopisz|wpisz)\s+)?(?:do\s+zapasow|zapasy|w\s+zapasach|do\s+spizarni|w\s+spizarni)\b\s*[:–-]?\s*|^\s*(?:mam|mamy|jest)\s+w\s+domu\s+/;
const places: [RegExp, PantryLocation][] = [
  [/\b(?:do|w)\s+lodow(?:ki|ce)\b\s*:?/, "lodowka"], [/\b(?:do|w)\s+zamrazar(?:ki|ce|ka)\b\s*:?/, "zamrazarka"], [/\b(?:do|w)\s+szaf(?:ki|ce)\b\s*:?/, "szafka"],
];
const pastPurchase = /^\s*(?:zaplacil\w*|zaplacon\w*|wydal\w*|kupil\w*|poszlo)\s+|^\s*(?:dal|przelal|wplacil)[ae]m\s+(?=[\s\u0001]*za\s)/;
const money = /(?<![\w,.])(\d{1,3}(?:[ \u00a0]\d{3})+|\d{1,7})(?:[.,](\d{1,2}))?\s*(?:zl|pln|zlotych|zlote|zloty|zeta|zlociszy)\b\.?(?:\s*(\d{1,2})\s*gr\b\.?)?/g;
/** Money that may still have to be sent: "przelew 300 zł". */
const owed = /\b(?:przelew|rachunek|faktura|rata|skladka|dlug|zaliczka)\b/;
/** Verbs of being somewhere, after a member's name. */
const stays = /^(?:pracuje|ma|jest|bedzie|wraca|wroci|jedzie|leci|idzie|spi|nocuje|wyjezdza|przyjezdza|przyjedzie|choruje|chory|chora)$/;
/** Money lent, given or moved: not the household's expense, or not surely one. "dałam 40 zł za korepetycje" is one. */
const moved = /\b(?:pozycz\w*|przelal\w*|dal[ae]m|dalismy|wplacil\w*|zrzutk\w*|odlozyl\w*|kieszonkow\w*)\b/;
/** A payment that comes back: one expense is only its first one. */
const everyTime = /\b(?:miesiecznie|rocznie|tygodniowo|kwartalnie)\b/;
/** Money that comes in is not an expense. */
const income = /\b(?:zwrot\w*|dostal\w*|wyplat\w*|premi\w*|wplyn\w*|zarobil\w*|sprzedal\w*|oddal\w*)\b/;
/** Sums the rules do not count: "2 tysiące", "stówa". */
const spokenMoney = /\b(?:\d+\s*tys\b|tysiac\w*|stow\w*|dych\w*|\d+\s*k\s+zl)\b/;
const measures = /(?<![\w])\d+(?:[.,]\d+)?\s*(?:%|(?:kg|g|gr|gram\w*|dag|dkg|deko|l|ml|litr\w*|szt|sztuk\w*|opak\w*|op|kilo\w*|km|metr\w*|m|cm|mm|osob\w*|osoby|paczk\w*|paczek|x|razy)\b\.?)/g;
const joiners = /^(?:(?:a|i|oraz|no|ej|hej|potem|nastepnie|jeszcze|tez|do tego|aha|plus|a potem|i potem)\s+)+(?=\S)/;
/** A clause that belongs to the words before the comma: "zadzwonić, jak wróci". */
const clause = /^(?:jak|ze|zeby|bo|gdy|kiedy|ktor\w*|wiec|ale|jesli|czyli|albo|lub|dopoki|zanim)\b/;

/** `marks`: what splitting the sentence had to guess. `private`: said to be only for its author. */
type Entry = { raw: string; clause?: boolean; marks?: CaptureField[]; private?: boolean };
type Following = "shopping" | "pantry" | null;
type Read = { proposals: Proposal[]; ask: boolean; following: Following; when: When | null };

/** Sentences, lines and commas; a comma inside a number ("3,2%", "45,50 zł") splits nothing. */
function split(text: string): Entry[] {
  const parts = text.normalize("NFC").split(/\r?\n|;|(?<!\d),|,(?!\d)|(?<=\p{L}{4,}|\d)[.!?]+\s+(?=\p{Lu})|[!?]+(?:\s|$)/u);
  // "1. mleko" in a list of lines is numbering; alone, "25. zapłacić podatek" is a day.
  const numbered = /\n/.test(text.trim());
  const entries: Entry[] = [];
  for (const part of parts) {
    const line = part.replace(/^\s*(?:[-–—•*·]|\[\s?\])\s+/, "").replace(numbered ? /^\s*\d+[.)]\s+(?=\p{L})/u : /^\s*\d+\)\s+(?=\p{L})/u, "").trim();
    const start = joiners.exec(fold(line))?.[0].length ?? 0;
    const raw = line.slice(start).trim().replace(/^(\d+)\s*[x×]\s+(?=\p{L})/iu, "$1 ");
    if (!/[\p{L}\p{N}]/u.test(raw)) continue;
    if (clause.test(fold(raw)) && entries.length > 0) {
      const last = entries[entries.length - 1];
      entries[entries.length - 1] = { raw: `${last.raw}, ${raw}`, clause: true };
    } else entries.push({ raw });
  }
  return entries.flatMap((entry) => splitActions(entry));
}

const conjunction = /\s+(?:i|oraz|a|a potem|i potem|potem|i jeszcze|a także)\s+(?=\S)/giu;

const hasMoney = (text: string) => fold(text).search(money) >= 0;
const anyDay = { today: "2027-01-06", now: "10:00" };

/** What a side of "i" says: when, and what is left without it. */
function side(text: string) {
  const piece = prepare(text);
  const when = readWhen(piece, anyDay);
  return { text: piece.text(), timed: when.dayGiven || when.time !== null, dayGiven: when.dayGiven };
}

/**
 * Where "i" joins two things: "kup mleko i zadzwoń do mamy", "weterynarz jutro 16:15 i kup karmę", "basen 25 zł i lody 18 zł",
 * "dentysta jutro i fryzjer w piątek". "jutro zadzwonić do mamy i odebrać paczkę" stays one: the day may be of both.
 */
function splitActions(entry: Entry): Entry[] {
  if (entry.clause) return [entry];
  for (const match of entry.raw.matchAll(conjunction)) {
    const [left, right] = [entry.raw.slice(0, match.index), entry.raw.slice(match.index + match[0].length)];
    const words = (side: string) => side.trim().split(/\s+/);
    const marks = entry.marks;
    // A day on one side may be of both: the side without it says so.
    const [leftDay, rightDay] = [side(left).dayGiven, side(right).dayGiven];
    const doubt = (own: boolean, other: boolean): CaptureField[] | undefined => !own && other ? [...marks ?? [], "day"] : marks;
    if (hasMoney(left) && hasMoney(right) && !startsWithVerb(left)) {
      return [{ raw: left, marks: doubt(leftDay, rightDay) }, ...splitActions({ raw: right, marks: doubt(rightDay, leftDay) })];
    }
    if (words(right).length < 2) continue;
    if (startsWithVerb(right)) {
      const { text, timed } = side(left);
      const buys = shoppingStart.test(fold(right));
      if (startsWithVerb(left) ? words(left).length < 2 : !timed || text === "" || (startsWithVerb(text) && !buys)) continue;
      return [{ raw: left, marks: doubt(leftDay, rightDay) }, ...splitActions({ raw: right, marks: doubt(rightDay, leftDay) })];
    }
    const [first, second] = [side(left), side(right)];
    if (first.timed && second.timed && first.text !== "" && second.text !== "" && !/^(?:od|do)\s/.test(fold(right))) {
      return [{ raw: left, marks }, ...splitActions({ raw: right, marks })];
    }
  }
  return [entry];
}

const onlyForMe = "(?:prywatn(?:ie|e|y|a)|tylko\\s+dla\\s+mnie)";
/** "zadzwonić do Ani, prywatnie": about the entry before it; at the front about all of them, like "prywatne: …". */
const privateAlone = new RegExp(`^\\s*\\(?\\s*${onlyForMe}\\s*\\)?\\s*[.!:]*\\s*$`);
const privateHeading = new RegExp(`^\\s*${onlyForMe}\\s*(?::|[–-]\\s)\\s*(?=\\S)`);
/** Without a sign only the adverb, anywhere: "prywatna wizyta" and "lekcje prywatne" are names of things. */
const privateInside = new RegExp(`(?:^|\\s)(?:(?:prywatnie|tylko\\s+dla\\s+mnie)(?=[\\s.!]|$)|\\(\\s*${onlyForMe}\\s*\\)|[–-]\\s*${onlyForMe}\\s*[.!]*$)`);

/** Takes the words about privacy out of the entries and marks the ones they are about. */
function markPrivate(entries: Entry[]): Entry[] {
  const result: Entry[] = [];
  let all = false;
  for (const entry of entries) {
    const key = fold(entry.raw);
    const last = result.at(-1);
    if (privateAlone.test(key)) {
      if (last) last.private = true;
      else all = true;
      continue;
    }
    const heading = privateHeading.test(key);
    all ||= heading;
    const found = (heading ? privateHeading : privateInside).exec(key);
    const raw = found ? `${entry.raw.slice(0, found.index)} ${entry.raw.slice(found.index + found[0].length).trim()}`.trim() : entry.raw;
    result.push({ ...entry, raw, private: all || found !== null });
  }
  // Nothing but the words themselves: an entry with them, as anything the rules do not know.
  return result.length > 0 ? result : entries;
}

const startsWithVerb = (text: string) => shoppingStart.test(fold(text)) || isVerb(text.trim().split(/\s+/)[0] ?? "");

/** An entry that says only when ("jutro", "o 17") belongs to its neighbour. */
function joinTimes(entries: Entry[], context: CaptureContext): Entry[] {
  const onlyWhen = entries.map(({ raw }) => {
    const piece = prepare(raw);
    const when = readWhen(piece, context);
    return { bare: piece.text() === "" && (when.dayGiven || when.time !== null || when.repeat !== null), when };
  });
  const result: (Entry & { when: When })[] = [];
  let waiting = "";
  // "jutro prywatnie" says it about the entry the day goes to.
  let waitingPrivate = false;
  entries.forEach((entry, index) => {
    const { bare, when } = onlyWhen[index];
    const last = result.at(-1);
    const free = last && !((when.dayGiven && last.when.dayGiven) || (when.time !== null && last.when.time !== null));
    if (bare && free && !waiting) {
      last.raw = `${last.raw} ${entry.raw}`;
      last.when = readWhen(prepare(last.raw), context);
      last.private ||= entry.private;
    } else if (bare) {
      waiting = `${waiting} ${entry.raw}`.trim();
      waitingPrivate ||= entry.private === true;
    } else {
      result.push({ ...entry, raw: `${waiting} ${entry.raw}`.trim(), when, private: waitingPrivate || entry.private });
      waiting = "";
      waitingPrivate = false;
    }
  });
  if (waiting) result.push({ raw: waiting, when: onlyWhen[0].when, private: waitingPrivate });
  return result;
}

/** The entry with sums and measures covered, so "10.50 zł" is no day and "2 kg" no hour. */
function prepare(raw: string): Piece {
  const piece = new Piece(raw);
  piece.hide(money);
  piece.hide(measures);
  return piece;
}

const proposal = (values: Partial<Proposal>, unsure: Iterable<CaptureField> = []): Proposal => ({ ...emptyProposal, ...values, unsure: [...new Set(unsure)] });

/** One product with its amount, as the lists' own quick add reads it. */
function product(kind: "shopping" | "pantry", text: string, unsure: CaptureField[] = []): Proposal {
  const packed = readPackage(text);
  const counted = (packed?.line ?? text).replace(/^(dwa|dwie|dwoje|trzy|cztery|pięć|sześć|siedem|osiem|dziewięć|dziesięć)\s+(?=\p{L})/iu, (_, word: string) => `${numberOf(fold(word), 2)} `)
    // "3 paczki makaronu" is three packs of it.
    .replace(/^(\d+)\s+(?:paczk[iaę]|paczek)\s+(?=\p{L})/iu, "$1 opak ").replace(/\s(\d+)\s+(?:paczk[iaę]|paczek)$/iu, " $1 opak");
  const item = parseIngredientLine(counted.replace(/^pół(?:tor(a|ej))?\s+(?=\p{L})/iu, (_, more?: string) => more ? "1,5 " : "0,5 "));
  const name = item ? listName(item.note ? `${item.name} (${item.note})` : item.name, item.quantity !== null) : text;
  const [quantity, unit] = [item?.quantity ?? null, item?.unit ?? null];
  if (!packed) return proposal({ kind, text: name, quantity, unit }, unsure);
  // "1 kg po 500 g" already says how much in another way.
  if (!countedInPackages(unit)) return proposal({ kind, text: name, quantity, unit }, [...unsure, "quantity"]);
  const { size } = packed;
  // The shopping list knows no package sizes, so "mleko 2x1 l" is two litres to buy.
  if (kind === "shopping") return proposal({ kind, text: name, ...readable(tidy((quantity ?? 1) * size.quantity), size.unit) }, unsure);
  // "ryż 2 po 500 g" are packages, though nobody said the word.
  return proposal({ kind, text: name, quantity, unit: unit ?? "opak", packageQuantity: size.quantity, packageUnit: size.unit }, unsure);
}

/** "mleko i chleb" → two products; "bułki z serem i szynką" stays one and is marked. */
function products(kind: "shopping" | "pantry", text: string): { proposals: Proposal[]; ask: boolean } {
  if (/\s(?:albo|lub)\s/.test(fold(text))) return { proposals: [product(kind, text, ["text"])], ask: true };
  const parts = text.split(/\s+(?:i|oraz|plus)\s+|\s+\+\s+/iu).map((part) => part.trim()).filter(Boolean);
  // "bułki z serem i szynką" is one thing, "lek na kaszel i termometr" two, probably.
  if (parts.length > 1 && /\s(?:na|do|dla|od|bez)\s/.test(fold(parts.slice(0, -1).join(" "))) && !/\sze?\s/.test(fold(text))) {
    return { proposals: parts.map((part) => product(kind, part, ["text"])), ask: true };
  }
  const attached = parts.length > 1 && (/\s(?:z|ze|dla|do|na|od|bez)\s/.test(fold(parts.slice(0, -1).join(" ")))
    || parts.slice(1).some((part) => !/[\s\d]/.test(part) && !isProduct(part) && /(?:y|i|a|e)$/.test(fold(part)) && parts[0].includes(" ")));
  if (attached) return { proposals: [product(kind, text, ["text"])], ask: true };
  // "w aptece plaster", "coś na obiad": not a product's name.
  const strange = parts.filter((part) => /^(?:w|we|na|do|dla|cos|jakis\w*|to|ten)\s/.test(`${fold(part)} `) || (readPackage(part)?.line ?? part).split(/\s+/).length > 6
    // "karpia 1,5 kg na wigilię": an amount left inside the name.
    || /\d\s*(?:kg|g|dag|dkg|l|ml|szt)\b/.test(fold(product(kind, part).text))
    // "kupić zapasową": of what?
    || (!part.includes(" ") && !isProduct(part) && /(?:ą|^nowe|^nowy|^inne|^drugie|^drugi)$/i.test(part)));
  return { proposals: parts.map((part) => product(kind, part, strange.includes(part) ? ["text"] : [])), ask: strange.length > 0 };
}

const timeFields = (when: When): CaptureField[] => [...when.unsure];

function task(text: string, when: When, values: Partial<Proposal> = {}, unsure: CaptureField[] = []): Proposal {
  // A task's hour needs a day: the coming one.
  // "muszę odebrać paczkę" is a task to pick it up.
  const words = text.replace(/^(?:muszę|musze|musimy|trzeba|pamiętaj,? żeby|nie zapomnij)\s+(?=\p{L}+[ćc]\s)/iu, "");
  // A task has one hour: the other end of "9-15" stays in its words.
  const until = when.endTime && when.day ? ` (do ${when.endTime})` : "";
  return proposal({ kind: "task", text: capitalize(words) + until, day: when.day, time: when.day ? when.time : null, repeat: when.repeat, ...values }, [...timeFields(when), ...unsure]);
}

/** The entry with its first sum taken out, so "dałam 40 zł za korepetycje" shows what the money was for. */
function prepareSum(entry: Entry, sum: RegExpExecArray): string {
  const piece = new Piece(entry.raw);
  piece.remove(sum.index, sum.index + sum[0].length);
  return piece.key;
}

/** An hour without a day means today, or tomorrow when it has passed; marked, because the text does not say so. */
function withDay(when: When, { today, now }: CaptureContext): When {
  if (when.day !== null || when.time === null) return when;
  const day = when.time > now ? today : readWhen(new Piece("jutro"), { today, now }).day;
  return { ...when, day, unsure: new Set([...when.unsure, "day" as const]) };
}

/** "Zapłacić 200 zł za prąd do piątku" is something to do; "45 zł paliwo" has been paid. */
function expense(entry: Entry, amounts: RegExpExecArray[], context: CaptureContext): Proposal {
  const [found] = amounts;
  const bare = new Piece(entry.raw);
  const lead = /\b(?:za|po)\s+$/.exec(fold(entry.raw.slice(0, found.index)))?.[0].length ?? 0;
  bare.remove(found.index - lead, found.index + found[0].length);
  bare.hide(measures);
  const when = readWhen(bare, context);
  bare.take(pastPurchase);
  const text = bare.text().replace(/^(?:rano|wieczorem|po południu|w nocy)\s+/i, "").replace(/^(?:za|na|-)\s+/i, "");
  const day = when.dayGiven ? when.pastDay : null;
  const unsure: CaptureField[] = [];
  if (text === "") unsure.push("text");
  // Money already spent on a day still to come is read wrong somewhere.
  if (when.dayGiven && (day === null || when.unsure.has("day") || when.day !== day)) unsure.push("day");
  const whole = found[1].replace(/[ \u00a0]/g, "");
  const cents = found[2]?.padEnd(2, "0") ?? found[3]?.padStart(2, "0");
  const category = guessCategory(text);
  if (!category?.sure) unsure.push("category");
  return proposal({
    kind: "expense", text: capitalize(/\s(?:za|na|o|w|u|dla|przez|pod)\s/.test(text) ? text : listName(text, false)), amount: cents ? `${whole},${cents}` : whole, category: category?.code ?? "other", day: day ?? context.today,
  }, unsure);
}

/**
 * One entry. When the model would be asked, something here is a guess, so without a model the card must say so: an entry
 * never goes unmarked where the rules left words out or chose one of a few meanings.
 */
function read(entry: Entry, following: Following, context: CaptureContext): Read {
  const result = readEntry(entry, following, context);
  const marks = new Set<CaptureField>(entry.marks);
  if (result.ask && !result.proposals.some(({ unsure }) => unsure.length > 0)) marks.add("text");
  return marks.size === 0 ? result
    : { ...result, proposals: result.proposals.map((one) => {
      // The lists have no days and no person.
      const own = one.kind === "shopping" || one.kind === "pantry" ? [...marks].filter((field) => field === "text") : marks;
      return { ...one, unsure: [...new Set<CaptureField>([...one.unsure, ...own])] };
    }) };
}

function readEntry(entry: Entry, following: Following, context: CaptureContext): Read {
  const answer = (proposals: Proposal[], ask = false, next: Following = null, when: When | null = null): Read => ({ proposals, ask, following: next, when });
  const key = fold(entry.raw);
  const amounts = [...key.matchAll(money)];
  const piece = prepare(entry.raw);
  const when = readWhen(piece, context);
  // "jutro rano wynieść śmieci": the part of the day stays, after what is to be done.
  const left = piece.text().replace(/^wieczór\s+(.+)$/iu, (all, rest: string) => when.repeat ? `${rest} wieczorem` : all).replace(/^(rano|wieczorem|po południu|po poludniu|przed południem|w nocy)\s+(.+)$/iu, (_, part: string, rest: string) => `${rest} ${part.toLowerCase()}`);
  const words = left.split(/\s+/).filter(Boolean);
  const plain = !when.dayGiven && when.time === null && when.repeat === null && !when.unclear;
  // A long sentence says more than one thing; the rules would read only the first.
  const long = words.length > 12 || entry.clause === true;
  const fallback = (unsure: CaptureField[] = ["kind"]) => answer([task(left || entry.raw.trim(), left ? when : { ...when, time: null }, {}, unsure)], true);

  // Only a day or an hour ("jutro"): read as one, and the words stay as the name to check.
  if (left === "") {
    const at = withDay(when, context);
    const unsure: CaptureField[] = ["kind", "text"];
    // A task has no end to keep "9-15" in.
    if (at.endTime) return answer([proposal({ kind: "event", text: capitalize(entry.raw.trim()), day: at.day, time: at.time, endTime: at.endTime, repeat: at.repeat }, [...timeFields(at), ...unsure])], true);
    return answer([task(entry.raw.trim(), at, {}, unsure)], true);
  }
  // "odwołane spotkanie 12.01", "w czwartek nie ma basenu": the opposite of an entry.
  if ((/^\s*nie\s/.test(key) && !runOut.test(key)) || /\b(?:odwolan\w*|przelozon\w*|anulowan\w*|nieczynn\w*)\b|\bnie\s+(?:ma|bedzie|odbedzie)\b(?!\s+juz)/.test(key)) return fallback();

  // The pantry: "do zapasów ryż 1 kg", "w zamrażarce 2 kg mięsa".
  const place = places.find(([pattern]) => pattern.test(key));
  const pantry = pantryStart.exec(fold(left));
  if (context.household && amounts.length === 0 && (pantry || following === "pantry" || (place && !words.some(isVerb) && !/\b(?:konczy|koncza|skonczyl\w*|brak\w*|brakuje)\b/.test(key)))) {
    const item = new Piece(left);
    if (pantry) item.remove(0, pantry[0].length);
    if (place) item.take(place[0]);
    item.take(/\b(?:mam|mamy|jest|sa)\b/);
    item.take(/\b(?:wazn\w*|termin\w*(?:\s+waznosci)?|data\s+waznosci)(?:\s+do)?\b/);
    const text = item.text();
    if (text === "") return answer([], false, "pantry");
    const { proposals, ask } = products("pantry", text);
    return answer(proposals.map((one) => ({
      ...one, location: place?.[1] ?? null, expiresOn: when.dayGiven ? when.day : null, quantity: one.quantity ?? 1,
      unsure: [...one.unsure, ...(one.quantity === null ? ["quantity" as const] : []), ...(when.unsure.has("day") ? ["expiresOn" as const] : [])],
    })), ask || when.time !== null || when.repeat !== null || long, "pantry");
  }

  // "kupione: ziemniaki, cebula" is at home already, probably.
  const bought = /^\s*kupion[aey]\s*[:–-]?\s*/.exec(fold(left));
  if (bought && plain && amounts.length === 0 && context.household) {
    const { proposals } = products("pantry", left.slice(bought[0].length));
    return answer(proposals.map((one) => ({ ...one, quantity: one.quantity ?? 1, unsure: [...one.unsure, "kind" as const, "quantity" as const] })), true, "pantry");
  }

  const buys = shoppingStart.exec(fold(left));
  if (buys && amounts.length === 0) {
    const rest = left.slice(buys[0].length).trim();
    // A shopping list has no days: with one it is something to do then.
    if (!plain) return answer([task(left, withDay(when, context), {}, when.repeat ? [] : ["kind"])], !when.repeat || when.unclear);
    if (!context.household) return answer([task(left, when)], long, "shopping");
    if (rest === "") return answer([], false, "shopping");
    const { proposals, ask } = products("shopping", rest);
    return answer(proposals, ask || long, "shopping");
  }
  const out = runOut.exec(fold(left));
  if (out && plain && amounts.length === 0 && context.household) {
    const { proposals } = products("shopping", left.slice(out[0].length));
    return answer(proposals.map((one) => ({ ...one, text: listName(one.text, true), unsure: [...one.unsure, "kind" as const] })), false, "shopping");
  }

  const verb = isVerb(words[0] ?? "") || (words.length > 1 && /^(?:nie|juz|prosze|niech|by|zeby|dzis|trzeba|musze|musimy|mam|mamy)$/.test(fold(words[0])) && isVerb(words[1]));
  const anyVerb = words.some(isVerb);

  if (amounts.length > 0) {
    if (verb || buys) return answer([task(left, when, {}, buys ? ["kind"] : [])], amounts.length > 1 || when.unclear || long || buys !== null);
    const spent = pastPurchase.test(prepareSum(entry, amounts[0]));
    if (!context.household || income.test(key) || (moved.test(key) && !spent)) return fallback();
    // "prąd 240 zł do 10 stycznia" has not been paid yet.
    if ((when.dayGiven && (when.pastDay === null || when.deadline)) || /\bdo\s+\d{1,2}\.?\s*$/.test(key)) return fallback();
    const one = expense(entry, amounts, context);
    const odd = amounts.length > 1 || anyVerb || when.time !== null || when.repeat !== null || when.unclear || one.unsure.includes("day") || one.text === "" || long || owed.test(fold(one.text)) || everyTime.test(key) || /\w{2}l(?:em|am|ismy|ysmy)\b/.test(fold(one.text)) || /\dx?\s*[x×*]\s*$/i.test(entry.raw.slice(0, amounts[0].index));
    return answer([odd ? { ...one, unsure: [...new Set<CaptureField>([...one.unsure, "kind"])] } : one], odd);
  }
  if (spokenMoney.test(key)) return fallback();

  // "Ania odbierze paczkę", "Ania: odebrać paczkę"; "zadzwonić do Ani" is about her, not for her.
  const [first = "", second = ""] = words;
  const named = context.household ? peopleNamed(first.replace(/[:,-]$/, ""), context.people) : [];
  const event = words.some((word) => fold(word).split(/[^a-z0-9]+/).some(isEventWord));
  if (named.length > 0 && words.length > 1 && !event && !/^(?:i|oraz|z|ma\s+urodziny)$/.test(fold(second))) {
    // "Ania: odebrać paczkę" is an order for her, "Ania odbierze paczkę" a sentence to keep.
    const order = first.endsWith(":") || (isVerb(second) && fold(second).endsWith("c"));
    const timed = withDay(when, context);
    return answer([task(order ? words.slice(1).join(" ") : left, timed, { personId: named[0].userId },
      // "Ania pracuje do 20" tells where she is, not what there is to do.
      [...(named.length > 1 ? ["person" as const] : []), ...(stays.test(fold(second)) ? ["kind" as const] : [])])],
      when.unclear || long || named.length > 1);
  }

  if (verb) {
    const timed = withDay(when, context);
    const more = splitsLater(left);
    return answer([task(left, timed)], when.unclear || long || more);
  }
  if (event && (when.dayGiven || when.time !== null || when.repeat !== null)) {
    const timed = withDay(when, context);
    if (timed.day !== null) {
      // A birthday comes back every year; the party on Saturday does not.
      const yearly = timed.dateGiven && timed.time === null && timed.repeat === null && /\b(?:urodzin|imienin|rocznic)/.test(fold(left));
      if (yearly) {
        timed.repeat = { frequency: "yearly", interval: 1, weekdays: null, monthlyMode: null, until: null, count: null };
        timed.unsure.add("repeat");
      }
      // "jutro kino 20 z Anią": the number may be the hour.
      const number = timed.time === null && /(?<![\d.,–-])(?:1?\d|2[0-3])(?![\d.,–-])(?!\s*(?:osob|osób|lat|dzieci|szt))/i.test(left);
      if (number) timed.unsure.add("time");
      return answer([proposal({ kind: "event", text: capitalize(left.replace(/^mam(?:y)?\s+/i, "")), day: timed.day, time: timed.time, endTime: timed.endTime, repeat: timed.repeat },
        // "przegląd auta do 28 lutego" has to be done by then; it does not happen on that day.
        [...timeFields(timed), ...(timed.deadline ? ["kind" as const] : [])])],
        when.unclear || long || anyVerb || timed.unsure.has("time") || timed.deadline);
    }
  }
  if (when.time !== null && when.timeSure && !anyVerb && when.repeat === null) {
    const timed = withDay(when, context);
    return answer([proposal({ kind: "event", text: capitalize(left), day: timed.day, time: timed.time, endTime: timed.endTime }, [...timeFields(timed), "kind"])], true);
  }
  // "codziennie o 21 leki": a thing to do every day; an event would be a visit.
  if (when.repeat?.frequency === "daily" && !anyVerb && !event && !when.unclear && !long) return answer([task(left, when)]);
  // "kup jogurty, 20 dag szynki i 1,5 kg jabłek": after "kup" the counted things go on the list too.
  if (following === "shopping" && plain && !anyVerb && !event && context.household && !long && (/\d/.test(left) || /\p{L}ę$/u.test(words[0]))) {
    const { proposals, ask } = products("shopping", left);
    return answer(proposals, ask, "shopping");
  }
  if (plain && !anyVerb && !event && context.household && words.length <= 5) {
    const social = /\sz\s+\p{Lu}/u.test(left);
    if (isProduct(product("shopping", left).text) && !social) {
      const { proposals, ask } = products("shopping", left);
      return answer(proposals, ask, "shopping");
    }
    if (following === "shopping" && words.length <= 3) {
      // "kup mleko, serwis pralki": a second thing to buy, or something else.
      const { proposals, ask } = products("shopping", left);
      const known = words.length === 1 || /\p{L}ę$/u.test(words[0]);
      return answer(proposals.map((one) => known ? one : { ...one, unsure: [...one.unsure, "kind" as const] }), ask, "shopping");
    }
  }
  if (!context.household && following === "shopping" && plain && !anyVerb && !event) return answer([task(left, when)], false, "shopping");
  return fallback();
}

/** "zadzwonić do mamy i odebrać paczkę" kept as one entry: another verb after "i" may be another thing to do. */
function splitsLater(text: string) {
  return [...text.matchAll(conjunction)].some((match) => startsWithVerb(text.slice(match.index + match[0].length)));
}

/** A private entry goes on no list of the household's, so without a sum "kup prezent" is a private task. A purchase is always everyone's to see. */
function readPrivate(entry: Entry, following: Following, context: CaptureContext): Read {
  const result = read(entry, following, { ...context, household: context.household && hasMoney(entry.raw) });
  return {
    ...result,
    proposals: result.proposals.map((one) => needsHousehold(one.kind) ? { ...one, unsure: [...new Set<CaptureField>([...one.unsure, "kind"])] } : { ...one, private: true }),
  };
}

/** Reads the text on the device. `ask` says that the model may do better; without it the proposals stand as they are. */
export function readCapture(text: string, context: CaptureContext): CaptureReading {
  const proposals: Proposal[] = [];
  let ask = false;
  // "sobota: pranie, prasowanie": the day at the front may be of everything after it.
  let headed = false;
  // "Olek: lekcje, spakować plecak": so may the name.
  let called = false;
  let following: Following = null;
  for (const entry of joinTimes(markPrivate(split(text)), context)) {
    const piece = prepare(entry.raw);
    const { dayGiven } = readWhen(piece, context);
    const result = (entry.private ? readPrivate : read)({
      ...entry, marks: [...entry.marks ?? [], ...(headed && !dayGiven ? ["day" as const] : []), ...(called ? ["person" as const] : [])],
    }, following, context);
    headed ||= /^\s*\u0001[\s\u0001]*:/.test(piece.key);
    const name = /^\s*(\p{L}+):\s/u.exec(entry.raw)?.[1];
    if (name && peopleNamed(name, context.people).length > 0) called = true;
    // Without a household "kup mleko, chleb i masło" is one private task, not three.
    if (!context.household && following === "shopping" && result.following === "shopping" && result.proposals.length === 1 && proposals.length > 0
      && !shoppingStart.test(fold(entry.raw))) {
      const last = proposals[proposals.length - 1];
      proposals[proposals.length - 1] = { ...last, text: `${last.text}, ${entry.raw.trim()}` };
    } else proposals.push(...result.proposals);
    ask ||= result.ask;
    following = result.following;
  }
  return { proposals: proposals.slice(0, captureMaxEntries), ask: ask || proposals.length > captureMaxEntries };
}
