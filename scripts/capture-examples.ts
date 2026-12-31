import type { CategoryCode } from "../src/modules/budget/plan";
import type { IngredientUnit } from "../src/modules/kitchen/vocabulary";
import type { PantryLocation } from "../src/modules/pantry/vocabulary";
import type { CaptureContext, CaptureField, CaptureKind } from "../src/modules/capture/types";

/**
 * Polish sentences for "Dodaj cokolwiek" with what they should become. The rules are tested on them (`capture-rules.test.ts`)
 * and `pnpm run capture:try` runs them on the configured model. `rules: "ask"`: the rules must not decide on their own.
 */
export type ExpectedEntry = {
  kind: CaptureKind;
  text: string;
  day?: string;
  time?: string;
  end?: string;
  /** frequency:interval:weekdays */
  repeat?: string;
  person?: "ania" | "olek";
  amount?: string;
  category?: CategoryCode;
  quantity?: number;
  unit?: IngredientUnit;
  /** What one package holds: "500 g". */
  package?: string;
  location?: PantryLocation;
  expiresOn?: string;
  private?: true;
  /** Fields the card must mark "sprawdź" when the rules read it; other marks are allowed. For the model they do not count. */
  check?: CaptureField[];
};
export type CaptureExample = { text: string; expect: ExpectedEntry[]; rules?: "ask" };

/** A Wednesday morning, just after New Year. */
export const exampleContext: CaptureContext = {
  today: "2027-01-06", now: "10:00", household: true,
  people: [{ userId: "ania", name: "Anna Testowa" }, { userId: "olek", name: "Olek Testowy" }],
};
const [today, tomorrow, thursday, friday, saturday] = ["2027-01-06", "2027-01-07", "2027-01-07", "2027-01-08", "2027-01-09"];

