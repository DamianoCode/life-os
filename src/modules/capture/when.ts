/**
 * Polish days, hours and repeats in a written entry: "jutro", "w piątek o 17:30", "10 stycznia", "za tydzień",
 * "co 2 tygodnie", "za pięć dwunasta". Takes what it reads out of the text (`Piece`). Pure.
 */
import { addDays, parseIsoDay } from "../../lib/iso-day";
import { isoWeekday, type RepeatRule } from "../calendar/recurrence";
import { addInterval, firstDay } from "../tasks/repeat";
import { isEventWord, isProduct, numberOf, numberWord, readMark, type Piece } from "./polish";

export type When = {
  /** The coming day meant, and the last such day: "w piątek" is ahead for a task and behind for an expense. */
  day: string | null;
  pastDay: string | null;
  time: string | null;
  endTime: string | null;
  repeat: RepeatRule | null;
  /** The text gives a day (not only an hour or a repeat). */
  dayGiven: boolean;
  /** The hour is written as one ("o 17", "17:30"), not guessed from a bare number. */
  timeSure: boolean;
  unsure: Set<"day" | "time" | "repeat">;
  /** Something about time that the rules do not read ("w przyszłym tygodniu", two days at once). */
  unclear: boolean;
};

const weekdayWords = [
  "poniedzial(?:ek|ki|ku|kow)", "wtor(?:ek|ki|ku|kow)", "srod(?:a|e|y)", "czwart(?:ek|ki|ku|kow)", "piat(?:ek|ki|ku|kow)",
  "sobot(?:a|e|y)", "niedziel(?:a|e|i)",
];
const weekdayShort: Record<string, number> = { pon: 1, wt: 2, sr: 3, czw: 4, pt: 5, sob: 6, ndz: 7, nd: 7 };
const weekdayTypos: Record<string, number> = {
  poniedzialke: 1, ponidzialek: 1, poniedzalek: 1, poniedizalek: 1, wotrek: 2, wtroek: 2, srdoe: 3, czwratek: 4, czawrtek: 4, czwartke: 4,
  piatke: 5, paitek: 5, piatkek: 5, soobte: 6, sobtoe: 6, sobtoa: 6, niedizele: 7, niedzeile: 7,
};
const anyWeekday = `(?:${[...weekdayWords, ...Object.keys(weekdayShort), ...Object.keys(weekdayTypos)].join("|")})`;
const weekdayMatchers = weekdayWords.map((source) => new RegExp(`^${source}$`));
const weekdayOf = (word: string) => {
  const index = weekdayMatchers.findIndex((matcher) => matcher.test(word));
  return index >= 0 ? index + 1 : weekdayTypos[word] ?? weekdayShort[word];
};
const weekdaysIn = (text: string) => [...new Set((text.match(new RegExp(`\\b${anyWeekday}\\b`, "g")) ?? []).map(weekdayOf))].sort((a, b) => a - b);
const weekdayList = `${anyWeekday}\\b\\.?(?:\\s*(?:,|i|oraz)\\s*(?:we?\\s+)?${anyWeekday}\\b\\.?)*`;

const monthNames = [
  "stycznia|sty", "lutego|lut", "marca|mar", "kwietnia|kwi", "maja|maj", "czerwca|cze", "lipca|lip", "sierpnia", "wrzesnia|wrz",
  "pazdziernika|paz", "listopada|lis", "grudnia|gru",
];
const monthWord = monthNames.join("|");
const monthOf = (word: string) => monthNames.findIndex((names) => names.split("|").includes(word)) + 1;

