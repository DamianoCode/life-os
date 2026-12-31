# Przepisy i Jadłospis

[← README](../README.md)

Oba moduły należą do gospodarstwa. Widzi je i zmienia każdy domownik. Bez gospodarstwa ekran zaprasza do jego utworzenia.

## Przepisy

Adres: `/przepisy`.

### Najważniejsze

- To wspólna książka kucharska gospodarstwa.
- Wyszukiwarka znajduje przepis po nazwie albo składniku. Nie zwraca uwagi na wielkość liter ani polskie znaki.
- Licznik porcji przelicza ilości od razu i niczego nie zapisuje (np. 200 g mąki na 4 porcje to 300 g na 6).

### Jak dodać przepis

1. Wybierz „Dodaj przepis”, a na telefonie „Dodaj” w dolnym pasku.
2. Wpisz nazwę, porcje, czas, źródło i przygotowanie (każda linia to jeden krok). Źródłem może być adres strony albo książka i numer strony.
3. Wklej listę składników, np. „200 g mąki”, „2 łyżki oliwy”, „2 i 1/2 szklanki mleka”, „sól do smaku”. Aplikacja rozpozna ilość, jednostkę, nazwę i uwagi.
4. Popraw, przesuń albo usuń wiersze i zapisz. Na telefonie składnik to jedna linia; dotknij jej, żeby zobaczyć pola.

Bez JavaScriptu składniki wpisuje się w jedno pole, po jednym w linii. „Edytuj” otwiera ten sam formularz. „Usuń” trwale usuwa przepis po potwierdzeniu.

### Zdjęcie przepisu

Przepis może mieć jedno zdjęcie. Widać je na stronie przepisu, a małe na liście przepisów, w „Z tego, co mam”, w Jadłospisie i na Pulpicie.

- **W formularzu:** pole „Zdjęcie” pozwala je wybrać, zmienić albo usunąć. Zapisuje się razem z przepisem.
- **Po ugotowaniu:** na stronie przepisu bez zdjęcia wybierz „Dodaj zdjęcie”. Zapisuje się od razu. Gdy zapis się nie uda, zdjęcie zostaje na ekranie z przyciskiem „Spróbuj ponownie”.
- Pasuje JPG, PNG i WebP. iPhone sam zamienia zdjęcia HEIC z galerii.
- Telefon zmniejsza zdjęcie przed wysłaniem, a aplikacja usuwa z niego miejsce i dane aparatu. Oryginału aplikacja nie przechowuje. Zdjęcie zrobione prosto z tego pola telefon może nie zapisać w galerii.
- Zdjęcia widzą tylko domownicy. Przeglądarka może trzymać obejrzane zdjęcie do 7 dni, także po wylogowaniu.
- Wybór zdjęcia wymaga JavaScriptu.

### Przepis z linku

Przepis ze strony internetowej nie trzeba przepisywać. Działa z JavaScriptem; bez niego formularz działa jak zwykle.

1. Na liście przepisów wybierz „Dodaj z linku” (na telefonie „Z linku”) albo w „Dodaj przepis” wklej adres do pola „Link do przepisu”.
2. Wybierz „Wczytaj”. Aplikacja otworzy stronę i wypełni nazwę, porcje, czas, składniki, przygotowanie i źródło.
3. Sprawdź pola i „Uwagi z odczytu” (np. „przyjęto 4 porcje”, gdy strona ich nie podaje), popraw, co trzeba, i zapisz jak zwykły przepis. Nic nie zapisuje się samo.

Co warto wiedzieć:

- Najpewniej działa ze stronami, które publikują przepis w formacie schema.org (robi to większość serwisów i blogów kulinarnych).
- Gdy strona tego formatu nie ma (np. kwestiasmaku.com, mojewypieki.com), a w aplikacji jest włączone AI, przepis z treści strony odczyta AI. Trwa to dłużej, do minuty: po kilku sekundach pod polem pojawi się „Czytam stronę przez AI…”. W „Uwagach z odczytu” zobaczysz wtedy „Przepis odczytało AI…”. **Sprawdź nazwę, składniki i kroki przed zapisem**, bo AI może coś pominąć albo źle przepisać.
- Bez AI na takiej stronie aplikacja powie „Na tej stronie nie znalazłem przepisu…” i przepis trzeba dodać ręcznie.
- Gdy AI jest włączone, składniki dostają też nazwy do listy zakupów w mianowniku („10 dag masła” trafi na listę jako „masło”). Nie widać ich w formularzu. Gdy zmienisz nazwę składnika przed zapisem, ten składnik trafi na listę pod nową nazwą. Składniki mierzone ząbkami, garściami czy pęczkami („2 ząbki czosnku”) trafiają na listę tak, jak są zapisane.
- Gdy strona podaje same nazwy składników bez ilości, „Uwagi z odczytu” poproszą o ich uzupełnienie.
- Pola, które zmienisz przed wczytaniem (albo po poprzednim wczytaniu), zostają bez zmian. Komunikat mówi, których pól to dotyczy.
- Gdy masz już przepis z tego samego adresu albo o tej samej nazwie, pod polem linku pojawi się „Ten przepis już masz: …” z odnośnikiem. To tylko podpowiedź: możesz zapisać kolejną wersję.
- Aplikacja otwiera tylko publiczne strony (bez adresów sieci domowej) i czeka na stronę najwyżej 10 sekund. Jedna osoba może wczytać do 30 linków na dobę. Odczyty z pomocą AI mają dodatkowo wspólny dzienny limit dla całej aplikacji, ustawiany przez jej właściciela. Gdy się skończy, strony w formacie schema.org dalej się wczytują (bez nazw do listy zakupów), a pozostałe trzeba dodać ręcznie albo spróbować później.
- Strona nie jest zapisywana. Zapisuje się tylko przepis, który zatwierdzisz, z adresem w polu „Źródło”. Przy odczycie przez AI tekst strony (bez menu i komentarzy) trafia do dostawcy AI wybranego przez właściciela aplikacji, a przy nazwach do listy zakupów tylko nazwy składników. Nie trafia tam adres strony ani nic o Tobie.

### Przepis z telefonu („Udostępnij”)

Oglądasz przepis w przeglądarce telefonu? Wyślij go do Life OS przez „Udostępnij”. Otworzy się „Nowy przepis” z tym linkiem i formularz wypełni się sam, jak po „Wczytaj”. Dalej wszystko jest jak wyżej: sprawdzasz pola i zapisujesz. Nic nie zapisuje się samo.

Gdy nie jesteś zalogowany, najpierw zobaczysz logowanie. Po zalogowaniu wrócisz do „Nowy przepis” z linkiem w polu, a „Wczytaj” wybierasz sam. Jeśli masz kilka gospodarstw, przepis trafi do pierwszego z listy. Inne wybierzesz w menu gospodarstwa, a link zostanie w polu.

Link do `…/przepisy/nowy?link=…` kliknięty na innej stronie internetowej tylko wpisze się w pole. Wczytanie zaczyna się dopiero po „Wczytaj”, bo otwiera stronę i może zużyć zapytanie do AI z dziennego limitu. Taki link otwarty z wiadomości (SMS, poczta, komunikator) wygląda dla przeglądarki jak udostępnienie i wczyta się sam, więc otwieraj go tylko od zaufanych osób. Nic się wtedy nie zapisze, zużyje się co najwyżej jedno miejsce w limicie.

#### Android (Chrome, Edge)

1. Otwórz Life OS w Chrome i zaloguj się.
2. Z menu przeglądarki (trzy kropki) wybierz „Zainstaluj aplikację” albo „Dodaj do ekranu głównego”, a potem „Zainstaluj”. Na ekranie pojawi się ikona Life OS i aplikacja otworzy się we własnym oknie.
3. Na stronie z przepisem wybierz „Udostępnij” (w menu przeglądarki albo przyciskiem na stronie). W arkuszu udostępniania znajdź „Life OS” (czasem trzeba przewinąć albo wybrać „Więcej”).

Life OS pojawia się w „Udostępnij” dopiero po instalacji z punktu 2. Zwykła zakładka albo skrót na ekranie tego nie dają.

#### iPhone (Safari)

Safari nie pozwala stronom pojawić się w „Udostępnij”, więc na iPhonie służy do tego skrót w aplikacji Skróty. Robisz go raz:

1. Otwórz aplikację **Skróty** i dotknij **+**, żeby utworzyć nowy skrót.
2. Otwórz szczegóły skrótu (ikona informacji w edytorze), włącz **W arkuszu udostępniania** i dotknij **Gotowe**. W polu z typami danych, które skrót odbiera, zostaw tylko **Adresy URL** i **Witryny Safari**.
3. Dodaj akcję **Pobierz adresy URL z danych wejściowych** (po angielsku *Get URLs from Input*) dla danych wejściowych skrótu.
4. Dodaj akcję kodowania adresu (po angielsku *URL Encode*; wpisz w wyszukiwarce akcji „URL” albo „koduj”) dla wyniku poprzedniego kroku.
5. Dodaj akcję **Tekst** i wpisz `https://<twoja-domena>/przepisy/nowy?link=`, a zaraz za znakiem `=` wstaw wynik kroku 4 jako zmienną. `<twoja-domena>` to adres, pod którym otwierasz Life OS.
6. Dodaj akcję **Otwórz adresy URL** z tym tekstem.
7. Nazwij skrót **Life OS — przepis** i zapisz.

Od teraz na stronie z przepisem w Safari dotknij przycisku udostępniania i wybierz **Life OS — przepis**. Safari otworzy „Nowy przepis” z linkiem, a formularz wypełni się sam. Jeśli tylko wpisze link w pole, dotknij „Wczytaj”. Nazwy akcji z kroków 3 i 4 mogą się różnić między wersjami iOS, dlatego w nawiasach są nazwy angielskie.

Life OS na ekranie głównym iPhone'a: otwórz Life OS w Safari, dotknij **Udostępnij** i wybierz **Do ekranu głównego** (gdy go nie ma, przewiń w dół i dodaj go w **Edytuj czynności**). Jeśli widzisz opcję **Otwórz jako aplikację www**, zostaw ją włączoną. Zostaw nazwę „Life OS” i dotknij **Dodaj**. Ikona otwiera aplikację bez pasków Safari. Skrót do przepisów otwiera Life OS w Safari, a nie w tej ikonie.

### Lista i strona przepisu

