# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Pierwsi użytkownicy Life OS to Damian i drugi domownik. Korzystają z aplikacji, żeby na co dzień organizować własne zadania i wspólne sprawy domu, a w skali miesiąca planować budżet i sprawdzać wydatki gospodarstwa.

## Product Purpose

Life OS pomaga domownikom szybko ustalić, co jest do zrobienia i jakie wydatki ma dom. Każda osoba może prowadzić własną listę zadań, a obie widzą wspólne zadania, plan budżetu i zapisane zakupy gospodarstwa.

## Positioning

Jedno konto daje dostęp do przestrzeni prywatnej i, po dołączeniu do gospodarstwa, do jego przestrzeni wspólnej. Użytkownik może zobaczyć obie listy zadań obok siebie. Każda lista zachowuje własny zakres dostępu, a wspólne finanse są dostępne w kontekście wybranego gospodarstwa.

## Operating Context

- Life OS jest polskojęzyczną aplikacją webową projektowaną z myślą o obsłudze na telefonie. Obecna wersja służy do pracy lokalnej. Zaproszenia i linki weryfikacyjne można przetestować w Mailpit.
- Pulpit (`/`) otwiera się po zalogowaniu. Domyślnie pokazuje zadania zaległe i dzisiejsze, krótkie podsumowanie budżetu i listę zakupów. Pozwala szybko dodać zadanie, a w gospodarstwie także wydatek. „Dostosuj” pozwala wybrać karty i ich kolejność. Szczegóły wspólnej puli, wykorzystanie limitów i cele można włączyć dodatkowo. Karta „Najbliższe 7 dni” zbiera z kalendarza wydarzenia, zadania i terminy z zapasów na najbliższy tydzień, także bez gospodarstwa (wtedy same prywatne). Układ należy do konta i obowiązuje we wszystkich gospodarstwach. Powitanie, szybkie akcje i „Na dziś” są stałe.
- Ekran „Zadania” grupuje wpisy w sekcje „Zaległe”, „Dziś”, „Jutro”, „Ten tydzień”, „Później”, „Bez terminu” i „Ukończone”. „Dziś” wynika ze strefy `Europe/Warsaw`. Widok można filtrować przez „Wszystkie”, „Prywatne” i „Wspólne”.
- Ekran „Przepisy” (`/przepisy`) to wspólna książka kucharska gospodarstwa: lista z wyszukiwaniem po nazwie i składniku, strona przepisu z przeliczaniem porcji i krokami oraz edytor, do którego można wkleić listę składników. Z przepisu można dodać wybrane składniki do listy zakupów w ilościach dla wybranych porcji.
- Ekran „Jadłospis” (`/jadlospis`) to wspólny plan posiłków gospodarstwa na tydzień: siedem dni po cztery posiłki (śniadanie, obiad, kolacja, przekąska). Na szerokim ekranie przepisy przeciąga się na siatkę tygodnia, a zaplanowane dania między dniami i w obrębie posiłku. Na telefonie dni są jeden pod drugim, a dania dodaje i przenosi się wyborem dnia i posiłku w arkuszu. Danie może pochodzić z przepisu albo mieć tylko nazwę („Pizza na mieście”), ma własne porcje i krótką notatkę. „Do listy zakupów” zbiera składniki dań z tygodnia w ilościach na zaplanowane porcje, scala je po nazwie zakupowej i odejmuje to, co jest w zapasach; domownik zaznacza wiersze i poprawia ilości, zanim cokolwiek trafi na listę. Dania już dodane są pomijane, a ponowne dodanie tego samego tygodnia wymaga zaznaczenia „Uwzględnij już dodane”. Na Pulpicie można włączyć kartę „Dziś w jadłospisie”. Tydzień (albo dwa) można zaimportować z pliku JSON w formacie `life-os/jadlospis`, który przygotowuje piątkowe zadanie w ChatGPT: domownik wgrywa plik lub wkleja jego treść, sprawdza podgląd z oznaczeniem nowych przepisów, przepisów z książki i dań bez przepisu, decyduje, które nowe przepisy dodać do książki, i czy dopisać dania do już zaplanowanych, czy je zastąpić. Dopiero zatwierdzenie zapisuje plan.
- Ekran „Zakupy” (`/zakupy`) to jedna wspólna lista gospodarstwa, używana w sklepie jedną ręką: szybkie dopisywanie („mleko 2 l”), działy w kolejności sklepu, odhaczanie dotknięciem wiersza i zwinięta sekcja „Kupione”. Otwarta lista sama się odświeża, więc domownicy w sklepie widzą nawzajem swoje odhaczenia. Skrót listy z szybkim dopisywaniem jest domyślnie widoczny na Pulpicie. Przed „Wyczyść kupione” można przenieść wybrane kupione pozycje do zapasów („Przenieś do zapasów”), poprawiając kupioną ilość i dopisując termin; nic nie trafia do zapasów samo, a powtórzone przeniesienie nie zwiększa stanu drugi raz.
- Ekran „Zapasy” (`/zapasy`) pokazuje, co gospodarstwo ma w domu, według miejsc: Lodówka, Zamrażarka, Szafka, Inne. Szybkie dodawanie („jajka 10”) przyjmuje opcjonalny termin ważności i miejsce. Przyciski − i + zmieniają stan od razu, a minus zabiera najpierw z partii o najbliższym terminie. Sekcja „Termin się kończy” na górze zbiera produkty po terminie i z terminem w ciągu 7 dni. Zużyte produkty czekają w zwiniętej sekcji „Skończyło się”, skąd można je dodać do listy zakupów. Otwarty ekran sam się odświeża. Na Pulpicie można włączyć kartę „Zapasy: termin się kończy” z tymi samymi produktami.
- „Przegląd zapasów” (`/zapasy/przeglad`, przycisk w nagłówku Zapasów) to cotygodniowe sprawdzenie przy lodówce: w jednym widoku poprawia się ilości kilku partii, zeruje zużyte i dopisuje brakujące produkty (jedna linia to jeden produkt), a „Zapisz przegląd” zapisuje wszystko razem. Licznik „Zmienione: N” pokazuje, ile pozycji się zmieni, a wyjście z niezapisanymi zmianami wymaga potwierdzenia.
- Do strony `/gospodarstwo` prowadzi „Ustawienia gospodarstwa” w przełączniku. Osoba bez gospodarstwa wybiera „Utwórz gospodarstwo”.
- Budżet gospodarstwa jest planowany na miesiąc w PLN. Domownicy ustalają planowane wpłaty i limity kategorii, zapisują zakupy opłacone prywatnie lub ze wspólnej puli i porównują wydatki z limitami. Domyślna data i miesiąc budżetu wynikają ze strefy `Europe/Warsaw`.