const hourStems: [string, number][] = [
  ["dwudziest(?:a|ej)\\s+pierwsz", 21], ["dwudziest(?:a|ej)\\s+drug", 22], ["dwudziest(?:a|ej)\\s+trzeci", 23],
  ["pierwsz", 1], ["drug", 2], ["trzeci", 3], ["czwart", 4], ["piat", 5], ["szost", 6], ["siodm", 7], ["osm", 8], ["dziewiat", 9],
  ["dziesiat", 10], ["jedenast", 11], ["dwunast", 12], ["trzynast", 13], ["czternast", 14], ["pietnast", 15], ["szesnast", 16],
  ["siedemnast", 17], ["osiemnast", 18], ["dziewietnast", 19], ["dwudziest", 20],
];
const spokenHour = `(?:${hourStems.map(([stem]) => stem).join("|")})(?:a|ej)`;
const spokenHourOf = (text: string) => hourStems.find(([stem]) => new RegExp(`^${stem}(?:a|ej)$`).test(text))?.[1] ?? 0;

const pad = (value: number) => String(value).padStart(2, "0");
const clock = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** An ISO day, `null` for one that does not exist (31 lutego). */
function isoDay(year: number, month: number, day: number): string | null {
  const iso = `${year}-${pad(month)}-${pad(day)}`;
  try {
    parseIsoDay(iso);
    return iso;
  } catch {
    return null;
  }
}

const before = String.raw`(?<![\w.,:/-])`;
const after = String.raw`(?![\w%:]|[.,/-]\d)`;
/** Words that lead to a day or an hour and go away with it. */
const toDay = String.raw`(?:\b(?:w|we|na|do|od|dnia|w dniu|juz|z)\s+)?`;

type State = When & { today: string; now: string };

function setDay(state: State, future: string | null, past: string | null = null, unsure = false) {
  if (state.dayGiven) {
    state.unclear = true;
    return;
  }
  Object.assign(state, { day: future, pastDay: past ?? (future !== null && future <= state.today ? future : null), dayGiven: true });
  if (unsure) state.unsure.add("day");
}

function setTime(state: State, minutes: number, sure: boolean) {
  if (state.time !== null) {
    state.unclear = true;
    return;
  }
  state.time = clock(minutes);
  state.timeSure = sure;
}

/** "o 5": in everyday Polish the afternoon, unless the text says "rano". Marked either way. */
function dayPart(piece: Piece, state: State, hour: number): number {
  if (hour === 0 || hour > 12) return hour;
  if (piece.take(/\b(?:rano|nad ranem|przed poludniem)\b/)) return hour;
  if (piece.take(/\b(?:po\s*poludniu|wieczorem|wieczor)\b/)) return hour === 12 ? 12 : hour + 12;
  if (hour > 6) return hour;
  state.unsure.add("time");
  return hour + 12;
}