export const captureExamples: CaptureExample[] = [
  // Only for its author.
  { text: "prywatnie kupić prezent dla Ani", expect: [{ kind: "task", text: "Kupić prezent dla Ani", private: true }] },
  { text: "zadzwonić do banku, jutro oddać książki, prywatnie", expect: [{ kind: "task", text: "Zadzwonić do banku" }, { kind: "task", text: "Oddać książki", day: tomorrow, private: true }] },
  { text: "prywatne: jutro 17 dentysta, zadzwonić do banku", expect: [
    { kind: "event", text: "Dentysta", day: tomorrow, time: "17:00", private: true }, { kind: "task", text: "Zadzwonić do banku", private: true },
  ] },
  { text: "zadzwonić do banku (tylko dla mnie)", expect: [{ kind: "task", text: "Zadzwonić do banku", private: true }] },
  { text: "zadzwonić do prywatnej przychodni", expect: [{ kind: "task", text: "Zadzwonić do prywatnej przychodni" }] },
  // Many things at once.
  {
    text: "jutro 17 dentysta, kup mleko i chleb, 45 zł paliwo, co tydzień podlać kwiaty",
    expect: [
      { kind: "event", text: "Dentysta", day: tomorrow, time: "17:00" }, { kind: "shopping", text: "mleko" }, { kind: "shopping", text: "chleb" },
      { kind: "expense", text: "Paliwo", amount: "45", category: "transport", day: today }, { kind: "task", text: "Podlać kwiaty", day: today, repeat: "weekly:1:3" },
    ],
  },
  { text: "kup mleko i zadzwoń do mamy", expect: [{ kind: "shopping", text: "mleko" }, { kind: "task", text: "Zadzwoń do mamy" }] },
  { text: "Kup chleb. Jutro oddać książki.", expect: [{ kind: "shopping", text: "chleb" }, { kind: "task", text: "Oddać książki", day: tomorrow }] },
  {
    text: "zakupy: masło, jajka 10, papier toaletowy",
    expect: [{ kind: "shopping", text: "masło" }, { kind: "shopping", text: "jajka", quantity: 10 }, { kind: "shopping", text: "papier toaletowy" }],
  },
  { text: "- mleko\n- chleb\n- 2 kg ziemniaków", expect: [{ kind: "shopping", text: "mleko" }, { kind: "shopping", text: "chleb" }, { kind: "shopping", text: "ziemniaki", quantity: 2, unit: "kg" }] },
  { text: "45 zł paliwo, 23,50 zł pizza", expect: [{ kind: "expense", text: "Paliwo", amount: "45", day: today }, { kind: "expense", text: "Pizza", amount: "23,50", category: "food", day: today }] },
  { text: "jutro, 17:30, wywiadówka", expect: [{ kind: "event", text: "Wywiadówka", day: tomorrow, time: "17:30" }] },

  // Shopping.
  { text: "kup mleko 2 l", expect: [{ kind: "shopping", text: "mleko", quantity: 2, unit: "l" }] },
  { text: "10 jajek", expect: [{ kind: "shopping", text: "jajka", quantity: 10 }] },
  { text: "mleko 3,2%", expect: [{ kind: "shopping", text: "mleko 3,2%" }] },
  { text: "kup białą czekoladę, wodę, kawę", expect: [{ kind: "shopping", text: "biała czekolada" }, { kind: "shopping", text: "woda" }, { kind: "shopping", text: "kawa" }] },
  { text: "kupic maslo i 6 bulek", expect: [{ kind: "shopping", text: "maslo" }, { kind: "shopping", text: "bułki", quantity: 6 }] },
  { text: "kup pół litra oleju", expect: [{ kind: "shopping", text: "olej", quantity: 0.5, unit: "l" }] },
  { text: "2 x mleko", expect: [{ kind: "shopping", text: "mleko", quantity: 2 }] },
  { text: "skończyło się mleko", expect: [{ kind: "shopping", text: "mleko" }] },
  { text: "dopisz do listy proszek do prania", expect: [{ kind: "shopping", text: "proszek do prania" }] },
  { text: "kup bułki z serem i szynką", expect: [{ kind: "shopping", text: "bułki z serem i szynką" }], rules: "ask" },
  { text: "kup coś na obiad", expect: [{ kind: "shopping", text: "coś na obiad" }], rules: "ask" },
  { text: "kup prezent dla mamy do soboty", expect: [{ kind: "task", text: "Kup prezent dla mamy", day: saturday }], rules: "ask" },
  { text: "kupić mleko jutro", expect: [{ kind: "task", text: "Kupić mleko", day: tomorrow }], rules: "ask" },

  // Expenses.
  { text: "45 zł paliwo", expect: [{ kind: "expense", text: "Paliwo", amount: "45", category: "transport", day: today }] },
  { text: "paliwo 45,50zl", expect: [{ kind: "expense", text: "Paliwo", amount: "45,50", category: "transport", day: today }] },
  { text: "wczoraj 120 zł biedronka", expect: [{ kind: "expense", text: "Biedronka", amount: "120", category: "food", day: "2027-01-05" }] },
  { text: "wydałam 60 zł na leki", expect: [{ kind: "expense", text: "Leki", amount: "60", category: "other", day: today }] },
  { text: "zapłaciłem 1 200 zł za czynsz", expect: [{ kind: "expense", text: "Czynsz", amount: "1200", category: "housing", day: today }] },
  { text: "bilet miesięczny 110 pln", expect: [{ kind: "expense", text: "Bilet miesięczny", amount: "110", category: "transport", day: today }] },
  { text: "zapłacić 200 zł za prąd do piątku", expect: [{ kind: "task", text: "Zapłacić 200 zł za prąd", day: friday }] },
  { text: "kupiłem buty za 250 zł", expect: [{ kind: "expense", text: "Buty", amount: "250", category: "other", day: today }] },
  { text: "bilety do teatru 2 x 60 zł", expect: [{ kind: "expense", text: "Bilety do teatru", amount: "120", category: "other", day: today }], rules: "ask" },
  { text: "dostałem 200 zł od babci", expect: [{ kind: "task", text: "Dostałem 200 zł od babci" }], rules: "ask" },
  { text: "oddać Olkowi 50 zł", expect: [{ kind: "task", text: "Oddać Olkowi 50 zł" }] },
  { text: "przelew 300 zł za kolonie", expect: [{ kind: "task", text: "Przelew 300 zł za kolonie" }], rules: "ask" },
  { text: "jutro 45 zł kino", expect: [{ kind: "task", text: "45 zł kino", day: tomorrow }], rules: "ask" },

  // Events.
  { text: "jutro 17 dentysta", expect: [{ kind: "event", text: "Dentysta", day: tomorrow, time: "17:00" }] },
  { text: "spotkanie 12-14", expect: [{ kind: "event", text: "Spotkanie", day: today, time: "12:00", end: "14:00" }] },
  { text: "spotkanie za pięć dwunasta", expect: [{ kind: "event", text: "Spotkanie", day: today, time: "11:55" }] },
  { text: "w piątek o 18 trening", expect: [{ kind: "event", text: "Trening", day: friday, time: "18:00" }] },
  { text: "fryzjer w pt 16", expect: [{ kind: "event", text: "Fryzjer", day: friday, time: "16:00" }] },
  { text: "10 stycznia o 12 obiad u mamy", expect: [{ kind: "event", text: "Obiad u mamy", day: "2027-01-10", time: "12:00" }] },
  { text: "10.01 urodziny babci", expect: [{ kind: "event", text: "Urodziny babci", day: "2027-01-10", repeat: "yearly:1:" }] },
  { text: "za tydzień wizyta u ortodonty 15:30", expect: [{ kind: "event", text: "Wizyta u ortodonty", day: "2027-01-13", time: "15:30" }] },
  { text: "jturo dentysta o 8", expect: [{ kind: "event", text: "Dentysta", day: tomorrow, time: "08:00" }] },
  { text: "jutro lekarz o ósmej rano", expect: [{ kind: "event", text: "Lekarz", day: tomorrow, time: "08:00" }] },
  { text: "dziś 19 mecz", expect: [{ kind: "event", text: "Mecz", day: today, time: "19:00" }] },
  { text: "egzamin 22 lutego 2027 r. 9.00", expect: [{ kind: "event", text: "Egzamin", day: "2027-02-22", time: "09:00" }] },
  { text: "co wtorek 18 basen", expect: [{ kind: "event", text: "Basen", day: "2027-01-12", time: "18:00", repeat: "weekly:1:2" }] },
  { text: "we wtorki i czwartki angielski 16:00-17:00", expect: [{ kind: "event", text: "Angielski", day: thursday, time: "16:00", end: "17:00", repeat: "weekly:1:24" }] },
  { text: "wyjazd 12-14 lutego", expect: [{ kind: "event", text: "Wyjazd 12-14 lutego", day: "2027-02-12" }] },
  { text: "zebranie w szkole czwartek 17.30", expect: [{ kind: "event", text: "Zebranie w szkole", day: thursday, time: "17:30" }] },
  { text: "Ania dentysta w piątek 9:15", expect: [{ kind: "event", text: "Ania dentysta", day: friday, time: "09:15" }] },
  { text: "kawa z Olą w czwartek 17", expect: [{ kind: "event", text: "Kawa z Olą", day: thursday, time: "17:00" }], rules: "ask" },

  // Tasks.
  { text: "zadzwonic do lekarza jutro o 9:30", expect: [{ kind: "task", text: "Zadzwonic do lekarza", day: tomorrow, time: "09:30" }] },
  { text: "umyć okna i podłogę", expect: [{ kind: "task", text: "Umyć okna i podłogę" }] },
  { text: "jutro rano wynieść śmieci", expect: [{ kind: "task", text: "Wynieść śmieci rano", day: tomorrow }] },
  { text: "co 2 tygodnie odkurzyć auto", expect: [{ kind: "task", text: "Odkurzyć auto", day: today, repeat: "weekly:2:3" }] },
  { text: "co miesiąc 10 zapłacić czynsz", expect: [{ kind: "task", text: "Zapłacić czynsz", day: "2027-01-10", repeat: "monthly:1:" }] },
  { text: "opłacić przedszkole 10-go każdego miesiąca", expect: [{ kind: "task", text: "Opłacić przedszkole", day: "2027-01-10", repeat: "monthly:1:" }] },
  { text: "wymienić opony do końca listopada", expect: [{ kind: "task", text: "Wymienić opony do końca listopada" }], rules: "ask" },
  { text: "muszę jutro odebrać paczkę", expect: [{ kind: "task", text: "Odebrać paczkę", day: tomorrow }] },
  { text: "codziennie nakarmić kota", expect: [{ kind: "task", text: "Nakarmić kota", day: today, repeat: "daily:1:" }] },
  { text: "co drugi wtorek wystawić śmieci", expect: [{ kind: "task", text: "Wystawić śmieci", day: "2027-01-12", repeat: "weekly:2:2" }] },
  { text: "za godzinę wyjąć ciasto", expect: [{ kind: "task", text: "Wyjąć ciasto", day: today, time: "11:00" }] },
  { text: "za 2 dni podlac paprotke", expect: [{ kind: "task", text: "Podlac paprotke", day: friday }] },
  { text: "odebrac pranie pojutrze do 18", expect: [{ kind: "task", text: "Odebrac pranie", day: friday, time: "18:00" }] },
  { text: "w poniedziałek oddać auto do mechanika", expect: [{ kind: "task", text: "Oddać auto do mechanika", day: "2027-01-11" }] },
  { text: "zadzwonić na 600 700 800", expect: [{ kind: "task", text: "Zadzwonić na 600 700 800" }] },
  { text: "Ania odbierze paczkę", expect: [{ kind: "task", text: "Ania odbierze paczkę", person: "ania" }] },
  { text: "Olek: jutro wyprowadzić psa", expect: [{ kind: "task", text: "Wyprowadzić psa", person: "olek", day: tomorrow }] },
  { text: "zadzwonić do Ani", expect: [{ kind: "task", text: "Zadzwonić do Ani" }] },
  { text: "zadzwonić do mamy, jak wróci z pracy", expect: [{ kind: "task", text: "Zadzwonić do mamy, jak wróci z pracy" }], rules: "ask" },
  { text: "w przyszłym tygodniu umówić przegląd auta", expect: [{ kind: "task", text: "W przyszłym tygodniu umówić przegląd auta" }], rules: "ask" },
  { text: "nie kupuj mleka", expect: [{ kind: "task", text: "Nie kupuj mleka" }], rules: "ask" },
  { text: "zapłacić za miesiąc z góry", expect: [{ kind: "task", text: "Zapłacić za miesiąc z góry" }], rules: "ask" },

  // The pantry.
  { text: "do zapasów ryż 2 opak. po 500 g, mleko 2x1,5 l", expect: [
    { kind: "pantry", text: "ryż", quantity: 2, unit: "opak", package: "500 g" }, { kind: "pantry", text: "mleko", quantity: 2, unit: "opak", package: "1.5 l" },
  ] },
  { text: "w szafce makaron 3 paczki po 400 g", expect: [{ kind: "pantry", text: "makaron", quantity: 3, unit: "opak", package: "400 g", location: "szafka" }] },
  { text: "do zapasów dwie paczki ryżu po 1 kg", expect: [{ kind: "pantry", text: "ryż", quantity: 2, unit: "opak", package: "1 kg" }] },
  { text: "do zapasów ryż 1 kg po 500 g", expect: [{ kind: "pantry", text: "ryż", quantity: 1, unit: "kg", check: ["quantity"] }] },
  // The shopping list has no package sizes: all of it together.
  { text: "kup mleko 2x1 l, ryż 2 opak. po 500 g", expect: [{ kind: "shopping", text: "mleko", quantity: 2, unit: "l" }, { kind: "shopping", text: "ryż", quantity: 1, unit: "kg" }] },
  { text: "do zapasów ryż 1 kg, makaron 2 opak", expect: [{ kind: "pantry", text: "ryż", quantity: 1, unit: "kg" }, { kind: "pantry", text: "makaron", quantity: 2, unit: "opak" }] },
  { text: "w zamrażarce 2 kg mięsa", expect: [{ kind: "pantry", text: "mięso", quantity: 2, unit: "kg", location: "zamrazarka" }] },
  { text: "do lodówki 4 jogurty ważne do 15.01", expect: [{ kind: "pantry", text: "jogurty", quantity: 4, location: "lodowka", expiresOn: "2027-01-15" }] },

  // Traps: what looks like something else.
  { text: "za 5 dwunasta", expect: [{ kind: "task", text: "Za 5 dwunasta" }], rules: "ask" },
  { text: "jutro 10 jajek", expect: [{ kind: "task", text: "10 jajek", day: tomorrow }], rules: "ask" },
  { text: "paczka dla Olka", expect: [{ kind: "task", text: "Paczka dla Olka" }], rules: "ask" },
  { text: "jutro kino 20 z Anią", expect: [{ kind: "event", text: "Kino z Anią", day: tomorrow, time: "20:00" }], rules: "ask" },
  { text: "serwis pralki", expect: [{ kind: "task", text: "Serwis pralki" }], rules: "ask" },
  { text: "jutro 17 osób na obiad", expect: [{ kind: "event", text: "17 osób na obiad", day: tomorrow }] },
  { text: "kup mleko dentysta jutro 17", expect: [{ kind: "shopping", text: "mleko" }, { kind: "event", text: "Dentysta", day: tomorrow, time: "17:00" }], rules: "ask" },
  {
    text: "jutro o 17 mam dentystę a potem trzeba jeszcze kupić chleb i odebrać dzieci ze szkoły bo Ania pracuje",
    expect: [{ kind: "event", text: "Dentysta", day: tomorrow, time: "17:00" }, { kind: "shopping", text: "chleb" }, { kind: "task", text: "Odebrać dzieci ze szkoły", day: tomorrow }], rules: "ask",
  },
  // From the review of the first version: words lost, or one of a few meanings chosen, without a word about it.
  { text: "weterynarz pojutrze 16:15 i kup karmę dla kota", expect: [{ kind: "event", text: "Weterynarz", day: friday, time: "16:15" }, { kind: "shopping", text: "karma dla kota" }] },
  { text: "pediatra 7 stycznia 12:10 i odebrać receptę", expect: [{ kind: "event", text: "Pediatra", day: thursday, time: "12:10" }, { kind: "task", text: "Odebrać receptę", check: ["day"] }] },
  { text: "fryzjer w piątek o 12 i manicure w sobotę o 15", expect: [{ kind: "event", text: "Fryzjer", day: friday, time: "12:00" }, { kind: "event", text: "Manicure", day: saturday, time: "15:00" }] },
  { text: "basen 25 zł i lody 18 zł", expect: [{ kind: "expense", text: "Basen", amount: "25", category: "other", day: today }, { kind: "expense", text: "Lody", amount: "18", category: "food", day: today }] },
  { text: "2 bilety do kina 56 zł", expect: [{ kind: "expense", text: "2 bilety do kina", amount: "56", category: "other", day: today }] },
  { text: "bilet na festiwal 280 zł", expect: [{ kind: "expense", text: "Bilet na festiwal", amount: "280", category: "other", day: today, check: ["category"] }] },
  { text: "obiad 45 zł", expect: [{ kind: "expense", text: "Obiad", amount: "45", category: "food", day: today }] },
  { text: "gazeta 12 zł", expect: [{ kind: "expense", text: "Gazeta", amount: "12", category: "other", day: today }] },
  { text: "telefon 1200 zł", expect: [{ kind: "expense", text: "Telefon", amount: "1200", category: "bills", day: today, check: ["category"] }] },
  { text: "orlen 250 zł, bp 180 zł", expect: [{ kind: "expense", text: "Orlen", amount: "250", category: "transport", day: today }, { kind: "expense", text: "Bp", amount: "180", category: "transport", day: today }] },
  { text: "shell 200 zł, circle k 90 zł", expect: [{ kind: "expense", text: "Shell", amount: "200", category: "transport", day: today }, { kind: "expense", text: "Circle k", amount: "90", category: "transport", day: today }] },
  { text: "zapłacone 60 zł za angielski", expect: [{ kind: "expense", text: "Angielski", amount: "60", day: today }] },
  { text: "pożyczyłem Markowi 100 zł", expect: [{ kind: "task", text: "Pożyczyłem Markowi 100 zł", check: ["kind"] }], rules: "ask" },
  { text: "oddałem Markowi 50 zł", expect: [{ kind: "task", text: "Oddałem Markowi 50 zł", check: ["kind"] }], rules: "ask" },
  { text: "przelałem 200 zł na konto", expect: [{ kind: "task", text: "Przelałem 200 zł na konto", check: ["kind"] }], rules: "ask" },
  { text: "dałem synowi 30 zł", expect: [{ kind: "task", text: "Dałem synowi 30 zł", check: ["kind"] }], rules: "ask" },
  { text: "pożyczyć Oli 20 zł", expect: [{ kind: "task", text: "Pożyczyć Oli 20 zł" }] },
  { text: "dałam 40 zł za korki z angielskiego", expect: [{ kind: "expense", text: "Korki z angielskiego", amount: "40", day: today }] },
  { text: "kup choinkę za 150 zł", expect: [{ kind: "task", text: "Kup choinkę za 150 zł", check: ["kind"] }], rules: "ask" },
  { text: "czynsz 1450 zł do 10 stycznia", expect: [{ kind: "task", text: "Czynsz 1450 zł", day: "2027-01-10", check: ["kind"] }], rules: "ask" },
  {
    text: "kup 3 jogurty naturalne, 20 dag szynki i 1,5 kg jabłek",
    expect: [{ kind: "shopping", text: "jogurty naturalne", quantity: 3 }, { kind: "shopping", text: "szynka", quantity: 200, unit: "g" }, { kind: "shopping", text: "jabłka", quantity: 1.5, unit: "kg" }],
  },
  { text: "kup 40 dkg sera i 6 kajzerek", expect: [{ kind: "shopping", text: "ser", quantity: 400, unit: "g" }, { kind: "shopping", text: "kajzerki", quantity: 6 }] },
  { text: "trzy opakowania makaronu", expect: [{ kind: "shopping", text: "makaron", quantity: 3, unit: "opak" }] },
  { text: "kup zeszyty w kratkę 5 sztuk", expect: [{ kind: "shopping", text: "zeszyty w kratkę", quantity: 5, unit: "szt" }] },
  { text: "kup lek na kaszel i termometr", expect: [{ kind: "shopping", text: "lek na kaszel", check: ["text"] }, { kind: "shopping", text: "termometr", check: ["text"] }], rules: "ask" },
  { text: "kup mleko albo śmietankę", expect: [{ kind: "shopping", text: "mleko albo śmietanka", check: ["text"] }], rules: "ask" },
  { text: "do zamrażarki 1 kg malin", expect: [{ kind: "pantry", text: "maliny", quantity: 1, unit: "kg", location: "zamrazarka" }] },
  { text: "w szafce kończy się ryż", expect: [{ kind: "shopping", text: "ryż" }], rules: "ask" },
  { text: "pierwszego każdego miesiąca spisać licznik", expect: [{ kind: "task", text: "Spisać licznik", day: "2027-02-01", repeat: "monthly:1:" }] },
  { text: "10. każdego miesiąca zapłacić czynsz", expect: [{ kind: "task", text: "Zapłacić czynsz", day: "2027-01-10", repeat: "monthly:1:" }] },
  { text: "ostatniego dnia miesiąca wysłać raport", expect: [{ kind: "task", text: "Wysłać raport", day: "2027-01-31", repeat: "monthly:1:", check: ["repeat"] }] },
  { text: "codziennie o 21 leki", expect: [{ kind: "task", text: "Leki", day: today, time: "21:00", repeat: "daily:1:" }] },
  { text: "co rano wyprowadzić psa", expect: [{ kind: "task", text: "Wyprowadzić psa rano", day: today, repeat: "daily:1:" }] },
  { text: "co tydzień w środę i piątek basen 18:30", expect: [{ kind: "event", text: "Basen", day: today, time: "18:30", repeat: "weekly:1:35" }] },
  { text: "raz na dwa tygodnie sprzątać akwarium", expect: [{ kind: "task", text: "Sprzątać akwarium", day: today, repeat: "weekly:2:3" }] },
  { text: "urodziny taty 3 marca", expect: [{ kind: "event", text: "Urodziny taty", day: "2027-03-03", repeat: "yearly:1:", check: ["repeat"] }] },
  { text: "urodziny Kuby w sobotę o 15", expect: [{ kind: "event", text: "Urodziny Kuby", day: saturday, time: "15:00" }] },
  { text: "spotkanie z Tomkiem o 18 albo 19", expect: [{ kind: "event", text: "Spotkanie z Tomkiem", day: today, time: "18:00", check: ["time"] }], rules: "ask" },
  { text: "przedłużyć ubezpieczenie auta przed 20 stycznia", expect: [{ kind: "task", text: "Przedłużyć ubezpieczenie auta", day: "2027-01-19", check: ["day"] }] },
  { text: "spotkanie rady 18 stycznia przeniesione na 25 stycznia", expect: [{ kind: "event", text: "Spotkanie rady", day: "2027-01-25", check: ["day"] }], rules: "ask" },
  { text: "zadzwonić do Oli i jutro do Kasi", expect: [{ kind: "task", text: "Zadzwonić do Oli" }, { kind: "task", text: "Zadzwonić do Kasi", day: tomorrow, check: ["day"] }], rules: "ask" },
  { text: "odwołane spotkanie 12.01", expect: [{ kind: "task", text: "Odwołane spotkanie", day: "2027-01-12", check: ["kind"] }], rules: "ask" },
  { text: "przegląd auta do 28 lutego", expect: [{ kind: "task", text: "Przegląd auta", day: "2027-02-28", check: ["kind"] }], rules: "ask" },
  { text: "trzynastego w piątek impreza", expect: [{ kind: "event", text: "Impreza", day: friday, check: ["day"] }], rules: "ask" },
  { text: "wywiadówka czwartek siedemnasta trzydzieści", expect: [{ kind: "event", text: "Wywiadówka", day: thursday, time: "17:30" }] },
  { text: "czekać na kuriera jutro 9-15", expect: [{ kind: "task", text: "Czekać na kuriera (do 15:00)", day: tomorrow, time: "09:00" }] },
  { text: "spotkanie w sprawie działki 8 stycznia między 10 a 12", expect: [{ kind: "event", text: "Spotkanie w sprawie działki", day: friday, time: "10:00", end: "12:00" }] },
  { text: "wycieczka do Krakowa 14.05-16.05", expect: [{ kind: "event", text: "Wycieczka do Krakowa 14.05-16.05", day: "2027-05-14", check: ["day"] }] },
];
