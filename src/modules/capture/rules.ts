/**
 * "Dodaj cokolwiek" without AI: splits a sentence into entries and reads each one. Runs on the device, at once and
 * without a connection. Better an honest "sprawdź" (and `ask`, for the model) than a wrong guess: what the rules do not
 * recognise becomes a task with the words as written. Pure.
 */
import { parseIngredientLine } from "../kitchen/ingredients";
import type { PantryLocation } from "../pantry/vocabulary";
import { peopleNamed } from "./people";
import { capitalize, fold, guessCategory, isEventWord, isProduct, isVerb, listName, Piece } from "./polish";
import { captureMaxEntries, emptyProposal, type CaptureContext, type CaptureField, type CaptureReading, type Proposal } from "./types";
import { readWhen, type When } from "./when";

const shoppingStart = /^\s*(?:(?:trzeba|musze|musimy|prosze|pamietaj zeby|nie zapomnij)\s+)?(?:kup|kupic|kpuic|kpu|kupi[ec]|kupcie|kupmy|dokup|dokupic|do kupienia|(?:dopisz|dodaj|dorzuc)\s+do\s+(?:listy(?:\s+zakupow)?|zakupow)|(?:na\s+)?(?:lista|liste)\s+zakupow|(?:na\s+)?zakupy(?=\s*[:–-]))\b\s*[:–-]?\s*/;
const runOut = /^\s*(?:skonczyl[aoy]?\s+sie|konczy\s+sie|koncza\s+sie|brakuje|nie\s+ma\s+juz|potrzebujemy|potrzebne)\s+/;
const pantryStart = /^\s*(?:(?:dodaj|dopisz|wpisz)\s+)?(?:do\s+zapasow|zapasy|w\s+zapasach|do\s+spizarni|w\s+spizarni)\b\s*[:–-]?\s*|^\s*(?:mam|mamy|jest)\s+w\s+domu\s+/;
const places: [RegExp, PantryLocation][] = [
  [/\b(?:do|w)\s+lodow(?:ki|ce)\b\s*:?/, "lodowka"], [/\b(?:do|w)\s+zamrazar(?:ki|ce|ka)\b\s*:?/, "zamrazarka"], [/\b(?:do|w)\s+szaf(?:ki|ce)\b\s*:?/, "szafka"],
];
const pastPurchase = /^\s*(?:zaplacil\w*|wydal\w*|kupil\w*|dalem|dalam|poszlo)\s+/;
const money = /(?<![\w,.])(\d{1,3}(?:[ \u00a0]\d{3})+|\d{1,7})(?:[.,](\d{1,2}))?\s*(?:zl|pln|zlotych|zlote|zloty|zeta|zlociszy)\b\.?(?:\s*(\d{1,2})\s*gr\b\.?)?/g;
/** Money that may still have to be sent: "przelew 300 zł". */
const owed = /\b(?:przelew|rachunek|faktura|rata|skladka|dlug|zaliczka)\b/;
/** Money that comes in is not an expense. */
const income = /\b(?:zwrot\w*|dostal\w*|wyplat\w*|premi\w*|wplyn\w*|zarobil\w*|sprzedal\w*|oddal\w*)\b/;
/** Sums the rules do not count: "2 tysiące", "stówa". */
const spokenMoney = /\b(?:\d+\s*tys\b|tysiac\w*|stow\w*|dych\w*|\d+\s*k\s+zl)\b/;
const measures = /(?<![\w])\d+(?:[.,]\d+)?\s*(?:%|(?:kg|g|gr|gram\w*|dag|dkg|deko|l|ml|litr\w*|szt|sztuk\w*|opak\w*|op|kilo\w*|km|metr\w*|m|cm|mm|osob\w*|osoby|paczk\w*|paczek|x|razy)\b\.?)/g;
const joiners = /^(?:(?:a|i|oraz|no|ej|hej|potem|nastepnie|jeszcze|tez|do tego|aha|plus|a potem|i potem)\s+)+(?=\S)/;
/** A clause that belongs to the words before the comma: "zadzwonić, jak wróci". */
const clause = /^(?:jak|ze|zeby|bo|gdy|kiedy|ktor\w*|wiec|ale|jesli|czyli|albo|lub|dopoki|zanim)\b/;

type Entry = { raw: string; clause?: boolean };
type Following = "shopping" | "pantry" | null;
type Read = { proposals: Proposal[]; ask: boolean; following: Following; when: When | null };

/** Sentences, lines and commas; a comma inside a number ("3,2%", "45,50 zł") splits nothing. */
function split(text: string): Entry[] {
  const parts = text.normalize("NFC").split(/\r?\n|;|(?<!\d),|,(?!\d)|(?<=\p{L}{4,}|\d)[.!?]+\s+(?=\p{Lu})|[!?]+(?:\s|$)/u);
  const entries: Entry[] = [];
  for (const part of parts) {
    const line = part.replace(/^\s*(?:[-–—•*·]|\[\s?\])\s+/, "").replace(/^\s*\d+[.)]\s+(?=\p{L})(?!(?:stycz|lut|mar|kwi|maj|czer|lip|sier|wrz|paź|paz|list|grud))/iu, "").trim();
    const start = joiners.exec(fold(line))?.[0].length ?? 0;
    const raw = line.slice(start).trim().replace(/^(\d+)\s*[x×]\s+(?=\p{L})/iu, "$1 ");
    if (!/[\p{L}\p{N}]/u.test(raw)) continue;
    if (clause.test(fold(raw)) && entries.length > 0) {
      const last = entries[entries.length - 1];
      entries[entries.length - 1] = { raw: `${last.raw}, ${raw}`, clause: true };
    } else entries.push({ raw });
  }
  return entries.flatMap(splitActions);
}