function readRepeat(piece: Piece, state: State) {
  const rule = (frequency: RepeatRule["frequency"], interval: number, weekdays: number[] | null = null): RepeatRule => ({
    frequency, interval, weekdays, monthlyMode: frequency === "monthly" ? "day" : null, until: null, count: null,
  });
  let weekdays: number[] = [];
  let interval = 1;
  let found: RepeatRule | null = null;

  const each = piece.take(new RegExp(`\\b(?:co|(?:we?\\s+)?kazd(?:y|a|ego|ej))\\s+(?:(${numberWord})\\s+)?(${weekdayList})`));
  if (each) {
    interval = numberOf(each[1]);
    weekdays = weekdaysIn(each[2]);
  } else {
    // "we wtorki" is every Tuesday, "we wtorek" the next one. "w niedziele" without Polish letters may be either: then one.
    const plural = piece.take(new RegExp(`\\bwe?\\s+(${weekdayList})`), (match) => {
      const raw = piece.raw.slice(match.index, match.index + match[0].length);
      return /\b(?:poniedzia[lł]ki|wtorki|[sś]rody|czwartki|pi[aą]tki|soboty)\b/iu.test(raw) || /(?:^|\s)[sś]rody(?:\s|$)/iu.test(raw);
    });
    if (plural) weekdays = weekdaysIn(plural[1]);
    else {
      // "joga pon i śr": probably every week, but the text does not say so.
      const pair = piece.take(new RegExp(`(?<!\\b(?:w|we|na|do|od)\\s+)\\b(${weekdayList})`), (match) => weekdaysIn(match[1]).length > 1);
      if (pair) {
        weekdays = weekdaysIn(pair[1]);
        state.unsure.add("repeat");
        state.unclear = true;
      }
    }
  }
  if (weekdays.length > 0) found = rule("weekly", interval, weekdays);

  const day = String.raw`(?:\s+(\d{1,2})(?:\.|\s?-?(?:go|ego|tego))?(?:\s+dnia)?(?:\s+miesiaca)?${after})?`;
  const units: [RegExp, (match: RegExpExecArray) => RepeatRule | null][] = [
    [/\b(?:codziennie|co\s+dzien(?:nie)?|kazdego\s+dnia|raz\s+dziennie)\b/, () => rule("daily", 1)],
    [/\bw\s+dni\s+robocze\b/, () => rule("weekly", 1, [1, 2, 3, 4, 5])],
    [/\b(?:kazdego|co)\s+miesiaca\b/, () => rule("monthly", 1)],
    [/\bco\s+(?:pol\s*roku)\b/, () => rule("monthly", 6)],
    [/\bco\s+kwartal\b/, () => rule("monthly", 3)],
    [new RegExp(`\\bco\\s+(?:(${numberWord})\\s+)?(?:dzien|dni)\\b`), (match) => rule("daily", numberOf(match[1]))],
    [new RegExp(`\\bco\\s+(?:(${numberWord})\\s+)?(?:tydzien|tygodni|tygodnie|tydz)\\b`), (match) => rule("weekly", numberOf(match[1]))],
    [new RegExp(`\\bco\\s+(?:(${numberWord})\\s+)?(?:miesiac|miesiace|miesiecy|mies)\\b\\.?${day}`), (match) => {
      const monthDay = match[2] === undefined ? null : Number(match[2]);
      if (monthDay !== null) setDay(state, nextMonthDay(state.today, monthDay));
      return rule("monthly", numberOf(match[1]));
    }],
    [new RegExp(`\\bco\\s+(?:(${numberWord})\\s+)?(?:rok|roku|lata|lat)\\b`), (match) => rule("yearly", numberOf(match[1]))],
    [new RegExp(String.raw`\bkazdego\s+(\d{1,2})(?:\.|\s?-?(?:go|ego|tego))?(?:\s+dnia)?(?:\s+miesiaca)?${after}`), (match) => {
      setDay(state, nextMonthDay(state.today, Number(match[1])));
      return rule("monthly", 1);
    }],
    [/\braz\s+(?:w|na)\s+(?:tygodniu|tydzien)\b/, () => rule("weekly", 1)],
    [/\braz\s+(?:w|na)\s+(?:miesiacu|miesiac)\b/, () => rule("monthly", 1)],
    [/\braz\s+(?:w|na)\s+(?:roku|rok)\b/, () => rule("yearly", 1)],
  ];
  for (const [pattern, make] of units) {
    const match = piece.take(pattern);
    if (!match) continue;
    const next = make(match);
    // "co 2 tygodnie w poniedziałki": the interval from one, the weekdays from the other.
    if (found && next?.frequency === "weekly") found = rule("weekly", next.interval, found.weekdays);
    else if (found) state.unclear = true;
    else found = next;
    break;
  }
  if (found && (found.interval < 1 || found.interval > 99)) found = null;
  if (new RegExp(`\\bco\\s+(?:(?:${numberWord})\\s+)?(?:godzin|minut)`).test(piece.key)) state.unclear = true;
  state.repeat = found;
}

function nextMonthDay(today: string, day: number): string | null {
  const [year, month] = today.split("-").map(Number);
  for (let step = 0; step < 12; step += 1) {
    const candidate = isoDay(year + Math.floor((month - 1 + step) / 12), ((month - 1 + step) % 12) + 1, day);
    if (candidate && candidate >= today) return candidate;
  }
  return null;
}