## Capabilities and Constraints

- Zadanie dziedziczy widoczność z listy. Zadania prywatne widzi właściciel konta, a zadania wspólne i budżet widzą aktywni członkowie danego gospodarstwa. Właściciel gospodarstwa zarządza zaproszeniami i członkostwem. Dołączenie wymaga potwierdzenia zaproszonego adresu e-mail.
- Zadania można edytować, kończyć, przywracać do zrobienia i trwale usuwać po potwierdzeniu. Edycja obejmuje tytuł i zaplanowany dzień, a w zadaniach wspólnych także osobę. Nowe przypisanie wymaga aktywnego członkostwa. Istniejące przypisanie pozostaje z dopiskiem „nie jest już domownikiem” po odebraniu członkostwa.
- Przepisy należą wyłącznie do gospodarstwa i widzą je jego aktywni członkowie. Każdy domownik może dodać, edytować i trwale usunąć przepis po potwierdzeniu. Przeliczenie porcji na stronie przepisu niczego nie zapisuje.
- Jadłospis należy do gospodarstwa i widzą go jego aktywni członkowie. Każdy domownik może dodawać, przenosić, zmieniać i usuwać dania; przy jednoczesnych zmianach wygrywa ostatni zapis. Usunięcie przepisu zostawia zaplanowane danie z samą nazwą. Tydzień liczy się od poniedziałku, a „dziś” wynika ze strefy `Europe/Warsaw`.
- Import jadłospisu przyjmuje jeden plik JSON do 256 KB z 1–14 dniami i do 40 przepisami, sprawdza go w całości przed podglądem i zapisuje wszystko albo nic. Ten sam podgląd można zatwierdzić tylko raz; powtórne wysłanie zwraca „Ten import był już zapisany.”. Format jest wersjonowany (`version: 1`), a nieznane pola są pomijane, żeby zadanie w ChatGPT mogło dodawać własne.
- Lista zakupów należy do gospodarstwa (jedna na gospodarstwo) i nie przechowuje cen. Pozycja o tej samej nazwie i jednostce się sumuje, różne jednostki zostają osobno. Nazwa na liście może różnić się od nazwy w przepisie („dyni” → „dynia”). Zapamiętana nazwa należy do składnika przepisu i podpowiada się przy kolejnym dodaniu, a sam przepis pozostaje bez zmian. Po „Wyczyść kupione” aplikacja tylko proponuje wydatek (Żywność, dziś, „Zakupy spożywcze”, kwota od domownika) i niczego nie zapisuje w budżecie bez potwierdzenia.
- Zapasy należą do gospodarstwa i widzą je jego aktywni członkowie. Produkt to nazwa z jednostką. Ten sam produkt z różnymi terminami to osobne partie. Każdą partię można edytować (ilość, miejsce, termin) i usunąć po potwierdzeniu. Zapis partii sprawdza jej wersję: gdy ktoś zmienił ją w międzyczasie, aplikacja pokazuje zapisane wartości i nic nie nadpisuje bez ponownego zapisu. Produkt zużyty do zera zostaje widoczny, dopóki ktoś go nie usunie. „Dziś” dla terminów wynika ze strefy `Europe/Warsaw`. Przegląd zapisuje tylko partie, których ilość różni się od tej z chwili otwarcia, i nie nadpisuje partii zmienionej w międzyczasie przez kogoś innego: pozostałe zmiany się zapisują, a przy tej partii domownik widzi obecną wartość i swoją oraz wybiera „Zostaw ich wartość” albo „Zapisz moją”. Powtórzone wysłanie tego samego przeglądu niczego nie zmienia drugi raz. Kupione pozycje z listy zakupów trafiają do zapasów tylko po „Przenieś do zapasów”, a powtórzone przeniesienie nie zwiększa stanu drugi raz.
- Kalendarz (`/kalendarz`) czyta dane modułów: zadania z zaplanowanym dniem, dania z jadłospisu, terminy ważności z zapasów i dzienne sumy wydatków. Prywatne zadania widzi wyłącznie ich właściciel; bez gospodarstwa lub bez dostępu do niego kalendarz pokazuje same prywatne zadania i wydarzenia. Widoki miesiąca, tygodnia i agendy (14 dni), filtr rodzajów i otwarty dzień są zapisane w adresie, a „dziś” wynika ze strefy `Europe/Warsaw`. Z panelu dnia można dodać zadanie na ten dzień.
- Własne wydarzenia kalendarza mają dzień, opcjonalną godzinę początku i końca (czas lokalny, bez strefy czasowej), tytuł, miejsce i notatkę. Wydarzenie „Wspólne” należy do gospodarstwa i widzą je oraz edytują wszyscy aktywni domownicy; „Prywatne” widzi i zmienia tylko autor. W gospodarstwie domyślne jest „Wspólne”, bez gospodarstwa jedyne możliwe jest „Prywatne”. Dodaje się je z nagłówka kalendarza albo z panelu dnia, edytuje i usuwa (z potwierdzeniem) w panelu dnia. W dniu najpierw stoją wydarzenia z godziną, potem całodniowe, potem zadania. Bez powtarzania i przypomnień; kanał ICS / Google, wydarzenia cykliczne i przypomnienia są na później.
- Domownicy mogą edytować wspólny plan. Przy zapisie aplikacja sprawdza jego wersję i skład gospodarstwa. Kwoty zaplanowane dla byłych domowników pozostają w planach właściwych miesięcy i wliczają się do ich sum.
- Kategorie budżetu są predefiniowane. Wpis wydatku zawiera opis, kwotę, kategorię, datę zakupu i źródło płatności. Domownicy mogą rejestrować zakupy także w miesiącu, dla którego jeszcze nie zapisano planu. Kwoty są przechowywane w groszach.
- Każde gospodarstwo ma jedną wspólną pulę. Rzeczywiste wpłaty zwiększają jej saldo, a zakupy z puli je zmniejszają. Bieżące saldo obejmuje wszystkie miesiące, niezależnie od wyświetlanego planu.
- Aktywni domownicy mogą zapisać zwrot od sprzedawcy do pierwotnego źródła płatności. Zwrot obniża wydatki w miesiącu otrzymania. Anulowanie omyłkowego zakupu bez zwrotów odwraca koszt w miesiącu zakupu i zachowuje powód w historii. Obie operacje dopisują zdarzenia do księgi.
- Trend wydatków netto obejmuje sześć miesięcy i można go filtrować według kategorii. Domownicy mogą planować odkładanie na wspólne cele i rezerwować na nie środki ze wspólnej puli.
- Dostęp do konta można odzyskać jednorazowym linkiem przesłanym na adres konta. Ustawienie nowego hasła kończy dotychczasowe sesje.
- Pilotaż z danymi osobistymi wymaga weryfikacji konfiguracji hostingu, poczty i dostępu do bazy.

