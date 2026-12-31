# Pulpit i Kalendarz

[← README](../README.md)

## Pulpit

Adres: `/`. Otwiera się po zalogowaniu.

### Najważniejsze

- Na górze zawsze są: powitanie z datą i nazwą gospodarstwa oraz pole „Dodaj cokolwiek”.
- Poniżej stoją karty. W „Dostosuj” wybierasz, które widać, gdzie stoją i jak są duże.
- Układ kart zapisuje się na koncie i obowiązuje we wszystkich gospodarstwach. Przy dwóch zapisach wygrywa ostatni.

### Stałe elementy

- **Pole „Dodaj cokolwiek”** przyjmuje jedno zdanie i rozkłada je na wpisy (opis [niżej](#dodaj-cokolwiek)). Zastąpiło przyciski „Dodaj zadanie” i „Dodaj wydatek”. Pełne formularze są w Zadaniach i Budżecie, a prowadzą do nich też linki w „Dodaj”.
- **„Na dziś”** zbiera zadania zaległe i zaplanowane na dziś. Pokazuje tyle, ile mieści karta (na telefonie do 6), a reszta jest pod linkiem „i jeszcze N” do `/zadania`. Kartę możesz przesunąć i powiększyć, ale nie ukryć.

### Przegląd tygodnia

Od soboty do poniedziałku nad kartami jest zaproszenie do [przeglądu tygodnia](przeglad-tygodnia.md), dopóki ktoś z domu go nie zrobi albo nie wybierzesz „Nie w tym tygodniu”. Na dole Pulpitu link jest zawsze.

### Dodaj cokolwiek

Najszybszy sposób na dodanie czegokolwiek: „jutro 17 dentysta, kup mleko i chleb, 45 zł paliwo, co tydzień podlać kwiaty” zamienia się w wydarzenie, dwie pozycje na liście zakupów, wydatek i zadanie cykliczne.

**Skąd otworzyć:** pole na Pulpicie, „Dodaj” w pasku bocznym komputera i w dolnym pasku telefonu (w Zadaniach, Budżecie i Przepisach „Dodaj” otwiera najpierw formularz modułu, a w nim jest link „Dodaj cokolwiek”), skrót `Ctrl+K` (na Macu `⌘K`), skrót „Dodaj” po przytrzymaniu ikony zainstalowanej aplikacji (Android) i strona `/dodaj`.

1. Napisz albo podyktuj klawiaturą telefonu jedną lub więcej rzeczy, po przecinku albo w osobnych liniach. Enter wysyła, Shift+Enter zaczyna nową linię.
2. Sprawdź karty. Na każdej zmienisz rodzaj (zadanie, wydarzenie, zakupy, wydatek, zapasy) i nazwę, a w zadaniu i wydarzeniu także „Prywatne” albo „Wspólne”. Po rozwinięciu wiersza pod nazwą zmienisz dzień, godzinę, powtarzanie, osobę i resztę pól. „sprawdź” oznacza pole, którego aplikacja nie jest pewna. Kosz usuwa wpis.
3. Wybierz „Zapisz” (z klawiatury `Ctrl+Enter`). Dopiero wtedy cokolwiek się zapisuje. Potwierdzenie ma linki do każdego wpisu.

Zasady:

- **Daty i godziny:** dziś, jutro, pojutrze, w piątek, za tydzień, 10.01, 10 stycznia, o 17, 17:30, 12-14, za pięć dwunasta, co wtorek, co 2 tygodnie, co miesiąc 10, pierwszego każdego miesiąca. „Ostatniego dnia miesiąca” zaczyna się w ostatnim dniu tego miesiąca i jest zaznaczone, bo kalendarz pomija miesiące bez 31. dnia. „W piątek” wpisane w piątek oznacza następny i jest zaznaczone do sprawdzenia.
- **Wydatek** nigdy nie zgaduje, kto płaci. Wybierasz to na karcie, a urządzenie pamięta ostatni wybór w tym gospodarstwie. Kwota przy czymś do zrobienia („zapłacić 200 zł za prąd do piątku”) to zadanie.
- **Widoczność:** w gospodarstwie nowe zadanie i wydarzenie są wspólne. Zadanie dodane z widoku „Prywatne” w Zadaniach zaczyna jako prywatne.
- **„Prywatnie” albo „tylko dla mnie”** we wpisie ustawia „Prywatne”, a „prywatne: …” na początku dotyczy wszystkich wpisów. Prywatne „kup prezent” to zadanie, nie pozycja wspólnej listy zakupów. Wydatek jest zawsze wspólny. „Prywatna wizyta” to zwykła nazwa.
- **Opakowania:** „do zapasów ryż 2 opak. po 500 g” i „do zapasów mleko 2x1 l” zapisują liczbę opakowań i ile mieści jedno. Na karcie poprawisz to w polu „Opakowanie ma”. Lista zakupów nie zna opakowań, więc „kup mleko 2x1 l” to 2 l do kupienia.
- **Imię domownika** na początku („Ania odbierze paczkę”) proponuje osobę.
- **Przypomnienie** mają zadania i wydarzenia z godziną, domyślnie takie jak w ich formularzach. Zmienisz je w szczegółach karty.
- **Urodziny, imieniny i rocznica** z datą proponują powtarzanie co rok.
- **Pożyczka, zwrot i przelew** („pożyczyłem Markowi 100 zł”) to nie wydatek domu: karta proponuje zadanie do sprawdzenia.
- **Zakup z terminem** („kup prezent do soboty”) to zadanie, bo lista zakupów nie ma dni.
- **Gdy jeden wpis się nie zapisze**, pozostałe się zapisują, a ten zostaje z powodem. Ponowny zapis po zerwanym połączeniu niczego nie dubluje.
- **Szkic** (tekst i karty) zostaje na urządzeniu, osobno dla konta i gospodarstwa, aż go zapiszesz albo się wylogujesz.
- **Bez sieci**, na otwartej już stronie, rozpoznawanie działa, a zakupy trafiają do kolejki listy zakupów. Pozostałe wpisy czekają na karcie i mówią, że potrzebują połączenia.
- **Bez gospodarstwa** działają prywatne zadania i wydarzenia.
- **AI** czyta tylko tekst, którego nie rozstrzygają proste reguły, i tylko gdy właściciel instancji skonfigurował dostawcę. Dostawca dostaje sam wpisany tekst, bieżącą datę i informację, czy jest gospodarstwo. Listy domowników nie dostaje. Gdy nie odpowiada albo skończył się limit, zostaje wynik reguł z wyjaśnieniem.

### Jak ułożyć karty

1. Wybierz „Dostosuj” w nagłówku Pulpitu.
2. Przeciągnij kartę na nowe miejsce. Pozostałe ustępują jej na bieżąco.
3. Rozciągnij kartę za prawy dolny róg. Listy pokazują wtedy więcej wierszy.
4. Ukryj kartę przyciskiem „×” albo dodaj ukrytą z półki „Dodaj kartę”.
5. Wybierz „Gotowe”. „Anuluj” zostawia wszystko, jak było.

- **„Ułóż automatycznie”** układa widoczne karty w prostokąt bez dziur, w ich kolejności.
- **„Przywróć domyślne”** wraca do zestawu startowego (zapisuje go „Gotowe”).
- **Dopóki nie ustawisz niczego ręcznie**, dodanie i ukrycie karty układa całość od nowa, bez dziur. Potem nowa karta zajmuje pierwsze wolne miejsce, w którym się mieści, a reszta stoi.
- **Tablet** pokazuje te same karty w dwóch kolumnach, a **telefon** w jednej. Układanie jest tam listą: zmieniasz kolejność i ukrywasz karty. Kolejność ustawiona na telefonie nie rusza układu, który ułożyłeś na komputerze.
- **Klawiatura:** na uchwycie karty spacja podnosi, strzałki przesuwają (albo zmieniają rozmiar na uchwycie w rogu), spacja zostawia, Escape cofa.
- **Bez JavaScriptu** „Dostosuj” otwiera formularz, w którym zaznaczasz karty. Miejsca znajdują same.
- **Układ zapisany przed tą zmianą** (sama kolejność) wczytuje się jako układ automatyczny w tej kolejności.

### Dostępne karty

Lista w karcie pokazuje tyle wierszy, ile się w niej mieści, i „i jeszcze N”. Na telefonie zakupy, zapasy i opłaty pokazują do 5 wierszy, a kalendarz do 8.

Domyślnie włączone:

- **Miesiąc**: pozostały limit miesiąca i środki dostępne we wspólnej puli. Bez planu prowadzi do jego utworzenia.
- **Stałe opłaty**: ile zostało do zapłaty w tym miesiącu, a pod tym opłaty zaległe i z terminem w ciągu 14 dni. „Zapłacone” przy stałej kwocie zapisuje wydatek od razu, a „Wpisz kwotę” przy zmiennej prowadzi do Budżetu. Opis w [budzet.md](budzet.md#stałe-opłaty).
- **Lista zakupów**: ile zostało do kupienia, pozycje w kolejności działów i pole szybkiego dopisywania. „Cała lista ›” prowadzi do `/zakupy`.

Budżet, do włączenia:

- **Wspólna pula**: środki na zakupy, saldo puli i wpłaty w miesiącu.
- **Wykorzystanie limitów**: kategorie z największym wykorzystaniem limitu.
- **Cele**: postęp celów oszczędzania.
- **Trend wydatków**: wydatki netto z ostatnich 6 miesięcy.
- **Saldo planu**: czy wpłaty pokrywają limity i cele miesiąca.

Dom i czas, do włączenia:

- **Zapasy: termin się kończy**: produkty po terminie albo z terminem w ciągu tygodnia. Link „Wszystkie zapasy ›”. Gdy nic się nie kończy: „Nic nie kończy się w tym tygodniu.”.
- **Dziś w jadłospisie**: dzisiejsze posiłki z linkami do przepisów i do całego tygodnia. Ikona garnka („Ugotowane”) otwiera arkusz, który [zdejmuje składniki z zapasów](kuchnia.md#ugotowane).
- **Najbliższe 7 dni**: wydarzenia, zadania i terminy z zapasów na dziś i 6 kolejnych dni, pogrupowane po dniach („Dziś”, „Jutro”, dalej dzień tygodnia i data). Link „Cały kalendarz ›”.
- **Najbliższe zadania**: zadania na jutro i resztę tygodnia (nagłówek karty: „Najbliższe dni”).

### Bez gospodarstwa

- Karty „Najbliższe 7 dni” i „Najbliższe zadania” działają z samymi prywatnymi zadaniami i wydarzeniami.
- Karty budżetu, zakupów, zapasów i jadłospisu się nie pokazują. Jeśli któraś z nich jest włączona, Pulpit pokazuje w ich miejscu jeden odnośnik „Utwórz gospodarstwo” (albo „Jak dołączyć do gospodarstwa”, gdy nie możesz założyć własnego).

Stare odnośniki do widoków zadań, np. `/?widok=wspolne`, nadal prowadzą do Zadań.

---

## Szukaj

[Pulpit](#pulpit) · [Dodaj cokolwiek](#dodaj-cokolwiek)

Jedno pole znajduje wszystko, co jest w aplikacji: zadania (także ukończone, z notatką i podpunktami), wydarzenia, przepisy (po nazwie i składniku), jadłospis, zakupy, ceny z paragonów, zapasy, wydatki, stałe opłaty, cele oraz ekrany i ustawienia („hasło”, „powiadomienia”, „eksport”).

- **Gdzie:** „Szukaj” w górnym pasku telefonu i w pasku bocznym na komputerze. Na klawiaturze klawisz `/`, gdy nie piszesz w polu. `Ctrl+K` nadal otwiera „Dodaj”.
- **Jak pisać:** wystarczą dwie litery. Wielkość liter i polskie znaki nie mają znaczenia („zolw” znajdzie „Żółw”). Działa początek i środek słowa. Przy kilku słowach muszą pasować wszystkie, w dowolnej kolejności. Typowe odmiany też pasują („mąka” znajdzie „mąki”).
- **Kwota:** „45,50” znajdzie wydatek, opłatę albo cel o tej kwocie, a „120” kwoty od 120,00 do 120,99 zł.
- **Literówka:** gdy nic nie pasuje, pokazują się nazwy różniące się jedną literą, podpisane „Podobne”.
- **Wyniki** są w grupach, najtrafniejsze pierwsze. W grupie są cztery, „Pokaż wszystkie” otwiera resztę. Seria wydarzeń albo powtarzane zadanie to jeden wynik.
- **Dotknięcie** prowadzi do tej rzeczy: rozwiniętego zadania, wydarzenia w panelu dnia, wydatku we właściwym miesiącu, pozycji na liście.
- **Puste pole** pokazuje sześć ostatnio otwieranych wyników. Zapisuje je tylko to urządzenie, osobno dla konta i gospodarstwa, a wylogowanie je usuwa.
- **Brak wyników:** „Dodaj „…”” przenosi tekst do „Dodaj cokolwiek”. Nic nie zapisuje się samo.
- **Klawiatura:** strzałki chodzą po wynikach, Enter otwiera wynik. Enter w polu otwiera stronę wyników `/szukaj`, a Escape zamyka okno.

Widzisz tylko swoje prywatne rzeczy i wspólne rzeczy wybranego gospodarstwa. Szukanie nie używa AI i wymaga sieci. Strona `/szukaj?q=…` działa bez JavaScriptu, z odświeżeniem i „Wstecz”.

## Kalendarz

Adres: `/kalendarz`. W menu stoi zaraz po Pulpicie.

### Najważniejsze

- Kalendarz zbiera w jednym miejscu: zadania z zaplanowanym dniem, terminy stałych opłat, dania z jadłospisu, terminy ważności z zapasów, dzienne sumy wydatków i własne wydarzenia.
- Nie przechowuje kopii danych. Czyta je z modułów, więc każda zmiana jest widoczna od razu.
- Prywatne zadania widzi tylko ich właściciel.

### Jak dodać wydarzenie

1. Wybierz „Dodaj wydarzenie” w nagłówku (na dziś albo na otwarty dzień) albo w panelu dnia.
2. Wpisz tytuł i dzień.
3. Opcjonalnie: godzina początku, godzina końca (wymaga początku), powtarzanie, miejsce, notatka.
4. Wybierz „Wspólne” albo „Prywatne” i zapisz.

Wydarzenie bez godzin trwa cały dzień. Godziny to czas lokalny, bez strefy.

### Wspólne i prywatne wydarzenia

- **Wspólne** należy do gospodarstwa. Widzą je i edytują wszyscy aktywni domownicy. W gospodarstwie to opcja domyślna.
- **Prywatne** widzi i zmienia tylko autor. Bez gospodarstwa to jedyna opcja.
- Kliknięcie wydarzenia otwiera w panelu formularz edycji z przyciskiem usuwania (z potwierdzeniem).
- Wydarzenie z godziną przypomina 15 minut wcześniej, na urządzeniach z włączonymi [powiadomieniami](gospodarstwo-i-konto.md#powiadomienia). Inny czas albo „Bez przypomnienia” wybierzesz w formularzu. W serii przypomnienie zmienia się dla „To i następne” albo „Wszystkie wydarzenia”.
- Wydarzenia możesz też oglądać w innym kalendarzu (opis w [Subskrypcja w innym kalendarzu](#subskrypcja-w-innym-kalendarzu)).

### Wydarzenia cykliczne

Pole „Powtarzaj” w formularzu wydarzenia: nie powtarzaj (domyślnie), codziennie, co tydzień, co miesiąc albo co rok. Po wyborze pojawiają się szczegóły (także bez JavaScriptu):

- **Co ile**: co 1–99 dni, tygodni, miesięcy albo lat, np. co 2 tygodnie.
- **Co tydzień**: dni tygodnia, domyślnie dzień wydarzenia. Można zaznaczyć kilka, np. pn, śr, pt. Dzień wydarzenia musi być jednym z nich.
- **Co miesiąc**: tego samego dnia miesiąca („15. dnia”), w ten sam dzień tygodnia („2. wtorek”) albo w ostatni taki dzień („ostatni piątek”, tylko dla dnia z ostatniego tygodnia miesiąca).
- **Co rok**: ten sam dzień i miesiąc.
- **Koniec**: nigdy, do dnia (najpóźniej 31 grudnia 2100) albo po 1–999 razach.

Pod polami i w panelu wydarzenia stoi podsumowanie, np. „Co 2 tygodnie: pn, śr · do 30 cze 2027”. Miesiąc bez danego dnia (31., 5. wtorek) i rok bez 29 lutego są pomijane, jak w Google Calendar, a podsumowanie o tym mówi: „pomija miesiące bez 31. dnia”. Pominięte daty nie liczą się do „po N razach”.

Wystąpienia nie są zapisywane: kalendarz i karta „Najbliższe 7 dni” wyliczają je dla oglądanego zakresu. Wpis powtarzającego się wydarzenia ma ikonkę dwóch strzałek (czytnik mówi „powtarza się”).

Kliknięcie wystąpienia otwiera je w panelu. Przy zapisie i usuwaniu wybierasz zakres:

- **Tylko to wydarzenie**: zmienia albo usuwa jedną datę. Zmienione wystąpienie ma w panelu znacznik „Zmienione tylko to wydarzenie” i może trafić na inny dzień.
- **To i następne**: dotychczasowa seria kończy się dzień wcześniej, a od tej daty zaczyna się nowa (z pozostałą liczbą powtórzeń, gdy seria ma „po N razach”). Na pierwszym wystąpieniu to samo co „Wszystkie”.
- **Wszystkie wydarzenia**: zmienia całą serię. Przesunięcie otwartego wystąpienia o N dni przesuwa całą serię o N dni (seria co tydzień na jeden dzień tygodnia przesuwa przy tym swój dzień tygodnia).

Przy „To i następne” i „Wszystkie” do serii trafiają tylko pola, które zmieniłeś w otwartym wystąpieniu. Jeśli otwarte wystąpienie było wcześniej zmienione osobno, po zapisie staje się zwykłym wystąpieniem serii z nowymi wartościami.

Zasady:

- Powtarzanie zmienisz dla „To i następne” albo „Wszystkie wydarzenia”, a widoczność (wspólne ↔ prywatne) tylko dla wszystkich. Prywatną serię widzi i zmienia tylko autor, także jej pojedyncze wystąpienia.
- Gdy seria tylko się przesuwa (ta sama reguła, przesunięty dzień), zmienione i usunięte pojedyncze wystąpienia przesuwają się razem z nią.
- Gdy zmiana powtarzania albo dnia sprawi, że zmienione lub usunięte pojedyncze wystąpienia przestaną pasować do serii, nic się nie zapisuje, a formularz pyta o potwierdzenie, np. „Ta zmiana cofnie zmiany 1 pojedynczego wydarzenia i przywróci 2 usunięte daty…”. Dopiero zapis z zaznaczonym „Tak, zapisz mimo to” je usuwa. Potwierdzenie dotyczy dokładnie tych dat: gdy zmienisz coś jeszcze, formularz zapyta znowu.
- Zmienione wystąpienia, które dalej pasują, zachowują swoje zmiany, a pola, których w nich nie zmieniano, przejmują nowe wartości serii.
- Nowa seria z „To i następne” należy do osoby, która ją zapisała (wspólna zostaje wspólna). Domownik, który podzieli cudzą wspólną serię, staje się właścicielem jej dalszej części i może zmienić jej widoczność. Każdy domownik i tak może usunąć wspólną serię.
- Gdy ktoś inny zapisze serię (albo jedno jej wystąpienie), zanim zapiszesz swój formularz, zapis jest odrzucany z komunikatem „Seria zmieniła się w międzyczasie” i odnośnikiem „Otwórz wydarzenie ponownie”. Nic się wtedy nie zmienia.
- Bez JavaScriptu formularz po odrzuconym zapisie (błąd pola, potwierdzenie) pokazuje to, co wpisałeś, z wybranym zakresem. Opisy zależne od dnia („2. wtorek”) są wtedy ogólne, a serwer sprawdza wybór względem podanego dnia.
- Jeden widok pokazuje najwyżej 1000 wpisów wydarzeń. Przy większej liczbie widać pierwsze 1000 w kolejności kalendarza i notkę „Pokazano pierwsze 1000 wpisów wydarzeń z tego okresu”.

### Zapowiedzi zadań

Zadanie [powtarzane według kalendarza](zadania.md#powtarzanie) ma w kalendarzu swój najbliższy termin i zapowiedzi kolejnych, od jutra. Zapowiedź ma przerywaną ramkę, przygaszony tytuł i dopisek „Zapowiedź”. Nie da się jej odhaczyć, a odnośnik prowadzi do otwartego zadania. Zadanie „po wykonaniu” nie ma zapowiedzi, bo następny termin zależy od dnia ukończenia. Na Pulpicie i w kanale ICS zapowiedzi nie ma.

### Widoki

- **Miesiąc**: siatka 6 tygodni od poniedziałku. W węższej komórce wydatki to sama kwota. Na telefonie to numery dni z kropkami w kolorach rodzajów wpisów.
- **Tydzień**: 7 kolumn. Na laptopie i tablecie cztery dni, a pod nimi trzy. Na telefonie dni stoją jeden pod drugim.
- **Agenda**: najbliższe 14 dni. Kolejne puste dni zwijają się w jedną linię „Brak wpisów”.

Bez wybranego widoku szeroki ekran pokazuje miesiąc, a telefon agendę. Strzałki przechodzą o miesiąc, tydzień albo 14 dni. „Dziś” wraca do bieżącego okresu.

„Filtry” rozwijają listę rodzajów wpisów. Liczba obok przycisku pokazuje, ile rodzajów jest ukrytych. Przeglądarka zapamiętuje wybrany filtr. Filtr zapamiętany, zanim doszły „Opłaty”, pokazuje je.

### Panel dnia

Kliknij dzień, żeby go otworzyć. Panel zawiera:

- wszystkie wpisy pogrupowane według rodzaju, każdy z odnośnikiem do źródła (Zadania, opłata w Budżecie, przepis albo tydzień jadłospisu, Zapasy, wydatki miesiąca w Budżecie),
- przycisk „Dodaj wydarzenie”,
- formularz „Dodaj zadanie na ten dzień”: nazwa i widoczność (w gospodarstwie domyślnie wspólne).

Kolejność w dniu: wydarzenia z godziną (według godziny), potem całodniowe, potem zadania (z godziną pierwsze, według godziny), opłaty do zapłaty i reszta. Zapłacona opłata jest przekreślona, a pominiętej nie ma.

### Bez gospodarstwa

Kalendarz pokazuje same prywatne zadania i wydarzenia oraz notkę z odnośnikiem do `/gospodarstwo`. Notka pojawia się też, gdy straciłeś dostęp do gospodarstwa.

### Subskrypcja w innym kalendarzu

Swoje wydarzenia możesz oglądać w Google Calendar, Apple Calendar albo Outlooku. Link „Subskrybuj w innym kalendarzu” pod kalendarzem prowadzi do `/kalendarz/subskrypcja`.

1. Wybierz „Utwórz link”.
2. Skopiuj adres (`https://…`) przyciskiem „Kopiuj adres”. Bez JavaScriptu zaznacz go w polu i skopiuj.
3. **Zapisz adres, np. w menedżerze haseł.** Później go nie zobaczysz.
4. Dodaj go w innym kalendarzu:
   - **Google Calendar** (na komputerze): „Inne kalendarze”, „+”, „Z adresu URL”, wklej adres, „Dodaj kalendarz”.
   - **Apple Calendar**:
     - na iPhonie i iPadzie: Ustawienia, Kalendarz (w nowszych wersjach Aplikacje, Kalendarz), Konta, Dodaj konto, Inne, „Dodaj subskrybowany kalendarz”, wklej adres,
     - na Macu: w Kalendarzu Plik, „Nowa subskrypcja kalendarza”.
   - **Outlook** (w przeglądarce albo nowy Outlook): „Dodaj kalendarz”, „Subskrybuj z sieci Web”.

Co jest w subskrypcji:

- Wspólne wydarzenia wszystkich gospodarstw, do których należysz w chwili odświeżenia, i Twoje prywatne wydarzenia. Po usunięciu z gospodarstwa jego wydarzenia znikają przy następnym odświeżeniu.
- Wydarzenia z ostatnich 12 miesięcy i wszystkie przyszłe. Wydarzenia cykliczne przychodzą jako serie: usunięte daty nie pojawiają się, a zmienione wystąpienia mają swoje godziny i tytuły.
- Tytuł, godziny, miejsce i notatka. Bez imion i e-maili domowników.
- Wydarzenie z godziną początku, ale bez końca, inne kalendarze pokażą jako chwilę, bez czasu trwania.
- Bez zadań, jadłospisu, terminów i wydatków.

Zasady:

- Subskrypcja jest tylko do odczytu. Zmiany wprowadzasz w Life OS.
- Godziny są w strefie Europe/Warsaw, więc kalendarz w innej strefie pokaże je przeliczone.
- Inny kalendarz sam decyduje, jak często odświeża subskrypcję: od kilku godzin do ponad doby (np. Google i Outlook w przeglądarce). Z Life OS nie da się tego przyspieszyć.
- Kanał ma limit rozmiaru. Bardzo duży kalendarz może się w nim nie zmieścić. Wtedy strona subskrypcji pokazuje „Kanał zawiera tylko część wydarzeń” z liczbą pominiętych. Pomijane są całe wydarzenia, najpierw najdawniejsze.
- Każda osoba ma własny link, niezależny od gospodarstwa.
- **Link działa jak hasło do odczytu.** Każdy, kto go zna, zobaczy Twoje wydarzenia, także prywatne. Nie udostępniaj go.
- Adres widać tylko raz, zaraz po utworzeniu, bo Life OS go nie przechowuje. Jeśli go zgubisz albo wyciekł, wybierz „Utwórz nowy link” i potwierdź. Stary adres od razu przestaje działać, a subskrypcje na wszystkich urządzeniach trzeba dodać od nowa, z nowym adresem.
- „Wyłącz link” (też z potwierdzeniem) odcina kolejne pobrania. Wydarzenia, które inny kalendarz już pobrał, zostają w nim, dopóki nie usuniesz tam subskrypcji.
- Reset hasła przez „Nie pamiętam hasła” wyłącza link. Utwórz potem nowy i dodaj kalendarz od nowa. Strona po resecie i mail o tym przypominają, jeśli link był.
- Zwykła zmiana hasła w Koncie linku nie rusza. Możesz go tam od razu wyłączyć, zaznaczając „Wyłącz też link kalendarza”.
- Strona pokazuje, od kiedy link działa i kiedy ostatnio go pobrano. Odświeżenie strony zaraz po utworzeniu linku nie tworzy drugiego.

### Adres zapamiętuje widok

Cały stan ekranu jest w adresie, więc odnośnik, odświeżenie i „Wstecz” wracają do tego samego widoku:

| Parametr | Przykład | Znaczenie |
| --- | --- | --- |
| `widok` | `miesiac`, `tydzien`, `agenda` | widok |
| `miesiac` | `2026-12` | pokazany miesiąc |
| `dzien` | `2026-12-08` | tydzień i początek agendy |
| `rodzaje` | `task,meal` | filtr rodzajów |
| `panel` | `2026-12-08` | otwarty dzień |
| `wydarzenie` | `nowe` albo `<id>` | formularz wydarzenia w panelu |
| `wystapienie` | `2026-12-15` | wystąpienie wydarzenia cyklicznego (data z reguły) |

Wszystko działa także bez JavaScriptu.