/** A day of the month without a year: the coming one and the last one. */
function nearestDays(today: string, month: number, day: number): { future: string | null; past: string | null } {
  const year = Number(today.slice(0, 4));
  const days = [year - 4, year - 3, year - 2, year - 1, year, year + 1, year + 2, year + 3, year + 4].flatMap((item) => isoDay(item, month, day) ?? []);
  return { future: days.find((item) => item >= today) ?? null, past: days.filter((item) => item <= today).at(-1) ?? null };
}

function readRelative(piece: Piece, state: State) {
  const { today, now } = state;
  // "za pięć dwunasta", "kwadrans po ósmej", "wpół do ósmej": the clock, not "in five" of anything.
  const to = piece.take(new RegExp(`\\b(?:o\\s+)?za\\s+(${numberWord}|kwadrans)\\s+(${spokenHour})\\b`));
  if (to) return setTime(state, dayPart(piece, state, spokenHourOf(to[2])) * 60 - (to[1] === "kwadrans" ? 15 : numberOf(to[1])), true);
  const past = piece.take(new RegExp(`\\b(?:o\\s+)?(${numberWord}|kwadrans)\\s+po\\s+(${spokenHour})\\b`));
  if (past) return setTime(state, dayPart(piece, state, spokenHourOf(past[2])) * 60 + (past[1] === "kwadrans" ? 15 : numberOf(past[1])), true);
  const half = piece.take(new RegExp(`\\b(?:o\\s+)?w\\s*pol\\s+do\\s+(${spokenHour})\\b`));
  if (half) return setTime(state, dayPart(piece, state, spokenHourOf(half[1])) * 60 - 30, true);

  const soon = piece.take(new RegExp(`\\bza\\s+(?:(pol)\\s+godziny|(kwadrans)|(?:(${numberWord})\\s+)?(minut\\w*|min|godzin\\w*|godz|h))\\b\\.?`));
  if (soon) {
    const added = soon[1] ? 30 : soon[2] ? 15 : numberOf(soon[3]) * (soon[4].startsWith("min") ? 1 : 60);
    const total = minutesOf(now) + added;
    setDay(state, addDays(today, Math.floor(total / 1440)));
    return setTime(state, total % 1440, true);
  }

  // "zapłacić za miesiąc" pays for a month, it does not wait one.
  const pays = /\b(?:zaplac|oplac|placi|rachunek|czynsz|przela|abonament)/.test(piece.key);
  const later = piece.take(new RegExp(`\\bza\\s+(?:(${numberWord})\\s+)?(dzien|dni|tydzien|tygodnie|tygodni|miesiac|miesiace|miesiecy|rok|lata|lat)\\b`), () => !pays);
  if (!later) {
    if (pays && /\bza\s+(?:\w+\s+)?(?:tydzien|miesiac|rok)/.test(piece.key)) state.unclear = true;
    return;
  }
  const count = numberOf(later[1]);
  const day = later[2].startsWith("d") ? addDays(today, count) : later[2].startsWith("t") ? addDays(today, count * 7)
    : addInterval(today, "monthly", /^(?:rok|lat)/.test(later[2]) ? count * 12 : count);
  // "za tydzień w piątek": the Friday of the week after this one's.
  const weekday = later[2].startsWith("t") ? piece.take(new RegExp(`${toDay}\\b(${anyWeekday})\\b`)) : null;
  if (weekday) return setDay(state, addDays(nextWeekday(today, weekdayOf(weekday[1])), count * 7), null, true);
  setDay(state, day);
}

const nextWeekday = (today: string, weekday: number) => addDays(today, ((weekday - isoWeekday(today) + 6) % 7) + 1);
const lastWeekday = (today: string, weekday: number) => addDays(today, -(((isoWeekday(today) - weekday + 6) % 7) + 1));

function readFullDates(piece: Piece, state: State) {
  const iso = piece.take(new RegExp(String.raw`${toDay}${before}(\d{4})-(\d{2})-(\d{2})(?!\d)`), (match) => isoDay(+match[1], +match[2], +match[3]) !== null);
  if (iso) setDay(state, isoDay(+iso[1], +iso[2], +iso[3]));
  const full = piece.take(new RegExp(String.raw`${toDay}${before}(\d{1,2})[./-](\d{1,2})[./-](20\d{2})(?!\d)(?:\s?r\b\.?)?`),
    (match) => isoDay(+match[3], +match[2], +match[1]) !== null);
  if (full) setDay(state, isoDay(+full[3], +full[2], +full[1]));
}