## Evidence on Hand

- [README](README.md) opisuje uruchomienie i moduły, a [docs/](docs/) szczegóły każdego modułu i [proces rozwoju](docs/rozwoj.md). [Testy przeglądarkowe](tests/e2e/) obejmują wszystkie moduły: zadania, gospodarstwo i zaproszenia, odzyskiwanie konta, budżet, Pulpit, przepisy, zakupy, zapasy, jadłospis z importem i kalendarz. [Testy integracyjne](tests/integration/) sprawdzają zakresy dostępu w bazie dla zadań, budżetu, Pulpitu, kuchni, zapasów, jadłospisu i kalendarza.
- [Technical Foundation v1.0](https://docs.google.com/document/d/14OiAR1G6j43y2NEpuTSEJg9v-VGCwgcxsY8jlg06eK4/edit) (dokument prywatny) zawiera zatwierdzone decyzje o platformie, tożsamości i zakresach dostępu. [Database Design v1.2](https://docs.google.com/document/d/1-HoP4QaanKI9KvacDNmVJ73Kn5ycl2y_aAhqIlmGOpo/edit) (dokument prywatny) opisuje proponowany model finansów. Zakres działającej wersji wynika z kodu i README.

## Product Principles

1. Ułatwiaj sprawdzenie, które zadania są do zrobienia i ile dom wydał w wybranym miesiącu.
2. Opieraj widoczność danych prywatnych na własności konta, a danych gospodarstwa na aktualnym członkostwie.
3. Rozróżniaj planowane wpłaty i limity, rzeczywiste koszty domu oraz źródło ich finansowania.