const conjunction = /\s+(?:i|oraz|a|a potem|i potem|potem|i jeszcze|a także)\s+(?=\S)/giu;

/** "kup mleko i zadzwoń do mamy": two actions when each side starts with its own verb and says what it is about. */
function splitActions(entry: Entry): Entry[] {
  if (entry.clause) return [entry];
  for (const match of entry.raw.matchAll(conjunction)) {
    const [left, right] = [entry.raw.slice(0, match.index), entry.raw.slice(match.index + match[0].length)];
    const words = (side: string) => side.trim().split(/\s+/);
    if (words(left).length < 2 || words(right).length < 2) continue;
    if (!startsWithVerb(left) || !startsWithVerb(right)) continue;
    return [{ raw: left }, ...splitActions({ raw: right })];
  }
  return [entry];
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
  entries.forEach((entry, index) => {
    const { bare, when } = onlyWhen[index];
    const last = result.at(-1);
    const free = last && !((when.dayGiven && last.when.dayGiven) || (when.time !== null && last.when.time !== null));
    if (bare && free && !waiting) {
      last.raw = `${last.raw} ${entry.raw}`;
      last.when = readWhen(prepare(last.raw), context);
    } else if (bare) waiting = `${waiting} ${entry.raw}`.trim();
    else {
      result.push({ ...entry, raw: `${waiting} ${entry.raw}`.trim(), when });
      waiting = "";
    }
  });
  if (waiting) result.push({ raw: waiting, when: onlyWhen[0].when });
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
  const item = parseIngredientLine(text.replace(/^pół(?:tor(a|ej))?\s+(?=\p{L})/iu, (_, more?: string) => more ? "1,5 " : "0,5 "));
  const name = item ? listName(item.note ? `${item.name} (${item.note})` : item.name, item.quantity !== null) : text;
  return proposal({ kind, text: name, quantity: item?.quantity ?? null, unit: item?.unit ?? null }, unsure);
}

/** "mleko i chleb" → two products; "bułki z serem i szynką" stays one and is marked. */
function products(kind: "shopping" | "pantry", text: string): { proposals: Proposal[]; ask: boolean } {
  const parts = text.split(/\s+(?:i|oraz|plus)\s+|\s+\+\s+/iu).map((part) => part.trim()).filter(Boolean);
  const attached = parts.length > 1 && (/\s(?:z|ze|dla|do|na|od|bez)\s/.test(fold(parts.slice(0, -1).join(" ")))
    || parts.slice(1).some((part) => !/[\s\d]/.test(part) && !isProduct(part) && /(?:y|i|a|e)$/.test(fold(part)) && parts[0].includes(" ")));
  if (attached) return { proposals: [product(kind, text, ["text"])], ask: true };
  // "w aptece plaster", "coś na obiad": not a product's name.
  const strange = parts.filter((part) => /^(?:w|we|na|do|dla|cos|jakis\w*|to|ten)\s/.test(`${fold(part)} `) || part.split(/\s+/).length > 6);
  return { proposals: parts.map((part) => product(kind, part, strange.includes(part) ? ["text"] : [])), ask: strange.length > 0 };
}

const timeFields = (when: When): CaptureField[] => [...when.unsure];

function task(text: string, when: When, values: Partial<Proposal> = {}, unsure: CaptureField[] = []): Proposal {
  // A task's hour needs a day: the coming one.
  // "muszę odebrać paczkę" is a task to pick it up.
  const words = text.replace(/^(?:muszę|musze|musimy|trzeba|pamiętaj,? żeby|nie zapomnij)\s+(?=\p{L}+[ćc]\s)/iu, "");
  return proposal({ kind: "task", text: capitalize(words), day: when.day, time: when.day ? when.time : null, repeat: when.repeat, ...values }, [...timeFields(when), ...unsure]);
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
  const text = bare.text().replace(/^(?:za|na|-)\s+/i, "");
  const day = when.dayGiven ? when.pastDay : null;
  const unsure: CaptureField[] = [];
  if (text === "") unsure.push("text");
  // Money already spent on a day still to come is read wrong somewhere.
  if (when.dayGiven && (day === null || when.unsure.has("day") || when.day !== day)) unsure.push("day");
  const whole = found[1].replace(/[ \u00a0]/g, "");
  const cents = found[2]?.padEnd(2, "0") ?? found[3]?.padStart(2, "0");
  const category = guessCategory(text);
  if (category === null) unsure.push("category");
  return proposal({
    kind: "expense", text: capitalize(listName(text, false)), amount: cents ? `${whole},${cents}` : whole, category: category ?? "other", day: day ?? context.today,
  }, unsure);
}