function readDays(piece: Piece, state: State) {
  const { today } = state;
  const near: [RegExp, number][] = [
    [/pojutrze|pojutze|pojutrz/, 2], [/jutro|jutra|jturo|jutor|jurto|jtro/, 1], [/dzisiejszy|dzisiaj|dzis|dzisaj|dizsiaj|dzsiaj|dzisija/, 0],
    [/przedwczoraj/, -2], [/wczoraj|wczorja|wczroaj/, -1],
  ];
  for (const [words, offset] of near) {
    if (!piece.take(new RegExp(`${toDay}\\b(?:${words.source})\\b`))) continue;
    const day = addDays(today, offset);
    setDay(state, day, offset <= 0 ? day : null, false);
  }

  const range = new RegExp(String.raw`${before}(\d{1,2})\s?[-–]\s?(\d{1,2})\s+(${monthWord})\b`).exec(piece.key);
  if (range) {
    // Events last one day here: the first one, and the text keeps the whole range.
    setDay(state, nearestDays(today, monthOf(range[3]), Number(range[1])).future, null, true);
    piece.hide(new RegExp(String.raw`${before}\d{1,2}\s?[-–]\s?\d{1,2}\s+(?:${monthWord})\b`));
  }
  const named = piece.take(new RegExp(String.raw`${toDay}${before}(\d{1,2})\.?\s*(${monthWord})\b(?:\s+(20\d{2})\b(?:\s?r(?:oku)?\b\.?)?)?`),
    (match) => isoDay(match[3] ? +match[3] : 2028, monthOf(match[2]), +match[1]) !== null);
  if (named) {
    const [month, day] = [monthOf(named[2]), Number(named[1])];
    if (named[3]) setDay(state, isoDay(+named[3], month, day));
    else setNearest(state, month, day);
  }
  const numeric = piece.take(new RegExp(String.raw`${toDay}${before}(\d{1,2})(?:\.(\d{1,2})|/(\d{2}))${after}\.?`),
    (match) => isoDay(2028, Number(match[2] ?? match[3]), +match[1]) !== null);
  if (numeric) setNearest(state, Number(numeric[2] ?? numeric[3]), Number(numeric[1]));
  const ordinal = piece.take(new RegExp(String.raw`${toDay}${before}(\d{1,2})\s?-?(?:go|ego|tego|szego)\b`), (match) => +match[1] >= 1 && +match[1] <= 31);
  if (ordinal) setDay(state, nextMonthDay(today, Number(ordinal[1])));

  const which = "(?:(ten|ta|te|najblizsz\\w+|nastepn\\w+|przyszl\\w+|zeszl\\w+|ubiegl\\w+|ostatni\\w*)\\s+)?";
  const weekday = piece.take(new RegExp(`${toDay}${which}\\b(${anyWeekday})\\b\\.?`));
  if (weekday) {
    const wanted = weekdayOf(weekday[2]);
    const word = weekday[1] ?? "";
    const past = lastWeekday(today, wanted);
    // "przyszły piątek" may be this week's or the next one's; on a Friday so may "w piątek".
    if (/^(?:zeszl|ubiegl|ostatni)/.test(word)) setDay(state, past, past);
    else setDay(state, nextWeekday(today, wanted), past, /^(?:przyszl|nastepn)/.test(word) || isoWeekday(today) === wanted);
  }
  if (state.dayGiven && (new RegExp(`\\b${anyWeekday}\\b`).test(piece.key) || /\b(?:jutro|dzis|dzisiaj|pojutrze)\b/.test(piece.key))) state.unclear = true;

  if (/\bw(?:e)?\s+(?:przyszlym|tym|nastepnym|przyszly|nastepny)\s+(?:tygodniu|tydzien|miesiacu|miesiac|roku)|\b(?:w|na|po)\s+(?:weekend\w*|swieta|swietach|wakacje|wakacjach|ferie|feriach)|\b(?:pod|na)\s+koniec|\bdo\s+konca|\bw\s+(?:styczniu|lutym|marcu|kwietniu|maju|czerwcu|lipcu|sierpniu|wrzesniu|pazdzierniku|listopadzie|grudniu)\b|\bprzed\s+(?:swietami|weekendem|koncem)|\bna\s+(?:poczatku|koncu)\s/.test(piece.key)) {
    state.unclear = true;
  }
}

