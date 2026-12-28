/** What can come, in the order of the settings. A new kind needs an entry here and its source (`sources/index.ts`), no migration. */
export const noticeKinds = [
  { kind: "digest", label: "Poranny skrót", hint: "Zadania na dziś i zaległe, wydarzenia, opłaty, jadłospis i kończące się terminy zapasów. Gdy nic nie ma, nie przychodzi." },
  { kind: "task", label: "Zadania z godziną", hint: "O godzinie zadania, chyba że w zadaniu wybrano inaczej." },
  { kind: "event", label: "Wydarzenia z godziną", hint: "15 minut wcześniej, chyba że w wydarzeniu wybrano inaczej." },
  { kind: "bill", label: "Stałe opłaty", hint: "Dzień przed terminem o 18:00. Bez kwot. Zaległe i dzisiejsze są też w porannym skrócie." },
  { kind: "assigned", label: "Zadania dla mnie", hint: "Gdy ktoś przypisze Ci zadanie albo przyjdzie Twoja kolej." },
] as const;
export type NoticeKind = (typeof noticeKinds)[number]["kind"];
