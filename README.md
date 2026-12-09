# Life OS 0.1.0

Pierwsza działająca wersja lokalna. Po założeniu konta i po zalogowaniu otwiera się Pulpit pod adresem `/`. Zadania są pod adresem `/zadania`. Możesz od razu dodawać zadania prywatne, a po utworzeniu gospodarstwa także zadania wspólne. PostgreSQL zachowuje zmiany po odświeżeniu i ponownym zalogowaniu.

## Uruchomienie na Windowsie

Potrzebujesz Node.js 24, pnpm 11.25.0 i uruchomionego Docker Desktop z kontenerami Linux. Polecenia wykonaj w PowerShellu, w folderze projektu.

```powershell
pnpm install --frozen-lockfile
pnpm run setup:env
docker compose up -d --wait db mailpit
pnpm run db:migrate
pnpm dev
```

Otwórz [http://localhost:3000](http://localhost:3000). Wybierz „Utwórz konto” i użyj danych testowych. Jeśli masz już plik `.env`, skopiuj do niego `SMTP_URL` i `MAIL_FROM` z `.env.example`. Do zatrzymania aplikacji użyj Ctrl+C, a do zatrzymania bazy i skrzynki `docker compose stop db mailpit`. Dane bazy pozostają w wolumenie Compose.

## Pulpit

Pulpit wita porą dnia, podaje datę i nazwę gospodarstwa. Przyciski „Dodaj zadanie” i „Dodaj wydatek” otwierają te same formularze co w Zadaniach i Budżecie. „Dodaj wydatek” pojawia się tylko w gospodarstwie. Karta „Na dziś” zbiera zadania zaległe i zaplanowane na dziś.

Domyślnie obok „Na dziś” stoją krótkie podsumowanie budżetu i lista zakupów. Podsumowanie odróżnia pozostały limit miesiąca od środków dostępnych we wspólnej puli. Przy braku planu prowadzi do jego utworzenia. Bez gospodarstwa widać odnośnik „Utwórz gospodarstwo”.

„Dostosuj” w nagłówku Pulpitu pozwala włączyć i wyłączyć karty (także trend wydatków, saldo planu i najbliższe zadania) oraz ułożyć ich kolejność przyciskami „w górę” i „w dół”. Karta „Lista zakupów” pokazuje, ile pozycji zostało do kupienia, do pięciu z nich w kolejności działów i to samo pole szybkiego dopisywania co ekran Zakupy. „Cała lista ›” prowadzi do `/zakupy`. Karta „Zapasy: termin się kończy” (domyślnie wyłączona) zbiera produkty z kończącym się terminem (opis w sekcji Zapasy). Karta „Najbliższe 7 dni” (domyślnie wyłączona) pokazuje z kalendarza wydarzenia, zadania i terminy z zapasów na dziś i sześć kolejnych dni, pogrupowane po dniach („Dziś”, „Jutro”, dalej dzień tygodnia i data), do ośmiu wpisów, z linkiem „Cały kalendarz ›” do agendy. Działa też bez gospodarstwa, z samymi prywatnymi wydarzeniami i zadaniami. Układ zapisuje się na koncie i obowiązuje we wszystkich gospodarstwach. Wygrywa ostatni zapis. „Przywróć domyślne” wraca do zestawu startowego. Powitanie, szybkie akcje i „Na dziś” są zawsze widoczne. Gdy wszystkie karty są ukryte, Pulpit pokazuje odnośnik „Dostosuj Pulpit”. Wybór kart i zapis działają też bez JavaScriptu.

Stare odnośniki do widoków zadań, np. `/?widok=wspolne`, nadal prowadzą do Zadań.

## Kalendarz

Kalendarz pod adresem `/kalendarz` (w menu zaraz po Pulpicie) zbiera w jednym miejscu to, co przypada na dany dzień: zadania z zaplanowanym dniem, dania z jadłospisu, terminy ważności z zapasów i dzienne sumy wydatków. Nie przechowuje własnej kopii danych, tylko czyta je z modułów, więc każda zmiana w Zadaniach, Jadłospisie, Zapasach, Przepisach czy Budżecie od razu jest w kalendarzu. Prywatne zadania widzi tylko ich właściciel. Bez gospodarstwa kalendarz pokazuje same prywatne zadania i wydarzenia oraz notkę z odnośnikiem do `/gospodarstwo`.

Kalendarz ma też własne wydarzenia, np. „Dentysta 14:30–15:15”. Wydarzenie ma dzień, opcjonalnie godzinę początku i końca (czas lokalny, bez strefy; bez godzin to wydarzenie na cały dzień), tytuł, miejsce i notatkę. „Wspólne” należy do gospodarstwa: widzą je i mogą edytować wszyscy aktywni domownicy. „Prywatne” widzi i zmienia tylko autor. W gospodarstwie domyślne jest „Wspólne”, bez gospodarstwa jedyną możliwością jest „Prywatne”. Wydarzenie dodaje się przyciskiem „Dodaj wydarzenie” w nagłówku (na dziś albo na otwarty dzień) lub z panelu dnia. Kliknięcie wydarzenia otwiera w panelu formularz edycji z usuwaniem (z potwierdzeniem). W dniu wydarzenia z godziną stoją pierwsze, według godziny, po nich całodniowe, a dalej zadania i reszta wpisów. Wydarzenia nie powtarzają się i nie mają przypomnień.

Widoki to Miesiąc (siatka sześciu tygodni od poniedziałku), Tydzień (siedem kolumn, na węższym ekranie dni jeden pod drugim) i Agenda (najbliższe 14 dni, kolejne puste dni zwinięte w jedną linię „Brak wpisów”). Bez wybranego widoku szeroki ekran pokazuje miesiąc, a telefon agendę; na telefonie miesiąc to siatka numerów dni z kropkami w barwach rodzajów. Strzałki przechodzą o miesiąc, tydzień albo 14 dni, „Dziś” wraca do bieżącego okresu. Przycisk „Filtry” rozwija listę rodzajów wpisów. Liczba obok nazwy pokazuje, ile rodzajów ukryto. Wybrany filtr jest w adresie i przeglądarka go zapamiętuje.

Kliknięcie dnia otwiera panel dnia: wszystkie wpisy pogrupowane według rodzaju, każdy z odnośnikiem do miejsca, z którego pochodzi (Zadania, przepis albo tydzień jadłospisu, Zapasy, wydatki miesiąca w Budżecie), oraz formularz „Dodaj zadanie na ten dzień” z wpisaną datą (w gospodarstwie domyślnie jako wspólne) i przycisk „Dodaj wydarzenie”. Cały stan ekranu jest w adresie: `?widok=miesiac|tydzien|agenda`, `?miesiac=2026-12`, `?dzien=2026-12-08` (tydzień i początek agendy), `?rodzaje=task,meal`, `?panel=2026-12-08` (otwarty dzień) i `?wydarzenie=nowe` albo `?wydarzenie=<id>` (formularz wydarzenia w panelu), więc odnośniki, odświeżenie i przycisk „Wstecz” wracają do tego samego widoku. Wszystko działa też bez JavaScriptu.

## Zadania

Zadania są pogrupowane w sekcje „Zaległe”, „Dziś”, „Jutro”, „Ten tydzień”, „Później”, „Bez terminu” i „Ukończone”. Aplikacja wyznacza dzisiejszy dzień w strefie `Europe/Warsaw`. Filtry „Wszystkie”, „Prywatne” i „Wspólne” pozwalają zawęzić widok.

Zaplanuj dzień, oznacz zadanie jako ukończone lub przywróć je do zrobienia. W edycji możesz poprawić tytuł, zmienić dzień i wskazać osobę. Przypisanie jest dostępne tylko w zadaniach wspólnych i tylko dla aktywnych domowników. Po odebraniu członkostwa dotychczasowe przypisanie zostaje z dopiskiem „nie jest już domownikiem”. Możesz je zachować, zmienić lub usunąć. Ponowne przypisanie tej osoby wymaga aktywnego członkostwa.

Wybierz „Usuń zadanie” i potwierdź, aby usunąć je trwale.

## Przepisy

Przepisy pod adresem `/przepisy` należą do gospodarstwa: widzi je i zmienia każdy domownik. Bez gospodarstwa ekran zaprasza do jego utworzenia. Lista pokazuje porcje, czas i liczbę składników, a wyszukiwarka znajduje przepis po nazwie albo składniku, bez wielkości liter i polskich znaków.

Na stronie przepisu licznik porcji przelicza ilości od razu, bez zapisu (np. 200 g mąki na 4 porcje to 300 g na 6). Składniki „zwykle w domu” są wyciszone. Kroki przygotowania to kolejne linie instrukcji. Link do źródła otwiera się w nowej karcie.

„Dodaj przepis” i „Edytuj” otwierają formularz: nazwa, porcje, czas, źródło, przygotowanie i lista składników. Listę można wkleić („200 g mąki”, „2 łyżki oliwy”, „sól do smaku”). Aplikacja rozpozna ilość, jednostkę, nazwę i uwagi, a każdy wiersz można poprawić, przesunąć albo usunąć przed zapisem. Bez JavaScriptu składniki wpisuje się w jedno pole, po jednym w linii. „Usuń” trwale usuwa przepis po potwierdzeniu.

„Dodaj do listy zakupów” na stronie przepisu otwiera arkusz ze składnikami w ilościach dla wybranych porcji (startuje od porcji ustawionych na stronie). Składniki „zwykle w domu” są odznaczone. Nazwę na liście można zmienić, np. „dyni” na „dynia”. Zmiana zaznacza „zapamiętaj nazwę”, a przy następnym dodaniu przepis od razu podpowie tę nazwę. Nazwa w przepisie się nie zmienia.

## Jadłospis

Jadłospis pod adresem `/jadlospis` to plan posiłków gospodarstwa na tydzień: siedem dni po cztery posiłki (śniadanie, obiad, kolacja, przekąska). Widzi go i zmienia każdy domownik, a przy jednoczesnych zmianach wygrywa ostatni zapis. Bez gospodarstwa ekran zaprasza do jego utworzenia. Strzałki obok zakresu dat („7–13 grudnia 2026”) przechodzą do poprzedniego lub następnego tygodnia (`?tydzien=2026-W50`), a „Ten tydzień” wraca do bieżącego. Dzisiejszy dzień jest wyróżniony, liczony w strefie `Europe/Warsaw`.

Od szerokości około 1024 px tydzień jest siatką, a od około 1190 px obok niej stoi lista przepisów z wyszukiwarką (po nazwie). Przepis przeciąga się myszą na dzień i posiłek; porcje startują od porcji przepisu. Zaplanowane danie można przeciągnąć do innej komórki albo wyżej i niżej w tej samej. Przeciąganie działa też z klawiatury (uchwyt „Przeciągnij: …” pojawia się po fokusie, strzałki przeskakują między komórkami, spacja upuszcza) i przytrzymaniem palca. Na telefonie dni są jeden pod drugim, a ekran otwiera się na dzisiejszym dniu. „Dodaj” przy dniu otwiera arkusz z wybraną datą. Wybierz przepis albo „Bez przepisu…” z własną nazwą, np. „Pizza na mieście”, następnie posiłek i porcje. Na szerokim ekranie arkusz otwiera też przycisk „Dodaj danie” w nagłówku. Menu dania („⋯”) pozwala je przenieść, przesunąć wyżej lub niżej, zmienić porcje, dopisać notatkę, zmienić nazwę dania bez przepisu, otworzyć przepis i usunąć danie po potwierdzeniu. Zmiany widać od razu; gdy zapis się nie uda, plan wraca do poprzedniego stanu z komunikatem. Otwarty ekran odświeża się jak lista zakupów, ale nie w trakcie przeciągania ani przy otwartym arkuszu. Usunięty przepis zostawia w planie samą nazwę dania.

„Do listy zakupów” w nagłówku (także na telefonie) otwiera arkusz ze składnikami wszystkich dań z przepisów w pokazanym tygodniu. Ilości są przeliczone na porcje każdego dania i zsumowane po nazwie, pod którą gospodarstwo kupuje produkt („dyni” z przepisu trafia do wiersza „dynia”); różne jednostki zostają osobnymi wierszami. Przy włączonym „Uwzględnij zapasy” (domyślnie) od potrzebnej ilości odejmowane jest to, co jest w zapasach, a wiersz podpowiada „potrzeba 1000 g · w zapasach 500 g”. Składniki „zwykle w domu” i produkty, których w zapasach wystarczy, są odznaczone. Ilość i jednostkę można poprawić przed dodaniem; pod nazwą widać, z których dań pochodzi wiersz. Dodanie scala pozycje z listą zakupów, a dania dostają znacznik „na liście”. Dania już dodane są pomijane; ponowne dodanie tego samego tygodnia (np. z drugiej, nieodświeżonej karty) jest odrzucane, chyba że zaznaczono „Uwzględnij już dodane”. Bez JavaScriptu arkusz dodaje domyślny wybór. Na Pulpicie można włączyć kartę „Dziś w jadłospisie” z dzisiejszymi posiłkami i linkiem do całego tygodnia.

### Import jadłospisu

„Importuj” w nagłówku jadłospisu (także na telefonie) otwiera `/jadlospis/import`. Domownik wgrywa plik JSON w formacie `life-os/jadlospis` albo wkleja jego treść (wygodne przy kopiowaniu z ChatGPT), sprawdza podgląd i zatwierdza. Podgląd pokazuje dni z posiłkami, porcjami i notatkami; każde danie ma znacznik „nowy przepis”, „z książki przepisów” albo „bez przepisu”. Przepis wskazany w pliku łączy się z przepisem gospodarstwa o tej samej nazwie (bez względu na wielkość liter i polskie znaki), a nowe przepisy z pliku można odznaczyć: ich dania zapiszą się wtedy jako same nazwy. Gdy w importowanych dniach są już dania, domownik wybiera „Dopisz do istniejących dań” albo „Zastąp dania w tych dniach”. Błędy pliku są wypisane po polsku z miejscem w pliku („Dzień 2026-12-15, posiłek 2 (slot): …”). Ponowne wysłanie tego samego zatwierdzenia nie dubluje dań. Import działa bez JavaScriptu. Format, limity i gotowe polecenie dla piątkowego zadania w ChatGPT opisuje [docs/jadlospis-format.md](docs/jadlospis-format.md).

## Zakupy

Lista zakupów pod adresem `/zakupy` jest jedna na gospodarstwo i wspólna dla wszystkich domowników. Bez gospodarstwa ekran zaprasza do jego utworzenia. Pole na górze przyjmuje wpis jak w sklepie („mleko 2 l”) albo kilka linii naraz. Enter dodaje pozycję i zostawia kursor w polu. Dopisywanie działa także bez JavaScriptu. Ta sama pozycja w tej samej jednostce się sumuje: „dynia 1 kg” dopisana do 1,5 kg dyni z przepisu daje 2,5 kg. Pozycje są w działach w kolejności sklepu: warzywa i owoce, pieczywo, nabiał, mięso i ryby, produkty suche, mrożonki, napoje, chemia i inne. Dział aplikacja zgaduje z nazwy, a w edycji pozycji można go zmienić razem z nazwą, ilością i jednostką.

Dotknięcie wiersza odhacza pozycję od razu i przenosi ją do zwiniętej sekcji „Kupione”. Otwarta lista odświeża się co około 15 sekund, gdy karta jest widoczna i nikt niczego nie edytuje, więc dwie osoby w sklepie widzą swoje odhaczenia. „Wyczyść kupione” usuwa kupione pozycje po potwierdzeniu. Potem aplikacja tylko proponuje zapisanie wydatku: kategoria Żywność, dzisiejsza data, opis „Zakupy spożywcze” i kwota wpisana z paragonu. Bez „Zapisz wydatek” budżet się nie zmienia. Lista nie zna cen. Skrót listy z szybkim dopisywaniem można też włączyć na Pulpicie („Dostosuj” → „Lista zakupów”). Przed wyczyszczeniem kupione pozycje można przenieść do zapasów (opis w sekcji „Z listy zakupów do zapasów”).

## Zapasy

Ekran `/zapasy` pokazuje, co gospodarstwo ma w domu: w lodówce, zamrażarce, szafce i w miejscu „Inne”. Zapasy są wspólne dla domowników. Bez gospodarstwa ekran zaprasza do jego utworzenia. Pole na górze przyjmuje wpis jak na liście zakupów („jajka 10”, „mleko 2 l”) albo kilka linii naraz. Pod polem można podać termin ważności i miejsce. Bez wybranego miejsca aplikacja zgaduje je z nazwy: mleko trafia do lodówki, a ryż do szafki. Dodawanie działa także bez JavaScriptu.

Produkt to nazwa z jednostką. Ten sam produkt z różnymi terminami to osobne partie, a wiersz pokazuje ich sumę i najbliższy termin. Przyciski − i + zmieniają stan od razu o krok zależny od jednostki: 100 g lub 100 ml, 0,5 kg lub 0,5 l, w pozostałych jednostkach 1. Minus zabiera najpierw z partii o najbliższym terminie. Dotknięcie wiersza rozwija partie. Każdą można poprawić (ilość, miejsce, termin) albo usunąć po potwierdzeniu. Jeśli w tym czasie inny domownik zmienił tę samą partię, aplikacja pokazuje zapisane wartości i pozwala zapisać jeszcze raz.

Na górze sekcja „Termin się kończy” zbiera produkty po terminie oraz te, którym zostały najwyżej 3 albo 7 dni („po terminie 2 dni”, „dziś”, „jutro”, „za 5 dni”). Produkt zużyty do zera nie znika, tylko trafia do zwiniętej sekcji „Skończyło się”. Stamtąd można go dodać do listy zakupów albo usunąć. Otwarty ekran odświeża się jak lista zakupów.

Na Pulpicie można włączyć w „Dostosuj” kartę „Zapasy: termin się kończy” (domyślnie wyłączoną): do pięciu produktów po terminie albo z terminem w ciągu tygodnia, z tymi samymi słowami i kolorami co na ekranie Zapasy, i link „Wszystkie zapasy ›”. Gdy nic się nie kończy, karta mówi „Nic nie kończy się w tym tygodniu.”.

### Z listy zakupów do zapasów

Po zakupach, przed „Wyczyść kupione”, sekcja „Kupione” na liście zakupów ma przycisk „Przenieś do zapasów”. Otwiera arkusz z odhaczonymi pozycjami, których jeszcze nie ma w zapasach. Każda jest zaznaczona; można ją odznaczyć, poprawić faktycznie kupioną ilość i jednostkę (pozycja bez ilości startuje od 1), dopisać termin ważności i zmienić miejsce, które aplikacja zgaduje z nazwy. Po przeniesieniu lista mówi „Przeniesiono N pozycji do zapasów.” z linkiem „Zobacz zapasy”, a przeniesione pozycje w „Kupione” mają znacznik „w zapasach” i nie są proponowane ponownie. Nic nie trafia do zapasów samo. Każde przeniesienie ma jednorazowy klucz, więc ponowione wysłanie tego samego formularza nie zwiększa stanu drugi raz. Przenoszenie działa także bez JavaScriptu. Dalej „Wyczyść kupione” działa jak wcześniej i proponuje zapisanie wydatku.

### Przegląd zapasów

Przycisk „Przegląd zapasów” w nagłówku ekranu Zapasy otwiera `/zapasy/przeglad`: cotygodniowe sprawdzenie przy lodówce. Każda partia ma tu pole z ilością, pogrupowane według miejsc jak na ekranie Zapasy. W jednym widoku można poprawić ilości kilku produktów, wyzerować zużyte („Wyzeruj”) i dopisać brakujące w polu „Dopisz brakujące” (jedna linia to jeden produkt, np. „chleb 1”). Przycisk „Zapisz przegląd” zapisuje wszystko razem, a licznik „Zmienione: N” pokazuje, ile pozycji się zmieni. Zapisuje się tylko wiersz, w którym ilość różni się od tej z chwili otwarcia. Jeśli inny domownik zmienił w międzyczasie tę samą partię, aplikacja jej nie nadpisuje: reszta zmian się zapisuje, a przy tej partii widać „Ktoś zmienił w międzyczasie: teraz X, Ty chciałeś Y” z wyborem „Zostaw ich wartość” albo „Zapisz moją”. Partia usunięta w międzyczasie znika z przeglądu z informacją. Każdy zapis ma klucz jednorazowy, więc powtórzone wysłanie tego samego formularza niczego nie dopisuje drugi raz. Wyjście z niezapisanymi zmianami wymaga potwierdzenia przeglądarki. Zapis działa także bez JavaScriptu (wtedy bez „Wyzeruj” i licznika).

## Zaproszenie do gospodarstwa

1. Jeśli nie masz jeszcze gospodarstwa, wybierz „Utwórz gospodarstwo” i wpisz jego nazwę. Następnie w przełączniku wybierz „Ustawienia gospodarstwa”, aby przejść na stronę `/gospodarstwo`. W sekcji „Zaproś domownika” podaj testowy adres e-mail drugiej osoby.
2. Otwórz wiadomość w lokalnej [skrzynce Mailpit](http://localhost:8025). Otwórz link w osobnym profilu przeglądarki lub oknie prywatnym. Zaloguj się lub utwórz konto na zaproszony adres.
3. Wyślij link potwierdzający adres, odbierz go w Mailpit i otwórz w tej samej sesji. Wybierz „Dołącz do gospodarstwa”.
4. Właściciel może anulować oczekujące zaproszenie lub usunąć domownika. Odebranie członkostwa działa przy następnym żądaniu. Prywatne zadania i sesja pozostają dostępne.

Zaproszenie wygasa po 48 godzinach, a link potwierdzający adres po godzinie. Ponowne wysłanie na ten sam adres odświeża oczekujące zaproszenie. Mailpit przechwytuje pocztę lokalnie i nie dostarcza jej na zewnętrzne adresy.

## Odzyskiwanie dostępu do konta

Na ekranie logowania wybierz „Nie pamiętam hasła” i podaj adres e-mail konta. Lokalnie wiadomość z linkiem znajdziesz w [Mailpit](http://localhost:8025). Link jest ważny przez godzinę i można go użyć raz. Ustaw nowe hasło o długości co najmniej 12 znaków, a następnie zaloguj się ponownie. Zapis nowego hasła kończy wszystkie dotychczasowe sesje konta.

## Miesięczny plan budżetu

Z widoku gospodarstwa otwórz „Plan budżetu”, wybierz miesiąc i zapisz planowane wpłaty domowników oraz limity kategorii. Zapisany plan pokazuje sumę wpłat, sumę limitów i różnicę między nimi. Kwoty przyjmują przecinek lub kropkę i są zapisywane w groszach. Domyślny miesiąc jest liczony w strefie Europe/Warsaw.

Oboje domownicy mogą edytować plan. Jeśli ktoś zapisał nowszą wersję lub zmienił się skład gospodarstwa, odśwież plan przed kolejnym zapisem. Zapisane kwoty byłych domowników nadal widać w odpowiednich miesiącach i pozostają częścią sumy planu. Na tym etapie kategorie są predefiniowane.

## Wydatki gospodarstwa

W wybranym miesiącu można dodać zakup na potrzeby domu. Wpisz opis, kwotę, kategorię i datę zakupu. Wybierz płatność ze wspólnej puli albo płatność prywatną i wskaż płatnika. Zapis jest widoczny dla aktywnych domowników także wtedy, gdy miesiąc nie ma jeszcze planu.

Na górze budżetu karta miesiąca osobno pokazuje pozostały limit i kwotę dostępną we wspólnej puli. Przy źródle płatności „Ze wspólnej puli” formularz przypomina tę kwotę. Karta pokazuje też, ile dni zostało i ile wypada na dzień. Strzałkami obok miesiąca przejdziesz do poprzedniego lub następnego. „Wydatki a plan” pokazuje każdą kategorię jako pasek z opisem „zostało …” albo „ponad limit o …”; czytniki ekranu dostają tabelę z limitem, wydatkami netto i różnicą. „Wydatki miesiąca” grupują zakupy po dniach i pozwalają filtrować je według osoby lub wspólnej puli. Kwoty pozostają zapisane w groszach, a ponowienie tej samej operacji nie nalicza zakupu drugi raz.

## Zwroty i anulowanie zakupów

- Rozwiń zakup na liście, wybierz „Zarejestruj zwrot” i podaj kwotę oraz dzień otrzymania zwrotu od sprzedawcy. Możesz zapisać kilka zwrotów do łącznej kwoty zakupu. Koszt spada w miesiącu otrzymania zwrotu. Zapis wpływu do puli zwiększa jej saldo, a zwrot do prywatnego płatnika pozostawia saldo bez zmian. Miesiąc bez zakupów może pokazać ujemne wydatki netto.
- Przy omyłkowym zakupie bez zwrotów rozwiń wpis, wybierz „Anuluj błędny wpis” i podaj powód. Anulowanie odwraca koszt w miesiącu zakupu i przywraca środki, jeżeli zakup obciążył pulę. Oryginał pozostaje w historii z powodem anulowania. Poprawny zakup możesz zapisać jako nowy wpis.

## Trend wydatków netto

Pod „Wydatki miesiąca” znajdziesz sześć miesięcy wydatków netto gospodarstwa. Wybierz kategorię lub „Razem”, a pod wykresem odczytasz dokładne kwoty i otworzysz porównanie wydatków z planem dla konkretnego miesiąca. Trend kończy się na wybranym miesiącu, a przy planie na przyszłość na bieżącym miesiącu oznaczonym jako „W trakcie”.

Zakup liczy się w miesiącu zakupu, zwrot w miesiącu otrzymania, a anulowanie odwraca koszt w miesiącu zakupu. Zakup za 120 zł w listopadzie i zwrot 40 zł w grudniu dają 120 zł w listopadzie i −40 zł w grudniu. Miesiąc bez operacji ma etykietę „Brak zapisów”. Zakup w całości anulowany daje 0 zł.

## Wspólna pula

W sekcji „Wspólna pula” wybierz „Dodaj wpłatę” i zapisz kwotę, datę oraz osobę, która wpłaciła pieniądze. Zobaczysz sumę wpłat w wybranym miesiącu oraz bieżące saldo gospodarstwa obejmujące wszystkie miesiące. Budżet miesięczny przechowuje planowane wpłaty osobno.

Zakup ze wspólnej puli zmniejsza saldo i wlicza się do wydatków miesiąca. Przy niewystarczającej kwocie dostępnej na zakupy zapis jest odrzucany. Zakup opłacony prywatnie wlicza się do wydatków i pozostawia saldo puli bez zmian.

## Cele oszczędzania

1. W sekcji „Cele oszczędzania” dodaj cel z nazwą i kwotą docelową. Wybierz miesiąc i użyj „Zaplanuj odłożenie”. Kwota odkładania jest uwzględniana w podsumowaniu planu wybranego miesiąca.
2. Po wpłacie do wspólnej puli wybierz „Odłóż na cel”. Zarezerwowana kwota zwiększa postęp celu i zmniejsza środki dostępne na zwykłe zakupy. Całkowite saldo puli pozostaje takie samo. Z tej samej sekcji możesz zwolnić rezerwację.
3. Przy zakupie finansowanym z celu wybierz źródło „Z rezerwacji na cel” i wskaż cel. Zapis zakupu jednocześnie zmniejsza rezerwację i saldo puli. Zwrot lub anulowanie takiego zakupu przywraca środki do części dostępnej na zakupy.

## Co obejmuje wersja 0.1.0

- Next.js App Router, TypeScript, PostgreSQL, Drizzle i Better Auth z Organization Plugin. Aplikacja używa osobnych połączeń do logowania i zapisu zadań. Migracje mają własną rolę.
- Konto daje dostęp do przestrzeni prywatnej od razu. Organizacja jest gospodarstwem. Dostęp do gospodarstwa ustala aktualne członkostwo Better Auth.
- Zadanie dziedziczy widoczność z listy. Na start przypada jedna lista na konto i jedna na gospodarstwo. Aplikacja weryfikuje zakres na serwerze, a PostgreSQL dodatkowo stosuje Row-Level Security do odczytu, edycji i usuwania zadań.
- Migracja `0011_task_editing` dodaje osobę przypisaną do zadania. Trigger PostgreSQL sprawdza każde nowe przypisanie i pozwala zachować dotychczasowe przypisanie po odebraniu członkostwa.
- Migracja `0012_dashboard_layouts` dodaje układ Pulpitu zapisany dla konta. Row-Level Security pozwala odczytać i zmienić tylko własny układ.
- Migracje `0013`–`0020` dodają przepisy i listę zakupów, zapasy z historią operacji, jadłospis z importami i wydarzenia kalendarza. Każda z tych tabel ma Row-Level Security: dane gospodarstwa widzą tylko jego aktywni członkowie, a prywatne wydarzenia tylko autor.
- Moduły: Pulpit, Kalendarz, Zadania, Przepisy, Jadłospis, Zakupy, Zapasy, Budżet i ustawienia gospodarstwa (opis każdego wyżej).
- Wygląd całej aplikacji opisuje [DESIGN.md](DESIGN.md), a cel produktu i zasady dostępu [PRODUCT.md](PRODUCT.md).

Wersja służy do pracy lokalnej. Plan tygodnia pozostaje w prototypie. Przed pilotażem z danymi osobistymi potrzebna jest weryfikacja konfiguracji hostingu, poczty i dostępu do bazy.

## Pomysły do rozważenia

### PDF z piątkowego jadłospisu

Import JSON jest gotowy (opis wyżej). Piątkowe zadanie w ChatGPT nadal tworzy też jadłospis w PDF. Do rozważenia zostaje przechowanie tego PDF przy zaimportowanym tygodniu, żeby był dostępny do pobrania lub wydruku z Life OS.

### Dodawanie wydatku ze zdjęcia lub PDF

Domownik robi zdjęcie paragonu albo wybiera plik PDF z fakturą. Life OS odczytuje sprzedawcę, datę zakupu, kwotę brutto i walutę oraz proponuje jedną z istniejących kategorii budżetowych. Wstępnie wypełniony formularz pozwala poprawić dane i potwierdzić źródło płatności przed zapisem. Nieczytelne pola pozostają do uzupełnienia. Ten sam przepływ można udostępnić przy kończeniu zakupów z listy.

Roboczy zakres to jeden dokument i jeden szkic wydatku. Do porównania na polskich paragonach i fakturach są model z obsługą obrazu i PDF (np. OpenAI API) oraz gotowy ekstraktor dokumentów (np. Azure Document Intelligence). Przy wyborze dostawcy warto porównać poprawność odczytu kwoty i daty, trafność kategorii oraz koszt.

### Zapasy a jadłospis

Moduł Zapasy jest kompletny w wersji 1: ekran, przegląd, przenoszenie z listy zakupów i karta na Pulpicie (opis wyżej).

Lista zakupów z jadłospisu odejmuje już ilości z zapasów (opis wyżej). Do rozważenia zostaje układanie jadłospisu tak, żeby w pierwszej kolejności wykorzystać produkty z bliskim terminem ważności.

### Kalendarz

Kalendarz z własnymi wydarzeniami, zadaniami, jadłospisem, terminami i wydatkami jest gotowy (opis wyżej). Zostaje:

- Kanał ICS albo integracja z Google Calendar: prostszy wariant to subskrybowany kanał ICS tylko do odczytu, pełna synchronizacja jest znacznie bardziej złożona.
- Wydarzenia cykliczne (np. co tydzień, co miesiąc).
- Przypomnienia o wydarzeniach.

## Weryfikacja

```powershell
pnpm run typecheck
pnpm test
pnpm run test:integration
pnpm run build
pnpm exec playwright install chromium
pnpm run test:e2e
```

Testy integracyjne i przeglądarkowe wymagają zmigrowanej bazy i tworzą fikcyjne konta oraz zadania. Użyj bazy przeznaczonej na testy. Testy zaproszeń i odzyskiwania konta w Playwright wymagają też działającego Mailpit. Domyślne API skrzynki to `http://127.0.0.1:8025`. Przy innym porcie ustaw `MAILPIT_API_URL` w środowisku testów. Zwolnij port 3000, ponieważ Playwright uruchamia zbudowaną aplikację.

Playwright wczytuje `.env` i ustawia `LIFE_OS_DISABLE_RATE_LIMIT=1` dla uruchamianego przez siebie serwera. Better Auth uwzględnia tę opcję tylko wtedy, gdy `BETTER_AUTH_URL` wskazuje lokalny adres HTTP (`localhost`, `127.0.0.1` lub `[::1]`). Limity w trybie produkcyjnym są domyślnie aktywne.

Test integracyjny weryfikuje prywatność zadań, dostęp współdomownika i izolację od obcego gospodarstwa, także w zapytaniach wykonywanych bezpośrednio przez rolę aplikacji. Sprawdza też odebranie członkostwa przy ważnej sesji i czyszczenie kontekstu użytkownika po transakcji.

### CI na GitHubie

Workflow `CI` (`.github/workflows/ci.yml`) uruchamia się przy każdym pull requeście i każdym wypchnięciu na `main`. Można go też włączyć ręcznie w zakładce Actions. Na czystych runnerach `ubuntu-latest` wykonuje te same kroki co sekcja wyżej, rozłożone na równoległe joby, każdy z własną bazą i Mailpit z `docker compose up -d --wait db mailpit`:

- „Migracje, typy i testy”: migracje, sprawdzenie typów, testy jednostkowe i integracyjne.
- „Build i Playwright 1/2” i „2/2”: migracje, build i połowa testów Playwright w Chromium (`--shard`). Testy są dzielone pojedynczo (`--fully-parallel`), bo każdy zakłada własne konta i nie zależy od innych.
- „Migracje, typy, build i testy”: zbiera wyniki powyższych. To on jest wymaganym checkiem na `main`.

Przebieg trwa około 2,5 minuty. Więcej workerów na jednym runnerze nie przyspiesza testów, bo serwer, Chromium i PostgreSQL dzielą te same 4 rdzenie. Nowy test Playwright musi zakładać własne dane, ponieważ może trafić do dowolnego shardu i działać równolegle z innymi.

Pull request, który zmienia wyłącznie pliki `.md` (README, `docs/`, notatki projektowe), pomija weryfikację: job „Zakres zmian” sprawdza listę plików, joby z testami są pomijane, a zbiorczy check przechodzi. Wystarczy jeden plik spoza `.md`, a CI rusza w całości. Wypchnięcie na `main` i ręczne uruchomienie zawsze wykonują pełną weryfikację.

CI używa tylko fikcyjnych danych. `pnpm run setup:env` tworzy `.env` z `.env.example` z losowym `BETTER_AUTH_SECRET` na jeden przebieg. Workflow nie korzysta z sekretów repozytorium i ma tylko prawo odczytu, więc działa także dla pull requestów z forków. Przy błędzie log przebiegu zawiera logi PostgreSQL i Mailpit, a artefakty `playwright-test-results-1` i `-2` zawierają trace nieudanych testów (przez 7 dni). Trace otworzysz poleceniem `pnpm exec playwright show-trace <plik>.zip`.

Gałąź `main` jest chroniona: pull request można scalić dopiero po zaliczeniu tego checka. Zasada obowiązuje także administratorów, więc zmiany trafiają na `main` przez pull request. Repozytorium jest publiczne, więc standardowe runnery GitHub Actions są bezpłatne i bez limitu minut.

[Technical Foundation v1.0](https://docs.google.com/document/d/14OiAR1G6j43y2NEpuTSEJg9v-VGCwgcxsY8jlg06eK4/edit) · [Database Design v1.2](https://docs.google.com/document/d/1-HoP4QaanKI9KvacDNmVJ73Kn5ycl2y_aAhqIlmGOpo/edit) · [Prototyp Rytm II z historią budżetu](https://chatgpt.com/library?file_id=libfile_efcc1ae5fd4c8191a7710a699a114472&account_id=personal)