function setNearest(state: State, month: number, day: number) {
  const { future, past } = nearestDays(state.today, month, day);
  // Almost a year ahead: more likely a day that has just passed.
  setDay(state, future, past, future !== null && future > addDays(state.today, 330));
}

const hourMinute = (hour: string, minute = "0") => {
  const [h, m] = [Number(hour), Number(minute)];
  return h <= 23 && m <= 59 ? h * 60 + m : null;
};

/** Words after a bare number that make it a count: "jutro 10 jajek", "jutro 17 osób". */
function countsNext(rest: string) {
  const next = /^[\s,]*([a-z]+)/.exec(rest)?.[1];
  return next !== undefined && (isProduct(next) || /^(?:osob|sztuk|paczek|razy|zadan|gosci|dzieci|kilometr)/.test(next) || /(?:ow|ek)$/.test(next));
}

function readTime(piece: Piece, state: State) {
  const known = piece.words().some(isEventWord);
  const lead = String.raw`(?:\b(?:o|od|do|na|przed|po|okolo|ok\.?)\s+)?(?:\b(?:w\s+)?(?:godz(?:\.|iny|inie|inach|ina)?|g\.)\s*)?`;

  const range = piece.take(
    new RegExp(String.raw`(\b(?:od|w\s+godz\w*\.?|godz\w*\.?|g\.|o)\s*)?${before}(\d{1,2})(?:[:.](\d{2}))?\s?(-|–|\bdo\b)\s?(\d{1,2})(?:[:.](\d{2}))?${after}`),
    (match) => {
      const [start, end] = [hourMinute(match[2], match[3]), hourMinute(match[5], match[6])];
      if (start === null || end === null || end <= start || (match[4] === "do" && !match[1])) return false;
      const says = Boolean(match[1] || match[3] || match[6]) || known || piece.key.slice(0, match.index).trimEnd().endsWith(readMark);
      return says && !(countsNext(piece.key.slice(match.index + match[0].length)) && !match[3]);
    },
  );
  if (range) {
    setTime(state, hourMinute(range[2], range[3])!, true);
    state.endTime = clock(hourMinute(range[5], range[6])!);
    return;
  }

  const exact = piece.take(new RegExp(String.raw`${lead}${before}(\d{1,2}):(\d{2})(?![\d:])`), (match) => hourMinute(match[1], match[2]) !== null)
    // "17.30": a dot means an hour only where no such day exists; "o 10.15" is an hour because of "o".
    ?? piece.take(new RegExp(String.raw`(?:\bo\s+|\bgodz\w*\.?\s*|\bg\.\s*)(\d{1,2})\.(\d{2})${after}`), (match) => hourMinute(match[1], match[2]) !== null);
  if (exact) {
    const hour = Number(exact[1]);
    // "8:30 wieczorem"; written with minutes "5:30" means what it says.
    const evening = hour < 12 && piece.take(/\b(?:po\s*poludniu|wieczorem)\b/);
    setTime(state, hourMinute(exact[1], exact[2])! + (evening ? 720 : 0), true);
  } else {
    const said = piece.take(new RegExp(String.raw`(?:\bo\s+(?:godz(?:\.|inie)?\s*)?|\bgodz(?:\.|ina|inie)?\s*|\bg\.\s*)(\d{1,2})(?:-?(?:tej|ta|ej))?${after}`),
      (match) => Number(match[1]) <= 23);
    if (said) setTime(state, dayPart(piece, state, Number(said[1])) * 60, true);
  }
  const spoken = state.time === null && piece.take(new RegExp(`\\b(?:o|na|do|od)\\s+(?:godzinie\\s+)?(${spokenHour})\\b`));
  if (spoken) {
    const unsaid = piece.key;
    const hour = dayPart(piece, state, spokenHourOf(spoken[1]));
    setTime(state, hour * 60, true);
    // Said aloud, "o ósmej" is the morning or the evening.
    if (hour > 6 && hour < 10 && piece.key === unsaid) state.unsure.add("time");
  }
  if (state.time === null && piece.take(/\bw\s+(?:samo\s+)?poludnie\b/)) setTime(state, 720, true);
  if (state.time !== null) {
    // "od 17 do 19" read above; an end alone ("o 17 do 19").
    const end = piece.take(new RegExp(String.raw`\bdo\s+(\d{1,2})(?::(\d{2}))?${after}`), (match) => (hourMinute(match[1], match[2]) ?? 0) > minutesOf(state.time!));
    if (end) state.endTime = clock(hourMinute(end[1], end[2])!);
    return;
  }

  // A bare number beside the day: "jutro 17 dentysta", "dentysta 17 jutro".
  const bare = piece.take(new RegExp(String.raw`(?<=${readMark}\s*)(?:\b(?:na|do|od)\s+)?${before}(\d{1,2})(?:-?ta)?${after}`),
    (match) => Number(match[1]) <= 23 && !countsNext(piece.key.slice(match.index + match[0].length)))
    ?? piece.take(new RegExp(String.raw`(?:\b(?:na|do|od)\s+)?${before}(\d{1,2})(?=\s*${readMark})`), (match) => Number(match[1]) <= 23 && known);
  if (bare) {
    // "pojutrze do 18" says that it is an hour; a number alone may be something else.
    const said = known || /[a-z]/.test(bare[0]);
    setTime(state, dayPart(piece, state, Number(bare[1])) * 60, said);
    if (!said) state.unsure.add("time");
    return;
  }
  // "dentysta 17": an hour, but of which day?
  const last = known && !state.dayGiven && piece.take(new RegExp(String.raw`${before}(\d{1,2})\s*$`), (match) => Number(match[1]) >= 7 && Number(match[1]) <= 22);
  if (last) {
    setTime(state, Number(last[1]) * 60, false);
    state.unsure.add("time");
  }
}