function read(entry: Entry, following: Following, context: CaptureContext): Read {
  const answer = (proposals: Proposal[], ask = false, next: Following = null, when: When | null = null): Read => ({ proposals, ask, following: next, when });
  const key = fold(entry.raw);
  const amounts = [...key.matchAll(money)];
  const piece = prepare(entry.raw);
  const when = readWhen(piece, context);
  // "jutro rano wynieść śmieci": the part of the day stays, after what is to be done.
  const left = piece.text().replace(/^(rano|wieczorem|po południu|po poludniu|w nocy)\s+(.+)$/iu, (_, part: string, rest: string) => `${rest} ${part.toLowerCase()}`);
  const words = left.split(/\s+/).filter(Boolean);
  const plain = !when.dayGiven && when.time === null && when.repeat === null && !when.unclear;
  // A long sentence says more than one thing; the rules would read only the first.
  const long = words.length > 12 || entry.clause === true;
  const fallback = (unsure: CaptureField[] = ["kind"]) => answer([task(left || entry.raw.trim(), left ? when : { ...when, time: null }, {}, unsure)], true);

  if (left === "") return answer([task(entry.raw.trim(), { ...when, day: null, repeat: null, unsure: new Set() }, {}, ["kind", "text"])], true);
  if (/^\s*nie\s/.test(key) && !runOut.test(key)) return fallback();

  // The pantry: "do zapasów ryż 1 kg", "w zamrażarce 2 kg mięsa".
  const place = places.find(([pattern]) => pattern.test(key));
  const pantry = pantryStart.exec(fold(left));
  if (context.household && amounts.length === 0 && (pantry || following === "pantry" || (place && !words.some(isVerb)))) {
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
    return answer(proposals.map((one) => ({ ...one, unsure: [...one.unsure, "kind" as const] })), false, "shopping");
  }

  const verb = isVerb(words[0] ?? "") || (words.length > 1 && /^(?:nie|juz|prosze|niech|by|zeby|dzis|trzeba|musze|musimy|mam|mamy)$/.test(fold(words[0])) && isVerb(words[1]));
  const anyVerb = words.some(isVerb);

  if (amounts.length > 0) {
    if (verb) return answer([task(left, when, {}, buys ? ["kind"] : [])], amounts.length > 1 || when.unclear || long || buys !== null);
    if (!context.household || income.test(key)) return fallback();
    const one = expense(entry, amounts, context);
    const odd = amounts.length > 1 || anyVerb || when.time !== null || when.repeat !== null || when.unclear || one.unsure.includes("day") || one.text === "" || long || owed.test(fold(one.text)) || /\dx?\s*[x×*]\s*$/i.test(entry.raw.slice(0, amounts[0].index));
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
    return answer([task(order ? words.slice(1).join(" ") : left, timed, { personId: named[0].userId }, named.length > 1 ? ["person"] : [])],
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
      // "jutro kino 20 z Anią": the number may be the hour.
      const number = timed.time === null && /(?<![\d.,–-])(?:1?\d|2[0-3])(?![\d.,–-])(?!\s*(?:osob|osób|lat|dzieci|szt))/i.test(left);
      if (number) timed.unsure.add("time");
      return answer([proposal({ kind: "event", text: capitalize(left.replace(/^mam(?:y)?\s+/i, "")), day: timed.day, time: timed.time, endTime: timed.endTime, repeat: timed.repeat }, timeFields(timed))],
        when.unclear || long || anyVerb || timed.unsure.has("time"));
    }
  }
  if (when.time !== null && when.timeSure && !anyVerb && when.repeat === null) {
    const timed = withDay(when, context);
    return answer([proposal({ kind: "event", text: capitalize(left), day: timed.day, time: timed.time, endTime: timed.endTime }, [...timeFields(timed), "kind"])], true);
  }
  if (plain && !anyVerb && !event && context.household && words.length <= 5) {
    const social = /\sz\s+\p{Lu}/u.test(left);
    if (isProduct(product("shopping", left).text) && !social) {
      const { proposals, ask } = products("shopping", left);
      return answer(proposals, ask, "shopping");
    }
    if (following === "shopping" && words.length <= 3) return answer(products("shopping", left).proposals, false, "shopping");
  }
  if (!context.household && following === "shopping" && plain && !anyVerb && !event) return answer([task(left, when)], false, "shopping");
  return fallback();
}

/** "zadzwonić do mamy i odebrać paczkę" kept as one entry: another verb after "i" may be another thing to do. */
function splitsLater(text: string) {
  return [...text.matchAll(conjunction)].some((match) => startsWithVerb(text.slice(match.index + match[0].length)));
}

/** Reads the text on the device. `ask` says that the model may do better; without it the proposals stand as they are. */
export function readCapture(text: string, context: CaptureContext): CaptureReading {
  const proposals: Proposal[] = [];
  let ask = false;
  let following: Following = null;
  for (const entry of joinTimes(split(text), context)) {
    const result = read(entry, following, context);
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
