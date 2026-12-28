import { mark, score } from "../query";
import { best, type SearchSource } from "../source";

type Screen = { title: string; path: string; hash?: string; /** Other words people use for it. */ words: string; about: string };

const screens: Screen[] = [
  { title: "Pulpit", path: "/", words: "start główny ekran karty", about: "dzień na jednym ekranie" },
  { title: "Kalendarz", path: "/kalendarz", words: "wydarzenia terminy agenda miesiąc tydzień", about: "wydarzenia, zadania i terminy" },
  { title: "Subskrypcja kalendarza", path: "/kalendarz/subskrypcja", words: "ics google apple outlook link telefon", about: "kalendarz w innym programie" },
  { title: "Przegląd tygodnia", path: "/przeglad", words: "planowanie niedziela podsumowanie układanie", about: "zadania, obiady i zakupy na tydzień" },
  { title: "Zadania", path: "/zadania", words: "lista rzeczy do zrobienia todo", about: "prywatne i wspólne" },
  { title: "Budżet", path: "/budzet", words: "pieniądze podsumowanie miesiąc kategorie", about: "miesiąc domu" },
  { title: "Wydatki", path: "/budzet?widok=wydatki", words: "paragon zakup historia", about: "Budżet" },
  { title: "Stałe opłaty", path: "/budzet?widok=oplaty", words: "rachunki czynsz abonament prąd", about: "Budżet" },
  { title: "Cele oszczędzania", path: "/budzet?widok=cele", words: "oszczędności wspólna pula wpłata", about: "Budżet" },
  { title: "Plan budżetu", path: "/budzet?widok=plan", words: "limity limit", about: "Budżet" },
  { title: "Jadłospis", path: "/jadlospis", words: "posiłki obiad plan menu", about: "posiłki na tydzień" },
  { title: "Zakupy", path: "/zakupy", words: "lista zakupów sklep paragon", about: "wspólna lista" },
  { title: "Ceny", path: "/zakupy/ceny", words: "ceny produktów paragon sklep najtaniej ile kosztuje", about: "Zakupy" },
  { title: "Zapasy", path: "/zapasy", words: "lodówka spiżarnia produkty ważność", about: "co jest w domu" },
  { title: "Przegląd zapasów", path: "/zapasy/przeglad", words: "lodówka spis", about: "Zapasy" },
  { title: "Przepisy", path: "/przepisy", words: "książka kucharska dania gotowanie", about: "wspólna książka" },
  { title: "Co ugotować z tego, co mam", path: "/przepisy?widok=z-zapasow", words: "zapasy składniki pomysł", about: "Przepisy" },
  { title: "Konto", path: "/konto", hash: "dane", words: "profil imię e-mail email adres dane ustawienia", about: "imię i adres e-mail" },
  { title: "Wygląd", path: "/konto", hash: "wyglad", words: "motyw ciemny jasny tryb nocny dark mode kolory ustawienia", about: "Konto" },
  { title: "Hasło", path: "/konto", hash: "haslo", words: "zmiana hasła zmień logowanie bezpieczeństwo ustawienia", about: "Konto" },
  { title: "Urządzenia", path: "/konto", hash: "urzadzenia", words: "sesje zalogowane wyloguj bezpieczeństwo ustawienia", about: "Konto" },
  { title: "Powiadomienia", path: "/konto", hash: "powiadomienia", words: "przypomnienia push cisza ustawienia", about: "Konto" },
  { title: "Eksport danych", path: "/konto", hash: "eksport", words: "kopia pobierz plik json backup ustawienia", about: "Konto" },
  { title: "Gospodarstwo", path: "/gospodarstwo", words: "domownicy zaproszenie zaproś osoby rodzina ustawienia", about: "domownicy i zaproszenia" },
  { title: "Nowe gospodarstwo", path: "/gospodarstwo", hash: "nowe-gospodarstwo", words: "utwórz dom", about: "Gospodarstwo" },
];

/** The app's own screens and settings, by name and by what people call them. No database. */
export const screenSource: SearchSource = {
  kind: "screen",
  householdOnly: false,
  async find({ query, titlesOnly, householdId, limit }) {
    return best(screens, ({ title, words }) => score(query, title, titlesOnly ? [] : [words]), limit, ({ title, path, hash, about }, rank) => {
      const [pathname, search] = path.split("?");
      const params = new URLSearchParams(search);
      if (householdId) params.set("dom", householdId);
      return { rank, id: `${path}#${hash ?? ""}`, title: mark(query, title), details: [about], href: `${pathname}${params.size > 0 ? `?${params}` : ""}${hash ? `#${hash}` : ""}` };
    });
  },
};
