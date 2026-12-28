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
  /** "do piątku", "do 28 lutego": the last day for it, not the day it happens. */
  deadline: boolean;
  /** A day of the year ("3 marca", "10.01"), not one near today. */
  dateGiven: boolean;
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

/** "pierwszego", "dwudziestego piątego": days of the month in words. */
const ordinalStems = [
  "pierwsz", "drugi", "trzeci", "czwart", "piat", "szost", "siodm", "osm", "dziewiat", "dziesiat", "jedenast", "dwunast", "trzynast", "czternast", "pietnast",
  "szesnast", "siedemnast", "osiemnast", "dziewietnast", "dwudziest",
];
const ordinalUnit = `(?:${ordinalStems.slice(0, 9).join("|")})(?:ego|go)`;
const spokenDay = `(?:(?:dwudziestego|trzydziestego)\\s+${ordinalUnit}|trzydziestego|(?:${ordinalStems.join("|")})(?:ego|go))`;
const monthDay = `(?:\\d{1,2}(?:\\.|\\s?-?(?:go|ego|tego|szego))?|${spokenDay}|ostatniego)`;
/** The number of a day of the month in digits or words; 0 for "ostatniego". */
function monthDayOf(text: string): number {
  if (text === "ostatniego") return 0;
  if (/^\d/.test(text)) return Number.parseInt(text, 10);
  return text.split(/\s+/).reduce((sum, word) => sum + (word === "trzydziestego" ? 30 : ordinalStems.findIndex((stem) => word === `${stem}ego` || word === `${stem}go`) + 1), 0);
}

const minuteWords: [string, number][] = [
  ["czterdziesci piec", 45], ["piecdziesiat piec", 55], ["dwadziescia piec", 25], ["trzydziesci piec", 35],
  ["dziesiec", 10], ["pietnascie", 15], ["dwadziescia", 20], ["trzydziesci", 30], ["czterdziesci", 40], ["piecdziesiat", 50],
];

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

const dayTrace = new RegExp(`\\b\\d{1,2}\\.?\\s*(?:${monthWord})\\b|(?<![\\d.,:-])\\d{1,2}\\.(?:0\\d|1[0-2])(?![\\d%]|[.,-]\\d)|\\b${spokenDay}\\b|\\b${anyWeekday}\\b|\\b(?:dzis|dzisiaj|jutro|pojutrze|wczoraj)\\b|\\b(?:za|po)\\s+(?:\\w+\\s+)?(?:dzien|dni|tydzien|tygodni\\w*|miesiac\\w*)\\b|\\bprzeniesion|\\bprzesuniet`);
const hourTrace = new RegExp(`(?<!\\d)\\d{1,2}:\\d{2}(?!\\d)|\\b(?:o|od|do)\\s+(?:\\d{1,2}(?![\\d.,]|\\s*[a-z])|${spokenHour})\\b|\\b(?:pietnascie|dwadziescia|trzydziesci|czterdziesci|piecdziesiat)\\b`);

type State = When & { today: string; now: string };