- Lista przepisów pokazuje porcje, czas, liczbę składników i książkę ze stroną („Kuchnia domowa, s. 42”), jeśli jest.
- Strona przepisu ma duży tekst, żeby dało się z niej gotować z telefonem albo laptopem na blacie.
- Składniki oznaczone „zwykle w domu” są wyciszone.
- Pod każdym składnikiem widać, co jest w [Zapasach](zakupy-i-zapasy.md#zapasy) dla wybranej liczby porcji: „w domu 2 opak. po 500 g”, „masz 200 g z 500 g” albo „brak w zapasach”. Jak to liczymy, opisuje [Miary przepisu a zapasy](#miary-przepisu-a-zapasy). Przy pustych zapasach przepis o nich nie wspomina.
- Link do źródła otwiera się w nowej karcie.
- Przepis z książki pokazuje „Tytuł książki, s. N”. Książkę i stronę można poprawić w „Edytuj” (tytuł do 200 znaków, strona 1–10 000).
- `?ksiazka=Tytuł` pokazuje tylko przepisy z tej książki (link „Pokaż przepisy z tej książki” po imporcie).

### Import z książki kucharskiej

Adres: `/przepisy/import` (przycisk „Importuj z książki” na liście przepisów). Działa, gdy właściciel aplikacji skonfigurował dostawcę AI, i tylko z JavaScriptem: bez niego strona mówi, że import go wymaga.

1. Wskaż e-book w PDF. Dla dużej książki możesz podać zakres stron pliku („od–do”). Plik do 200 MB: przeglądarka wczytuje go raz do pamięci i przekazuje PDF.js bez kopii.
2. Przeglądarka czyta tekst stron na tym urządzeniu i pokazuje postęp („Strona 37 z 300”). Skan bez warstwy tekstu jest odrzucany od razu, nic nie idzie na serwer.
3. Sprawdź tytuł książki (z metadanych PDF albo z nazwy pliku, do 200 znaków) i liczbę porcji do odczytu. Każda porcja to kilka stron i jedno zapytanie do dostawcy AI.
4. „Odczytaj przepisy” wysyła porcje po kolei, najwyżej dwie naraz („Porcja 7 z 42 · znaleziono 18 przepisów”). „Wstrzymaj” nie wysyła kolejnych porcji, a te już wysłane kończą się (są opłacone). „Przejdź do podglądu” w trakcie odczytu też najpierw je kończy („Kończę 1 trwającą porcję…”).
5. Podgląd: tytuł przepisu (można go poprawić; poprawki przetrwają odświeżenie strony), strona, porcje, czas, liczba składników, a po rozwinięciu składniki i kroki. „Nowy” jest zaznaczony, „już w książce przepisów” (ten sam tytuł) odznaczony. Filtr po tytule, „Zaznacz wszystkie” / „Odznacz wszystkie”.
6. „Dodaj N przepisów” zapisuje zaznaczone naraz: wszystkie albo żaden (najwyżej 1000 przepisów i 16 MB naraz; resztę zapisuje się kolejnym zapisem z tego samego importu). Po zapisie link prowadzi do listy przepisów z tej książki.

**Strona.** Gdy PDF ma numery stron z książki, przepis dostaje „s. 45”. Bez nich podgląd i zapisany przepis mówią „s. 12 pliku” (numer strony w pliku, może się różnić od drukowanego o okładkę i wstęp). Zmiana strony w edytorze przepisu zamienia ją w zwykłe „s. N”.

**Tytuły, które już są.** Przed zapisem serwer sprawdza tytuły jeszcze raz, także po poprawce tytułu w podglądzie i po zapisie z innej karty. Gdy któryś przepis już jest w książce przepisów, nic się nie zapisuje: podgląd odznacza te przepisy i pokazuje ich listę. Zaznaczony ponownie przepis zapisze się świadomie jako osobny (import jadłospisu w takiej sytuacji używa istniejącego przepisu; tu decyduje domownik, bo książka może mieć warianty).

**Zapis bez odpowiedzi.** Gdy połączenie zerwie się w trakcie zapisu, nie wiadomo, czy zapis doszedł. Podgląd blokuje wtedy wybór i pokazuje „Ponów zapis”, który wysyła dokładnie te same przepisy (także po odświeżeniu strony): serwer rozpozna powtórzenie i niczego nie doda drugi raz. Zapis z tym samym kluczem, ale innymi przepisami, serwer odrzuca.

**Limity i wznawianie.** Każdy domownik może odczytać 200 porcji na dobę (typowa książka na 300 stron to 50–100 porcji), a cała aplikacja `COOKBOOK_DAILY_LIMIT`. Zapisać można 20 importów na dobę na osobę, a gospodarstwo ma najwyżej 3000 przepisów. Gdy wybrane się nie zmieszczą, ekran mówi, ile jeszcze wejdzie, i nic nie zapisuje. Gdy trwa inny odczyt tej osoby (np. w drugiej karcie), import czeka kilka sekund z odliczaniem i rusza sam. Po wyczerpaniu limitu ekran mówi „Limit na dziś wykorzystany — wróć za 2 godz. (albo: wróć jutro), import wznowi się od porcji N”. Postęp zostaje w tej karcie przeglądarki, także po odświeżeniu strony: wystarczy wybrać ten sam plik (z tym samym zakresem stron), a odczytane porcje nie pójdą drugi raz do dostawcy. Plik jest rozpoznawany po tekście stron, nie po nazwie: inne wydanie albo inny zakres to osobny import, a przerwany zostaje nietknięty, dopóki nie wybierzesz „Zacznij od nowa”.

Porcja, której nie udało się odczytać, nie zatrzymuje reszty; na końcu „Ponów N porcji”. Porcję za dużą dla modelu ekran sam dzieli na coraz mniejsze; gdy i to nie pomoże, zostaje porcją do ponowienia z listą stron. Znalezione przepisy można zapisać w każdej chwili („Przejdź do podglądu”). Zapis nie kończy importu, dopóki zostały porcje do odczytu albo ponowienia albo niezapisane przepisy: zapisane znikają z podglądu (także gdy kolejna porcja przyniesie je jeszcze raz z zakładki), a import kończy się po „Zakończ import” albo sam, gdy nic nie zostało. Zamknięcie karty też kończy przerwany import.

**Prywatność.** Plik PDF nie opuszcza urządzenia i nie jest nigdzie zapisywany. Do serwera i dalej do dostawcy AI idzie tylko tekst stron, porcjami; serwer go nie przechowuje. W karcie przeglądarki (`sessionStorage`) zostają tylko tytuł książki, skrót jej tekstu (do rozpoznania pliku), odciski odczytanych porcji, znalezione przepisy i poprawki z podglądu; po zakończeniu importu znikają. W bazie zostają tylko zapisane przepisy. Log serwera przy błędzie zapisu ma tylko rodzaj i kod błędu, bez treści przepisów. Opis techniczny: [rozwoj.md](rozwoj.md#import-książek-kucharskich).

### Składniki na listę zakupów

1. Na stronie przepisu wybierz „Dodaj do listy zakupów”.
2. Arkusz pokazuje składniki w ilościach dla porcji ustawionych na stronie. Liczbę porcji możesz tu zmienić.
3. Odznaczone są składniki „zwykle w domu” i te, których w zapasach wystarczy. Gdy czegoś jest za mało, na listę trafia brakująca część, np. 300 g, gdy „masz 200 g z 500 g”. Zaznacz to, czego jeszcze potrzebujesz. Ilości na liście są zaokrąglone w górę do tego, co się kupuje.
4. Nazwę na liście możesz zmienić, np. „dyni” na „dynia”. Zmiana zaznacza „zapamiętaj nazwę” i przy następnym razie przepis od razu podpowie tę nazwę. Sam przepis się nie zmienia.

### Co ugotować z tego, co mam

Adres: `/przepisy?widok=z-zapasow` (przełącznik „Wszystkie” / „Z tego, co mam” pod tytułem).

Widok pokazuje przepisy gospodarstwa, które da się ugotować z tego, co jest w [Zapasach](zakupy-i-zapasy.md#zapasy). Bez AI i bez kluczy.

Karta przepisu mówi:

- „Masz w domu 5 z 7 składników”, z paskiem. Liczą się tylko składniki, których wystarczy na porcje z przepisu,
- „Zużyje: mleko — jutro”, czyli produkty z zapasów po terminie albo z terminem w ciągu 7 dni, tymi samymi słowami i kolorami co w Zapasach,
- „Brakuje: śmietany, koperek” (nazwy tak, jak w przepisie), „Za mało: mąki (masz 200 g z 500 g)” i „Sprawdź: ryżu (2 opak., nie wiadomo, ile w środku)” albo „Każdy składnik jest w domu.”.

Z karty otworzysz przepis albo wybierzesz „Dodaj braki do listy zakupów”. Otwiera się ten sam arkusz co na stronie przepisu, z zaznaczonym wszystkim, czego nie ma na pewno dość. Arkusz ma swój adres (`&braki=…`), więc „Zamknij” i wynik dodania działają także bez JavaScriptu. Bez JavaScriptu wyboru w arkuszu nie da się zmienić: dodają się zaznaczone braki.

Kolejność:

1. Najpierw przepisy, które zużywają potrzebny produkt po terminie albo z najbliższym terminem.
2. Potem te, dla których w domu jest największa część składników.
3. Potem te, w których najmniej składników brakuje albo jest za mało, a przy remisie alfabetycznie.

Widok pokazuje 20 najlepszych przepisów. „Pokaż więcej” dokłada kolejne 20 (`&ile=40`).

Przepis pojawia się tylko wtedy, gdy w domu jest co najmniej jeden jego potrzebny składnik, choćby było go za mało.

Jak aplikacja porównuje składniki z zapasami:

- Liczy się nazwa zakupowa składnika (np. „dynia” zapamiętana dla „dyni”), a bez niej nazwa z przepisu.
- Nazwy porównuje bez względu na wielkość liter, spacje, polskie znaki i typowe odmiany: „200 g mąki” znajdzie „mąka”, „2 łyżki masła” znajdzie „masło”, „3 jajek” znajdzie „jajka”, „pół kilo ziemniaków” znajdzie „ziemniaki”. Służą do tego krótka lista nieregularnych form (np. „cukru”, „sera”, „soli”) i ucięcie jednej typowej końcówki. Słowa miary („pół kilo”, „ząbki”, „pęczek”) są pomijane. Krótkie, podobne nazwy zostają osobne: „ser” to nie „serek”, a „mąka” to nie „makaron”.
- Nazwy wielowyrazowe muszą się zgadzać w całości: „mleko kokosowe” to nie „mleko”, a „Mąka pszenna” nie pasuje do „mąki”. Gdy nazwa nie pasuje, popraw ją w „Dodaj do listy zakupów” na stronie przepisu i zaznacz „zapamiętaj nazwę”. Zapamiętana nazwa ma pierwszeństwo.
- Odmiana działa tylko przy porównaniu. Na kartach, w arkuszu i na liście zakupów nazwy zostają takie, jak w przepisie.
- Ilości porównuje tak, jak opisują [Miary przepisu a zapasy](#miary-przepisu-a-zapasy). Partie wyzerowane się nie liczą.
- Składniki „zwykle w domu” nie liczą się ani do składników, ani do braków. Gdy taki produkt jest w zapasach z bliskim terminem, karta pokaże go w „Zużyje”, ale nie przesuwa to przepisu wyżej i nie wystarcza, żeby przepis się pojawił.

Z Zapasów prowadzi tu link „Przepisy z tym produktem” przy produktach w „Termin się kończy”. Adres ma wtedy postać `?widok=z-zapasow&produkt=mleko`, a „Pokaż wszystkie” zdejmuje filtr. Widok działa bez JavaScriptu.

### Ugotowane

Po gotowaniu składniki same schodzą z zapasów, ale dopiero gdy je zobaczysz i zatwierdzisz.

1. Wybierz „Ugotowane”: na stronie przepisu (jadłospis nie jest potrzebny), przy daniu w Jadłospisie (menu „⋯” albo podgląd przepisu) albo na karcie „Dziś w jadłospisie”.
2. Sprawdź porcje. Na stronie przepisu arkusz bierze liczbę, którą tam ustawisz, a przy daniu tę z planu.
3. Sprawdź składniki. Każdy mówi, ile zejdzie i z czego: „300 g z 2 opak. po 500 g, zostanie 1,4 opak.”. Możesz go odznaczyć albo poprawić ilość.
4. Zatwierdź. Arkusz pokaże, co zeszło, i przycisk „Cofnij ugotowanie”.

| Składnik | Co robi arkusz |
| --- | --- |
| jest dość | zaznaczony |
| jest za mało | zaznaczony, zabiera to, co jest, i mówi, ile brakło |
| „zwykle w domu”, „do smaku” | odznaczony |
| opakowanie nieznanej wielkości | pyta „Opakowanie ma” i zapisuje odpowiedź przy partii; możesz też wpisać, ile opakowań zeszło |
| nie da się porównać (2 cebule, w domu 1 kg) | odznaczony; możesz wpisać ilość w jednostce z zapasów |
| nie ma w zapasach | tylko informacja |

- **Kolejność:** najpierw partie z najbliższym terminem, jak przy przycisku −.
- **Cofnięcie** oddaje dokładnie to, co zeszło, także gdy partia zniknęła. Późniejsze zmiany w zapasach zostają. Zrobisz je od razu albo później: przy daniu („Ugotowane: zobacz lub cofnij”) lub na stronie przepisu („ostatnio ugotowane 28 grudnia”). Podana wielkość opakowania zostaje.
- **Dwie osoby naraz:** tego samego dania z jadłospisu nie da się odjąć dwa razy bez cofnięcia. Gdy ktoś w międzyczasie zmienił zapasy albo przepis, nic się nie zapisuje, a arkusz pokazuje nowy stan.
- **Danie bez przepisu** można tylko oznaczyć. Zapasy się nie zmieniają.
- Usunięcie przepisu albo dania nie zmienia zapasów i nie kasuje historii. Gdy usuniesz jedno i drugie, ugotowania nie da się już cofnąć na ekranie.

### Miary przepisu a zapasy

Przepis mówi „300 g ryżu”, a w szafce stoją „2 opak. po 500 g”. Aplikacja porównuje to tak samo na stronie przepisu, w „Z tego, co mam”, w „Dodaj do listy zakupów” i w „Tydzień na listę”:

| Przepis | Zapasy | Wynik |
| --- | --- | --- |
| 500 g, 500 ml | 1 kg, 2 l | dokładnie: g z kg, ml z l |
| 300 g | 2 opak. po 500 g | dokładnie, przez zawartość opakowania |
| 2 łyżki oliwy | 0,5 l | dokładnie: łyżka 15 ml, łyżeczka 5 ml, szklanka 250 ml |
| 2 szklanki mąki | 1 kg | w przybliżeniu („ok.”), z gęstości typowych produktów |
| 3 jajka | 10 szt., „jajka 10” albo 1 opak. po 10 szt. | dokładnie: liczba bez jednostki to sztuki |
| 300 g | 2 opak. bez podanej wielkości | nie wiadomo; podaj „Opakowanie ma” w Zapasach |
| 2 cebule | 1 kg | nie wiadomo |
| sól do smaku, szczypta soli | cokolwiek | wystarczy, że jest |

- Gęstości ma kilkanaście produktów: mąka, cukier, ryż, kasze, masło, mleko, śmietana, olej, oliwa, miód, sól i podobne. Reszty nie zgadujemy.
- Partie jednego produktu w różnych jednostkach sumują się, o ile da się je porównać. Gdy porównywalnych jest za mało, a jest jeszcze coś nieporównywalnego, aplikacja mówi „nie wiadomo, czy wystarczy” i zostawia składnik do kupienia. Nigdy nie udaje, że jest dość.
- „2 ząbki czosnku” to nie dwie główki: takich sztuk nie porównujemy.

---

## Jadłospis

Adres: `/jadlospis`.

### Najważniejsze

- To plan posiłków gospodarstwa na tydzień: 7 dni po 4 posiłki (śniadanie, obiad, kolacja, przekąska).
- Danie pochodzi z przepisu albo ma tylko nazwę, np. „Pizza na mieście”. Ma własne porcje i notatkę.
- Przy jednoczesnych zmianach dwóch osób wygrywa ostatni zapis.

### Nawigacja

- Strzałki obok zakresu dat („7–13 grudnia 2026”) przechodzą o tydzień. Adres ma postać `?tydzien=2026-W50`.
- „Ten tydzień” wraca do bieżącego tygodnia.
- Dzisiejszy dzień jest wyróżniony (strefa `Europe/Warsaw`).

### Jak dodać danie

**Na szerokim ekranie (od ok. 1024 px):**

1. Znajdź przepis na liście obok tygodnia (wyszukiwarka po nazwie). Poniżej ok. 1390 px listę wysuwa przycisk „Przepisy”.
2. Przeciągnij go myszą na dzień i posiłek albo wybierz „+”. Porcje startują od porcji przepisu.

Listę zwiniesz ikoną w jej nagłówku, a wróci po wybraniu „Przepisy”. Przeglądarka pamięta wybór.

**Na telefonie albo bez przeciągania:**

1. Wybierz „Dodaj” przy dniu albo „Dodaj danie” w nagłówku (na szerokim ekranie).
2. Wybierz przepis albo „Bez przepisu…” z własną nazwą.
3. Wybierz posiłek i porcje, zapisz.

Od ok. 1024 px tydzień jest siatką. Na telefonie dni stoją jeden pod drugim, a ekran otwiera się na dzisiejszym dniu.

### Przepis bez wychodzenia z jadłospisu

Kliknij danie z przepisem. Obok tygodnia (na telefonie od dołu) otworzy się przepis: zdjęcie, składniki przeliczone na porcje z planu (z tym, ile z nich jest w domu) i kroki. Stamtąd zmienisz porcje, przeniesiesz danie albo otworzysz pełną stronę przepisu. Kliknięcie z Ctrl (na Macu ⌘) otwiera przepis w nowej karcie.

### Przenoszenie i zmiany

- Zaplanowane danie przeciągniesz do innej komórki albo wyżej i niżej w tej samej.
- Przeciąganie działa z klawiatury (uchwyt „Przeciągnij: …” po fokusie, strzałki zmieniają komórkę, spacja upuszcza) i przytrzymaniem palca.
- Menu dania („⋯”) pozwala: przenieść danie, przesunąć wyżej lub niżej, zmienić porcje, dopisać notatkę, zmienić nazwę dania bez przepisu, otworzyć przepis i usunąć danie (z potwierdzeniem).
- Zmiany widać od razu. Gdy zapis się nie uda, plan wraca do poprzedniego stanu z komunikatem.
- Usunięty przepis zostawia w planie samą nazwę dania.

Otwarty ekran sam się odświeża, ale nie w trakcie przeciągania ani przy otwartym arkuszu.

### Tydzień na listę zakupów

1. Wybierz „Do listy zakupów” w nagłówku.
2. Arkusz zbiera składniki wszystkich dań z przepisów w pokazanym tygodniu:
   - ilości są przeliczone na porcje każdego dania i zsumowane po nazwie zakupowej („dyni” trafia do wiersza „dynia”),
   - gramy i kilogramy oraz mililitry i litry sumują się w jednym wierszu (1500 g to 1,5 kg). Sztuki, łyżki, szklanki i opakowania zostają osobno, ale zapas liczy się dla nich wspólnie, raz,
   - gdy przepis nie ma nazwy zakupowej, arkusz podpowiada gotową: z listy zakupów, z innego przepisu tygodnia albo z zapasów, a kilkadziesiąt częstych słów zna sam („ryżu” → „ryż”). Czego nie jest pewny, zostawia bez zmian. Nazwę zmienisz po jej dotknięciu, a przepis się nie zmienia,
   - pod nazwą widać, z których dań pochodzi wiersz.
3. Przy włączonym „Uwzględnij zapasy” (domyślnie) aplikacja odejmuje to, co jest w zapasach, np. „potrzeba 1000 g · w zapasach 500 g”. Rozpoznaje typowe odmiany nazw („szpinaku” i „szpinak”) i liczy ilości jak w [Miary przepisu a zapasy](#miary-przepisu-a-zapasy). Gdy nie wie, czy wystarczy, mówi o tym i zostawia wiersz zaznaczony.
   Propozycja zakupu jest zaokrąglona w górę do tego, co się kupuje: całe sztuki i opakowania, masa i objętość co 5, 25 albo 50 g (ml), łyżki i szklanki do połówek. „Potrzeba” i zapasy zostają dokładne, a tego, czego w domu wystarczy, zaokrąglenie nie dokłada.
4. Popraw ilości i jednostki, zaznacz wiersze i dodaj.

Ugotowane dania są pominięte, bo ich składniki już zeszły z zapasów. Składniki „zwykle w domu” i produkty, których w zapasach wystarczy, są odznaczone. Dodane pozycje scalają się z listą zakupów, a dania dostają znacznik „na liście”.

Dania już dodane są pomijane. Ponowne dodanie tego samego tygodnia (np. z drugiej, nieodświeżonej karty) jest odrzucane, chyba że zaznaczysz „Uwzględnij już dodane”. Bez JavaScriptu arkusz dodaje domyślny wybór.

Na Pulpicie można włączyć kartę „Dziś w jadłospisie”.

### Import z pliku

Format pliku, limity i gotowe polecenie dla ChatGPT opisuje [jadlospis-format.md](jadlospis-format.md).

1. Wybierz „Importuj” w nagłówku jadłospisu (adres `/jadlospis/import`).
2. Wgraj plik JSON w formacie `life-os/jadlospis` albo wklej jego treść.
3. Sprawdź podgląd. Każde danie ma znacznik „nowy przepis”, „z książki przepisów” albo „bez przepisu”.
4. Odznacz nowe przepisy, których nie chcesz w książce. Ich dania zapiszą się jako same nazwy.
5. Gdy w tych dniach są już dania, wybierz „Dopisz do istniejących dań” albo „Zastąp dania w tych dniach”, potem zatwierdź.

Ważne:

- Przepis z pliku łączy się z przepisem gospodarstwa o tej samej nazwie (bez względu na wielkość liter i polskie znaki).
- Błędy są opisane po polsku z miejscem w pliku, np. „Dzień 2026-12-15, posiłek 2 (slot): …”.
- Po zapisie widać „Zaimportowano N dań z tygodnia …”, odnośniki do tygodni i „Importuj kolejny plik”.
- Ponowne wysłanie tego samego zatwierdzenia nie dubluje dań.
- Import działa bez JavaScriptu.