/** Reads everything about time out of `piece`. Amounts of money and measures must be covered before. */
export function readWhen(piece: Piece, { today, now }: { today: string; now: string }): When {
  const state: State = {
    day: null, pastDay: null, time: null, endTime: null, repeat: null, dayGiven: false, timeSure: false, unsure: new Set(), unclear: false,
    today, now,
  };
  readFullDates(piece, state);
  // A telephone or account number is not a day.
  piece.hide(/(?<!\d)(?:\d[ -]?){7,}\d?(?!\d)/g);
  readRepeat(piece, state);
  readRelative(piece, state);
  // "o 10.15" and "17.30" before the days, "10.01" after them.
  const dotted = state.time === null && piece.take(new RegExp(String.raw`(?:\b(?:o|od|do|na)\s+)?${before}(\d{1,2})\.(\d{2})${after}`),
    (match) => hourMinute(match[1], match[2]) !== null && (/^o\s/.test(match[0]) || Number(match[2]) > 12 || Number(match[2]) === 0));
  if (dotted) setTime(state, hourMinute(dotted[1], dotted[2])!, true);
  readDays(piece, state);
  if (state.time === null) readTime(piece, state);
  if (state.repeat) {
    const start = state.day ?? today;
    // "co tydzień" without a weekday repeats on the day it starts.
    state.repeat = state.repeat.frequency === "weekly" && !state.repeat.weekdays ? { ...state.repeat, weekdays: [isoWeekday(start)] } : state.repeat;
    state.day = firstDay(start, state.repeat);
  }
  const { today: _today, now: _now, ...when } = state;
  return when;
}