function setDay(state: State, future: string | null, past: string | null = null, unsure = false) {
  if (state.dayGiven) {
    state.unclear = true;
    state.unsure.add("day");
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

  // "pierwszego każdego miesiąca", "15. dnia miesiąca", "każdego ostatniego dnia miesiąca", "co miesiąc 10".
  const monthly = piece.take(new RegExp(`(?<![\\w.,])(${monthDay})\\s+(?:dnia\\s+)?(?:(?:kazdego|co)\\s+miesiaca|(?<=dnia\\s+)miesiaca)\\b`))
    ?? piece.take(new RegExp(`\\bkazdego\\s+(${monthDay})(?:\\s+dnia)?(?:\\s+miesiaca)?(?![\\w%:]|[.,/-]\\d)`))
    ?? piece.take(new RegExp(`\\bco\\s+miesiac\\s+(${spokenDay}|ostatniego)(?:\\s+dnia)?\\b`));
  if (monthly) {
    const day = monthDayOf(monthly[1]);
    if (day <= 31) {
      setDay(state, day === 0 ? lastOfMonth(state.today) : nextMonthDay(state.today, day));
      // The calendar's rule skips a month without that day, so "the last day" and the 31st are not quite what was said.
      if (day === 0 || day > 28) state.unsure.add("repeat");
      state.repeat = rule("monthly", 1);
      return;
    }
  }
  // "co rano" is every day; the morning stays in the text.
  if (piece.take(/\bco\s+(?=(?:rano|wieczor)\b)/)) {
    state.repeat = rule("daily", 1);
    return;
  }

  const each = piece.take(new RegExp(`\\b(?:co|(?:we?\\s+)?kazd(?:y|a|ego|ej))\\s+(?:(${numberWord})\\s+)?(${weekdayList})`));
  if (each) {
    interval = numberOf(each[1]);
    weekdays = weekdaysIn(each[2]);
  } else {
    // "we wtorki" is every Tuesday, "we wtorek" the next one. "w niedziele" without Polish letters may be either: then one.
    const plural = piece.take(new RegExp(`(?:\\bwe?\\s+|\\b(?=(?:poniedzialki|wtorki|czwartki|piatki)\\b))(${weekdayList})`), (match) => {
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
    [new RegExp(`\\braz\\s+na\\s+(${numberWord})\\s+(?:tygodnie|tygodni)\\b`), (match) => rule("weekly", numberOf(match[1]))],
    [new RegExp(`\\braz\\s+na\\s+(${numberWord})\\s+(?:miesiace|miesiecy)\\b`), (match) => rule("monthly", numberOf(match[1]))],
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
  if (found?.frequency === "weekly" && !found.weekdays) {
    // "co tydzień w środę i piątek"
    const both = piece.take(new RegExp(`\\bwe?\\s+(${weekdayList})`), (match) => weekdaysIn(match[1]).length > 1);
    if (both) found = rule("weekly", found.interval, weekdaysIn(both[1]));
  }
  if (found && (found.interval < 1 || found.interval > 99)) found = null;
  if (new RegExp(`\\bco\\s+(?:(?:${numberWord})\\s+)?(?:godzin|minut)`).test(piece.key)) state.unclear = true;
  state.repeat = found;
}

const lastOfMonth = (today: string) => new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0)).toISOString().slice(0, 10);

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

  const soon = piece.take(new RegExp(`\\bza\\s+(?:(pol(?:torej)?)\\s+godziny|(kwadrans)|(?:(${numberWord})\\s+)?(minut\\w*|min|godzin\\w*|godz|h))\\b\\.?`));
  if (soon) {
    const added = soon[1] ? (soon[1] === "pol" ? 30 : 90) : soon[2] ? 15 : numberOf(soon[3]) * (soon[4].startsWith("min") ? 1 : 60);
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
  const spoken = piece.take(new RegExp(`${toDay}\\b(${spokenDay})\\s+(${monthWord})\\b`));
  if (spoken) setNearest(state, monthOf(spoken[2]), monthDayOf(spoken[1]));
  const first = piece.take(/\bdo\s+pierwszego\b/);
  if (first) setDay(state, nextMonthDay(today, 1));
  const numeric = piece.take(new RegExp(String.raw`${toDay}${before}(\d{1,2})(?:\.(\d{1,2})|/(\d{2}))${after}\.?`),
    (match) => isoDay(2028, Number(match[2] ?? match[3]), +match[1]) !== null);
  if (numeric) setNearest(state, Number(numeric[2] ?? numeric[3]), Number(numeric[1]));
  // "25. zapłacić podatek"
  const numbered = piece.take(/^\s*(\d{1,2})\.\s+(?=[a-z])/, (match) => +match[1] >= 1 && +match[1] <= 31);
  if (numbered) {
    setDay(state, nextMonthDay(today, Number(numbered[1])));
    state.unsure.add("day");
  }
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
  // "przed 20 stycznia", "po 15 stycznia": a day beside the one named.
  piece.take(new RegExp(`\\bnajpozniej\\s+(?:do\\s+)?(?=${readMark})`));
  const beside = piece.take(new RegExp(`\\b(przed|po)\\s+(?=${readMark})`));
  if (beside && state.day !== null) {
    state.day = addDays(state.day, beside[1] === "po" ? 1 : -1);
    if (state.day < today) state.day = today;
    state.unsure.add("day");
  }
  if (state.dayGiven && (new RegExp(`\\b${anyWeekday}\\b`).test(piece.key) || /\b(?:jutro|dzis|dzisiaj|pojutrze)\b/.test(piece.key))) state.unclear = true;

  if (/\bw(?:e)?\s+(?:przyszlym|tym|nastepnym|przyszly|nastepny)\s+(?:tygodniu|tydzien|miesiacu|miesiac|roku)|\b(?:w|na|po)\s+(?:weekend\w*|swieta|swietach|wakacje|wakacjach|ferie|feriach)|\b(?:pod|na)\s+koniec|\bdo\s+konca|\bw\s+(?:styczniu|lutym|marcu|kwietniu|maju|czerwcu|lipcu|sierpniu|wrzesniu|pazdzierniku|listopadzie|grudniu)\b|\bprzed\s+(?:swietami|weekendem|koncem)|\bna\s+(?:poczatku|koncu)\s/.test(piece.key)) {
    state.unclear = true;
  }
}

function setNearest(state: State, month: number, day: number) {
  const { future, past } = nearestDays(state.today, month, day);
  state.dateGiven = true;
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

  const between = piece.take(new RegExp(String.raw`\b(?:po)?miedzy\s+(\d{1,2})(?::(\d{2}))?\s+a\s+(\d{1,2})(?::(\d{2}))?${after}`),
    (match) => (hourMinute(match[1], match[2]) ?? 1440) < (hourMinute(match[3], match[4]) ?? 0));
  if (between) {
    setTime(state, hourMinute(between[1], between[2])!, true);
    state.endTime = clock(hourMinute(between[3], between[4])!);
    return;
  }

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
    if (/^(?:przed|po|okolo|ok)\b/.test(exact[0])) state.unsure.add("time");
  } else {
    const said = piece.take(new RegExp(String.raw`(?:\bo\s+(?:godz(?:\.|inie)?\s*)?|\bgodz(?:\.|ina|inie)?\s*|\bg\.\s*)(\d{1,2})(?:-?(?:tej|ta|ej))?${after}`),
      (match) => Number(match[1]) <= 23);
    if (said) setTime(state, dayPart(piece, state, Number(said[1])) * 60, true);
  }
  const spoken = state.time === null && piece.take(new RegExp(`\\b(?:o|na|do|od)\\s+(?:godzinie\\s+)?(${spokenHour})(?:\\s+(${minuteWords.map(([words]) => words).join("|")}))?\\b`));
  if (spoken) {
    const unsaid = piece.key;
    const hour = dayPart(piece, state, spokenHourOf(spoken[1]));
    setTime(state, hour * 60 + (minuteWords.find(([words]) => words === spoken[2]?.replace(/\s+/g, " "))?.[1] ?? 0), true);
    // Said aloud, "o ósmej" is the morning or the evening.
    if (hour > 6 && hour < 10 && piece.key === unsaid) state.unsure.add("time");
  }
  // "czwartek siedemnasta trzydzieści": hours no count reaches, or with minutes ("druga wizyta" is no hour).
  const bareHour = state.time === null && piece.take(new RegExp(`\\b(${spokenHour})(?:\\s+(${minuteWords.map(([words]) => words).join("|")}))?\\b`),
    (match) => match[2] !== undefined || spokenHourOf(match[1]) >= 13);
  if (bareHour) {
    const hour = dayPart(piece, state, spokenHourOf(bareHour[1]));
    setTime(state, hour * 60 + (minuteWords.find(([words]) => words === bareHour[2]?.replace(/\s+/g, " "))?.[1] ?? 0), true);
    if (hour < 13) state.unsure.add("time");
  }
  if (state.time === null && piece.take(/\bw\s+(?:samo\s+)?poludnie\b/)) setTime(state, 720, true);
  if (state.time !== null) {
    // "od 17 do 19" read above; an end alone ("o 17 do 19").
    const end = piece.take(new RegExp(String.raw`\bdo\s+(\d{1,2})(?::(\d{2}))?${after}(?!\s*(?:${monthWord})\b)`), (match) => (hourMinute(match[1], match[2]) ?? 0) > minutesOf(state.time!));
    if (end) state.endTime = clock(hourMinute(end[1], end[2])!);
    return;
  }

  // A bare number beside the day: "jutro 17 dentysta", "dentysta 17 jutro".
  const bare = piece.take(new RegExp(String.raw`(?<=${readMark}\s*)(?:\b(?:na|do|od)\s+)?${before}(\d{1,2})(?:-?ta)?${after}(?!\s*(?:${monthWord})\b)`),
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
    day: null, pastDay: null, time: null, endTime: null, repeat: null, dayGiven: false, deadline: false, dateGiven: false, timeSure: false, unsure: new Set(), unclear: false,
    today, now,
  };
  const original = piece.key;
  readFullDates(piece, state);
  // "14.05-16.05": the first day, and the text keeps the range.
  const days = new RegExp(String.raw`${before}(\d{1,2})\.(\d{2})\s?[-–]\s?(\d{1,2})\.(\d{2})${after}`).exec(piece.key);
  if (days && isoDay(2028, +days[2], +days[1]) && isoDay(2028, +days[4], +days[3])) {
    setNearest(state, +days[2], +days[1]);
    state.unsure.add("day");
    piece.hide(new RegExp(String.raw`${before}\d{1,2}\.\d{2}\s?[-–]\s?\d{1,2}\.\d{2}${after}`));
  }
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
  // "przed 16 zadzwonić", "około 11": an hour, more or less.
  const about = state.time === null && piece.take(new RegExp(String.raw`\b(?:przed|po|okolo|ok\.?)\s+(?:godz\w*\.?\s*)?(\d{1,2})(?=\s*$|\s+[a-z])${after}`),
    (match) => Number(match[1]) >= 6 && Number(match[1]) <= 22 && !countsNext(piece.key.slice(match.index + match[0].length)));
  if (about) {
    setTime(state, Number(about[1]) * 60, true);
    state.unsure.add("time");
  }
  // "zadzwonić do Oli i jutro do Kasi": the day may be only of what comes after "i".
  if (state.dayGiven && new RegExp(`[a-z]\\s+(?:i|oraz|a)\\s+${readMark}`).test(piece.key)) {
    state.unclear = true;
    state.unsure.add("day");
  }
  // The net under all of the above: a trace of time that nothing took ("18 stycznia przeniesione na 25 stycznia",
  // "trzynastego w piątek", "6:12 powrót 18:40") means that what was read may be the wrong part of it.
  if (state.dayGiven && dayTrace.test(piece.key)) {
    state.unclear = true;
    state.unsure.add("day");
  }
  if (state.time !== null && hourTrace.test(piece.key)) {
    state.unclear = true;
    state.unsure.add("time");
  }
  if (/\b(?:albo|lub|ewentualnie|wzglednie)\b/.test(piece.key) && (state.dayGiven || state.time !== null)) {
    state.unclear = true;
    state.unsure.add(state.time !== null ? "time" : "day");
  }
  // What was covered begins with "do" and gave the day.
  state.deadline = state.dayGiven && [...original.matchAll(/\bdo\s/g)].some(({ index }) => piece.key[index] === readMark)
    && !(state.endTime !== null && state.time !== null);
  if (state.repeat) {
    const start = state.day ?? today;
    // "co tydzień" without a weekday repeats on the day it starts.
    state.repeat = state.repeat.frequency === "weekly" && !state.repeat.weekdays ? { ...state.repeat, weekdays: [isoWeekday(start)] } : state.repeat;
    state.day = firstDay(start, state.repeat);
  }
  const { today: _today, now: _now, ...when } = state;
  return when;
}
