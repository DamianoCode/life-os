# Zakupy i Zapasy

[← README](../README.md)

Oba moduły należą do gospodarstwa i są wspólne dla domowników. Bez gospodarstwa ekran zaprasza do jego utworzenia. Otwarte ekrany odświeżają się same co ok. 15 sekund, gdy karta jest widoczna i nikt niczego nie edytuje.

## Zakupy

Adres: `/zakupy`. Lista jest jedna na gospodarstwo.

### Najważniejsze

- Dopisujesz tak, jak mówisz w sklepie: „mleko 2 l”.
- Dotknięcie wiersza odhacza pozycję.
- Dwie osoby w sklepie widzą nawzajem swoje odhaczenia.

### Jak dopisać pozycję

1. Wpisz w pole na górze „mleko 2 l” albo kilka linii naraz.
2. Naciśnij Enter. Kursor zostaje w polu, możesz pisać dalej.

Ta sama pozycja w tej samej jednostce się sumuje: „dynia 1 kg” dopisana do 1,5 kg dyni daje 2,5 kg. Różne jednostki zostają osobno. Dopisywanie działa bez JavaScriptu.

### Działy

Pozycje stoją w kolejności sklepu: Warzywa i owoce, Pieczywo, Nabiał, Mięso i ryby, Produkty suche, Mrożonki, Napoje, Chemia i dom, Inne. Dział aplikacja zgaduje z nazwy. W edycji pozycji możesz zmienić dział, nazwę, ilość i jednostkę.

Na szerokim ekranie działy stoją w dwóch kolumnach: czytaj najpierw całą lewą, potem prawą. Obok listy są „Zapisz wydatek”, szacowana suma i „Kupione”.

### Bez zasięgu

W sklepie bywa słaba sieć. Lista otwiera się wtedy z telefonu, a odhaczanie i dopisywanie działa dalej.

- Bez sieci otwiera się ostatnio otwarta lista: z ikony, po odświeżeniu i po zamknięciu przeglądarki. Pod tytułem jest godzina danych, np. „Dom · lista z 14:32”. Przy bardzo słabej sieci zapisana lista pokazuje się po 4 sekundach.
- Inne ekrany mówią „Bez połączenia” i mają przycisk „Otwórz listę zakupów”. Gdy sieć wróci, otwierają się same.
- „mleko 2 l” dopisane bez sieci od razu jest na liście, w swoim dziale, ze znakiem „czeka na wysłanie”. Można je odhaczyć, cofnąć i usunąć (ołówek), zanim się wyśle. Dopisane do pozycji z listy pokazuje sumę, a ołówek ma „Cofnij dopisanie”.
- Zmiana jest widoczna od razu i zapisuje się na telefonie. Przetrwa odświeżenie danych i zamknięcie karty.
- Na dole ekranu pojawia się „Bez połączenia · 3 zmiany czekają”. Gdy sieć wróci, zmiany wysyłają się same, a pasek mówi krótko „Zapisano”. Nic nie trzeba klikać.
- Aplikacja próbuje wysłać zmiany, gdy sieć wraca, gdy wracasz do karty, gdy otwierasz listę i co jakiś czas (od 2 sekund do minuty). Gdy karta jest zamknięta, zmiany czekają do następnego otwarcia listy.
- Gdy w tym czasie ktoś zmienił listę, aplikacja nie nadpisuje jego pracy, tylko mówi, czego nie zapisała, np. „„mleko” to teraz „jogurt”. Sprawdź, czy jest kupione.”. Dotyczy to pozycji usuniętej, zmienionej na inny produkt oraz cofnięcia odhaczenia pozycji, dla której ktoś zapisał już wydatek albo którą przeniósł do zapasów. Komunikat zostaje do „Rozumiem”.
- Wydatek, paragon, „Przenieś do zapasów” i „Wyczyść kupione” potrzebują połączenia. Dopóki zmiany czekają, przyciski zapisu są wyłączone, a obok jest powód.
- Edycja i usuwanie pozycji, która jest już na serwerze, pokazują bez sieci błąd, a wpisany tekst zostaje. Tak samo dopisywanie na Pulpicie.
- Wygasła sesja: pasek prosi o zalogowanie. Zmiany czekają i wysyłają się po zalogowaniu na to samo konto. Inne konto na tym urządzeniu ich nie zobaczy ani nie wyśle.
- „Wyloguj” przy czekających zmianach najpierw ostrzega, bo wylogowanie usuwa je z urządzenia.

Co jest na telefonie: tylko ostatnia lista zakupów i czekające zmiany, bez kwot, budżetu i innych ekranów. „Wyloguj” i zalogowanie innego konta usuwają zapisaną listę.

Na iPhonie Safari i ikona na ekranie początkowym mają osobne dane. Otwórz listę raz z siecią tam, gdzie będziesz jej używać. Safari kasuje dane stron nieużywanych przez 7 dni.

### Po zakupach

Masz paragon? „Mam paragon” na pasku nad listą odhaczy kupione za Ciebie (opis niżej, „Paragon z listą”). Bez paragonu:

1. Odhaczone pozycje trafiają do zwiniętej sekcji „Kupione”.
2. Nad listą (na szerokim ekranie obok niej) pojawia się pasek „3 kupione bez wydatku” z przyciskiem „Zapisz wydatek”. Pasek jest widoczny bez rozwijania „Kupione”.
3. Opcjonalnie: „Przenieś do zapasów” (opis niżej). Działa niezależnie od wydatku.
4. „Wyczyść kupione” usuwa kupione pozycje po potwierdzeniu. Nie zapisuje wydatku.

### Wydatek za zakupy

1. Na pasku nad listą wybierz „Zapisz wydatek”.
2. Arkusz pokazuje kupione pozycje bez wydatku. Wszystkie są zaznaczone. Odznacz te, które kupiono gdzie indziej, np. w drugim sklepie.
3. Wpisz kwotę z paragonu. Kategoria to Żywność, opis „Zakupy spożywcze”, data dzisiejsza. Opis możesz zmienić, np. na „Biedronka”.
4. Opcjonalnie: wybierz „Ze zdjęcia” i zrób zdjęcie paragonu. Kwota i data przychodzą z paragonu, a opis zmienia się na sprzedawcę, jeśli dało się go odczytać. Kategoria zostaje Żywność. Gdy paragon wygląda na inną, uwaga nad przyciskiem zapisu mówi „Paragon wygląda na kategorię Transport — sprawdź”.
5. Wybierz źródło płatności i „Zapisz wydatek”.

Po zapisie:

- Zaznaczone pozycje zostają w „Kupione” z dopiskiem wydatku, np. „Biedronka · zakup 45,20 zł”. Kwota to kwota zakupu z wydatku: zwrot jej nie zmienia. Domownicy widzą to samo, także po odświeżeniu strony.
- Pozycje z wydatkiem nie wracają do kolejnego wydatku. Arkusz zostaje otwarty z resztą pozycji, wszystkie znów zaznaczone, więc od razu można zapisać drugi wydatek, np. z piekarni.
- Odhaczenie pozycji z powrotem zdejmuje dopisek, a lista mówi: „Wydatek „Biedronka” zostaje w budżecie. Pozycja wróci do rozliczenia.”. Po ponownym odhaczeniu pozycja czeka na wydatek, więc uważaj, żeby nie zapisać jej drugi raz.

Błędny wydatek:

1. W Budżecie anuluj wpis („Anuluj błędny wpis”, [opis](budzet.md#anulowanie-błędnego-wpisu)).
2. Jego pozycje dostają dopisek „Biedronka · wydatek anulowany” i wracają na pasek.
3. Zapisz poprawny wydatek z paska. Zastąpi anulowany przy tych pozycjach.

Zwrot, częściowy czy pełny, niczego na liście nie zmienia.

Zasady zapisu:

- Bez zaznaczonej pozycji zapis jest zablokowany. Jeden wydatek rozlicza najwyżej 500 pozycji.
- Wydatek i dopiski zapisują się razem albo wcale. Gdy ktoś w międzyczasie usunął pozycję, odhaczył ją z powrotem, odhaczył ją na nowo (kolejny zakup tej samej pozycji) albo zapisał jej wydatek, aplikacja niczego nie zapisuje i mówi, co się zmieniło. Arkusz pokazuje wtedy aktualną listę, a wpisane dane i odznaczone pozycje zostają. Nic nie zaznacza się samo, nawet gdy zniknęła jedyna zaznaczona pozycja.
- Ponowione wysłanie tego samego formularza nie zapisuje drugiego wydatku.
- Zapis działa bez JavaScriptu, ale bez „Ze zdjęcia” i bez zachowania wpisanych pól po odmowie. Odpowiedź (zapis albo powód odmowy) pojawia się wtedy nad listą, a formularz trzeba wypełnić od nowa.
- Bez dostępu do budżetu gospodarstwa pasek się nie pojawia.

Szkic wydatku należy tylko do tego arkusza:

- „Zamknij” go zachowuje, a „Wróć do szkicu wydatku” na pasku otwiera go ponownie.
- Przeładowanie strony albo wyjście z listy gubi szkic, ale nie pozycje: czekają na wydatek. Samoczynne odświeżanie otwartej listy szkicu nie rusza.
- Szkic nie trafia do „Dodaj wydatek” w Budżecie ani na Pulpicie i odwrotnie.

Przycisk „Ze zdjęcia” działa tak jak w Budżecie (opis w [budzet.md](budzet.md#jak-dodać-wydatek-ze-zdjęcia)): tanio i szybko wypełnia kwotę, datę i sklep, z tymi samymi limitami, a zaznaczone pozycje zostają. Żeby paragon dopasował też pozycje do listy, wybierz w arkuszu „Dopasuj z paragonu” albo „Mam paragon” na pasku (opis niżej, „Paragon z listą”).

### Paragon z listą

Paragon sam podpowiada, co odhaczyć, co rozliczyć i co dopisać. Niczego nie zmienia, dopóki nie zapiszesz wydatku.

1. Wybierz „Mam paragon” na pasku nad listą. Przycisk jest dostępny także wtedy, gdy w sklepie nic nie odhaczono. W otwartym arkuszu „Zapisz wydatek” to samo robi „Dopasuj z paragonu”.
2. Zrób zdjęcie paragonu albo wybierz je z galerii. Arkusz otwiera się od razu, a odczyt trwa dłużej niż w Budżecie (zwykle kilka do kilkunastu sekund, najdłużej półtorej minuty), bo aplikacja czyta każdą pozycję. Po 20 sekundach arkusz mówi „Długi paragon, jeszcze chwilę…”. „Przerwij odczyt” zatrzymuje odczyt, a pola zostają takie, jak przed nim. „Zamknij” też przerywa odczyt.
3. Arkusz „Z paragonu” ma kwotę, datę i sklep z paragonu (z uwagami, jak w Budżecie) i pozycje w grupach:
   - **Z listy, do odhaczenia:** pozycje do kupienia, które są na paragonie. Zaznaczone.
   - **Już odhaczone, na paragonie:** kupione bez wydatku, które są na paragonie. Zaznaczone.
   - **Odhaczone, ale nie ma ich na paragonie:** pewnie z innego sklepu. Odznaczone, więc zostają kupione i czekają na swój wydatek.
   - **Spoza listy:** pozycje z paragonu, których nie ma na liście. Odznaczone. Zaznaczona trafia na listę jako kupiona z tym wydatkiem, np. żeby potem przenieść ją do zapasów. Nazwę możesz poprawić, a dział aplikacja zgaduje z nazwy.
   - **Inne pozycje z listy** (zwinięte): pozycje do kupienia, których paragon nie dopasował. Odznaczone.
4. Popraw, co trzeba. Pozycja dopasowana źle: odznacz ją i zaznacz właściwą w „Inne pozycje z listy”. Przy każdej dopasowanej pozycji widać, jak wygląda na paragonie, np. „na paragonie: MLEKO UHT3,2% 1L · 3,49 zł”. Kwota ma „zł” tylko przy paragonie w złotych; w innej walucie widać jej kod, bez przeliczania.
5. „Zapisz wydatek”.

Jeden zapis robi wszystko naraz albo nic: odhacza wybrane pozycje do kupienia, dopisuje wybrane spoza listy jako kupione, zapisuje wydatek i łączy z nim wszystkie wybrane. Gdy ktoś w międzyczasie usunął, odhaczył albo zmienił pozycję do kupienia, aplikacja niczego nie zapisuje i mówi, co się zmieniło, np. „już odhaczone przez kogoś: „chleb””. Arkusz pokazuje wtedy grupy według aktualnej listy, bez ponownego odczytu: chleb przechodzi do „Już odhaczone, na paragonie”. Twoje odznaczenia zostają, także gdy pozycja przechodzi do innej grupy.

- Pozycja, którą ktoś zmienił w trakcie odczytu (np. „mleko” na „jogurt”) albo kupił jeszcze raz, ma dopisek „zmieniona od odczytu, sprawdź” i nie jest zaznaczona. Pozycja do kupienia zmieniona od odczytu i pozycja kupiona jeszcze raz, zaznaczone mimo to, dają przy zapisie komunikat o zmianie i nic się nie zapisuje. Kupiona pozycja, której zmieniono tylko nazwę, zapisze się po ręcznym zaznaczeniu: zaznaczenie potwierdza, że to ona jest na paragonie. Odczytaj paragon jeszcze raz albo zostaw ją odznaczoną.
- Pozycja z paragonu, której model nie dopasował, ale która ma tę samą nazwę co pozycja do kupienia („Chleb” i „chleb”), jest dopasowana do niej. Lista nie dostaje drugiego chleba.

- „Zamknij” i przeładowanie strony niczego nie zmieniają na liście. Pozycje z paragonu żyją tylko w otwartym arkuszu. Po przeładowaniu trzeba odczytać paragon jeszcze raz.
- Zbyt długi paragon (ponad 150 pozycji), za długa odpowiedź modelu, odczyt pozycji ponad ok. minutę albo lista ponad 200 pozycji: arkusz mówi o tym i wypełnia tylko kwotę, datę i sklep. Taki drugi odczyt liczy się do limitów osobno. Pozycje zaznaczasz wtedy sam: na start nic nie jest zaznaczone, bo kupione mogą być z kilku sklepów. Wybór zostaje po zamknięciu arkusza.
- Paragon bez rozpoznanych pozycji: arkusz zostaje zwykłym „Zapisz wydatek” z uwagą „Na paragonie nie rozpoznano pozycji” i bez zaznaczeń.
- Ceny pozycji zapisują się razem z wydatkiem (opis niżej, „Ceny”). „Zapisz też ceny niezaznaczonych pozycji” jest włączone. Po wyłączeniu zostają tylko ceny zaznaczonych.
- Ilość z paragonu zapisuje się przy pozycji dopasowanej do linii paragonu, z której odczytano ilość, np. 2 szt. przy „mleko” bez ilości. Arkusz pokazuje ją przy linii: „na paragonie: SER GOUDA WAG. · 8,99 zł · z paragonu 0,535 kg”, a gdy paragon nie podał jednostki, „z paragonu 2 (bez jednostki)”. Lista dalej pokazuje własną ilość, a z paragonu korzysta „Przenieś do zapasów” (opis niżej).
- Pozycja zaznaczona ręcznie (np. w „Inne pozycje z listy” po poprawce złego dopasowania) nie dostaje ilości z paragonu. Podpowiedź w „Przenieś do zapasów” bierze wtedy ilość z listy.
- Gdy ktoś po odczycie zmienił nazwę pozycji na inny produkt („mleko” na „jogurt”), zapis nic nie zapisuje i mówi „zmienione na liście: „jogurt””. Po ponownym zaznaczeniu pozycji z nową nazwą zapis przejdzie. Późniejsza zmiana nazwy na inny produkt zapomina ilość z paragonu. Zmiana działu, ilości na liście albo samej pisowni („Mleko” zamiast „mleko”) jej nie zmienia.

Prywatność i koszt: do dostawcy AI trafia zdjęcie paragonu i nazwy pozycji z listy (do kupienia i kupione bez wydatku, z ilościami), bez imion i innych danych. Zdjęcie nie jest przechowywane. Z paragonu lista zapamiętuje tylko to, co zapisujesz: kupioną ilość i jednostkę dopasowanych pozycji oraz nazwę, ilość i jednostkę pozycji dopisanych spoza listy (nazwę po polsku, którą możesz poprawić). Historia cen zapamiętuje nazwę z paragonu (np. „MLEKO UHT3,2% 1L”), nazwę produktu, ilość, cenę i sprzedawcę. Odczyt w Zakupach jest wolniejszy i droższy niż w Budżecie, bo model zwraca każdą pozycję. Liczy się do tych samych limitów odczytów co Budżet. Dlatego „Ze zdjęcia” w arkuszu czyta tylko sumę, a pozycje tylko „Mam paragon” i „Dopasuj z paragonu”.

### Wyczyść kupione

1. W sekcji „Kupione” wybierz „Wyczyść kupione”.
2. Potwierdzenie mówi, ile pozycji zniknie. Gdy część z nich nie ma wydatku, mówi też o tym („2 z nich bez wydatku”) i daje przycisk „Najpierw zapisz wydatek”, który otwiera arkusz wydatku.
3. „Tak, wyczyść” usuwa wszystkie kupione pozycje, także te bez wydatku. Budżet się nie zmienia.

Gdy ktoś w międzyczasie odhaczył inną pozycję albo zmienił rozliczenie, aplikacja nic nie usuwa i pokazuje potwierdzenie od nowa, z aktualną liczbą pozycji. Działa też bez JavaScriptu.

Wyczyszczenie listy nie usuwa zapisanych cen. Skrót listy z szybkim dopisywaniem jest domyślnie widoczny na Pulpicie. Można go ukryć w „Dostosuj”.

### Ceny

Adres: `/zakupy/ceny`, przycisk „Ceny” w nagłówku Zakupów. Odpowiada na pytania: ile zwykle płacę, gdzie jest taniej i co podrożało.

**Skąd się biorą.** Z paragonów z „Mam paragon” i „Dopasuj z paragonu”, przy zapisie wydatku. „Ze zdjęcia” czyta samą sumę, więc cen nie daje. Bez odczytu paragonów ekran pokazuje to, co już zebrano.

**Co widać:**

- Przy produkcie: ostatnia cena, dzień i sklep, zakres z ostatnich 6 miesięcy i najtańszy sklep (gdy są ceny z co najmniej dwóch).
- Na stronie produktu: zwykła cena, ceny według sklepów, wykres i tabela wszystkich zakupów.
- Na liście zakupów: „zwykle ok. 7,99 zł” przy pozycji do kupienia i „Szacowana suma: ok. 85 zł · bez cen: 4 pozycje” pod listą, a na szerokim ekranie obok niej. Bez sieci ich nie ma.

„Zwykle” to środkowa cena z ostatnich 6 miesięcy. Opakowania kupuje się całe, więc „mąka 200 g” to cena całej torby. Gdy lista nie mówi ile, liczy się jedno opakowanie, a przy towarze na wagę tyle, ile zwykle płacisz naraz.

**Co z czym porównujemy.** Tylko cenę za kilogram, litr albo sztukę:

| Na paragonie | Cena porównywalna |
| --- | --- |
| „MLEKO UHT 3,2% 1L”, 2 szt., 6,98 zł | 3,49 zł/l |
| „WODA 6x1,5L”, 1 opak., 11,94 zł | 1,33 zł/l |
| „POMIDORY”, 0,535 kg, 8,99 zł | 16,80 zł/kg |
| „JAJKA L 10SZT”, 11,99 zł | 1,20 zł/szt. |
| „SERNIK”, 1 opak. | brak, sama cena za opakowanie |
| „MAKARON 500G+100G” albo paragon bez ilości | brak, bo nie wiadomo na pewno |

**Rabaty, kaucje i zwroty:**

- Rabat przy produkcie (OPUST w Biedronce, rabat w Lidlu) jest odjęty: liczy się cena zapłacona. Gdy odczyt wypisał rabat osobno i nie wiadomo, czy go odjął, cena się nie zapisuje.
- Rabat na cały paragon (kupon, punkty) nie zmienia cen produktów.
- Kaucja i oddane opakowania nie są ceną produktu.
- Produkt zwrócony na tym samym paragonie nie daje ceny.
- Paragon w innej walucie nie daje cen.

**„Podrożało” i „potaniało”** porównuje ostatni zakup z wcześniejszymi w tym samym sklepie. Potrzebuje co najmniej 3 zakupów z 6 miesięcy i różnicy od 5%. Procent jest zaokrąglony do 5. Promocja też może dać „potaniało”.

**Poprawki** (na stronie produktu):

- „Nazwa i łączenie”: zmień nazwę albo wybierz „To samo co” i „Połącz” („masło” i „masło extra”). Działa też dla następnych paragonów. „Rozłącz” cofa połączenie.
- „Popraw” przy zakupie: popraw sklep, tylko na tym paragonie albo wszędzie, albo usuń błędną cenę. Wydatek się nie zmienia.

Ten sam produkt poznajemy po nazwie bez wielkości opakowania, wielkości liter i typowych odmian. Resztę łączysz sam. Sklep bierze się z opisu wydatku i sprzedawcy, a popularne sieci mają jedną nazwę: „Jeronimo Martins” to „Biedronka”.

**Wydatek a ceny.** Anulowanie wydatku wyłącza jego ceny. Zwrot ich nie zmienia. Po anulowaniu poprawny wydatek ma ceny tylko wtedy, gdy odczytasz paragon jeszcze raz.

### Z listy zakupów do zapasów

1. W sekcji „Kupione” wybierz „Przenieś do zapasów”.
2. Arkusz pokazuje odhaczone pozycje, których jeszcze nie ma w zapasach. Wszystkie są zaznaczone.
3. Odznacz zbędne, popraw kupioną ilość i jednostkę, dopisz termin ważności, zmień miejsce (aplikacja zgaduje je z nazwy). Przy opakowaniach i sztukach pole „Opakowanie ma” podpowiada wielkość, którą ten produkt miał w zapasach ostatnio.
4. Zatwierdź. Lista pokaże „Przeniesiono N pozycji do zapasów.” z linkiem „Zobacz zapasy”.

Skąd arkusz bierze ilość:

1. Z paragonu, gdy pozycja zapisała się z arkusza „Z paragonu” z ilością. Przy nazwie widać np. „z paragonu 2 szt.”. Dotyczy też pozycji dopisanych spoza listy. Wyjątek: paragon bez jednostki przy liście z jednostką (niżej).
2. Z listy, z dopiskiem np. „na liście 1 l”.
3. 1, gdy pozycja nie ma ilości.

Gdy paragon mówi co innego niż lista, arkusz podpowiada ilość i jednostkę z paragonu i pokazuje obie, np. „na liście 1 l · z paragonu 2 szt.”. Jednostki nie są przeliczane: popraw ilość ręcznie, jeśli w zapasach chcesz litry. Odhaczenie pozycji z powrotem zapomina ilość z paragonu, tak jak wydatek.

Paragon bez jednostki („2”) przy liście z jednostką („mleko 1 l”) nic nie mówi o jednostce. Arkusz podpowiada wtedy ilość i jednostkę z listy, żeby w zapasach nie powstało drugie „mleko” bez jednostki, i pokazuje obie: „na liście 1 l · z paragonu 2 (bez jednostki)”. Gdy lista też nie ma jednostki, podpowiada „2” z dopiskiem „z paragonu 2”. Aplikacja nie zgaduje „szt.”.

Ilości w gramach, kilogramach, mililitrach i litrach widać wszędzie (lista, arkusze, Zapasy) z dokładnością do trzech miejsc po przecinku, bez końcowych zer: „0,535 kg”, „1,5 kg”. Sztuki, łyżki i szklanki zostają z ułamkami („½ szkl.”).

Gdy ktoś w międzyczasie zmienił pozycję (np. zapisał paragon z inną ilością), przeniesienie nic nie zmienia i mówi „Ktoś zmienił w międzyczasie: „mleko”. Nic nie przeniesiono. Sprawdź podpowiedzi i przenieś jeszcze raz.”. Arkusz pokazuje wtedy aktualne podpowiedzi przy zmienionych pozycjach, a wpisane wartości przy pozostałych zostają.

Przeniesione pozycje mają znacznik „w zapasach” i nie są proponowane ponownie. Nic nie trafia do zapasów samo. Ponowione wysłanie tego samego formularza nie zwiększa stanu drugi raz. Działa bez JavaScriptu.

---

## Zapasy

Adres: `/zapasy`.

### Najważniejsze

- Pokazuje, co jest w domu, według miejsc: Lodówka, Zamrażarka, Szafka, Inne.
- Sekcja „Termin się kończy” na górze (na szerokim ekranie obok listy) mówi, co trzeba zużyć najpierw.
- Przyciski − i + zmieniają stan od razu.

### Jak dodać produkt

1. Wpisz w pole na górze „jajka 10”, „mleko 2 l” albo „ryż 2 opak. po 500 g”, albo kilka linii naraz. „mleko 2 x 1 l” i „mleko 2x1l” to dwa opakowania po litrze.
2. Opcjonalnie: wybierz termin ważności i miejsce pod polem.
3. Zatwierdź.

Bez wybranego miejsca aplikacja zgaduje je z nazwy: mleko trafia do lodówki, a ryż do szafki. Dodawanie działa bez JavaScriptu.

### Produkty i partie

- Produkt to nazwa z jednostką.
- **Opakowanie ma:** partia liczona w opakowaniach, sztukach albo bez jednostki może mieć wielkość opakowania, np. 500 g. Wiersz mówi wtedy „2 opak. po 500 g” i „razem 1 kg”, a przepisy wiedzą, czy [wystarczy](kuchnia.md#miary-przepisu-a-zapasy). Wielkość wpiszesz przy dodawaniu albo w edycji partii. Gdy pole jest puste, „Ostatnio 500 g” wpisuje ostatnią znaną.
- Opakowania różnej wielkości to osobne partie. Partia bez podanej wielkości też nie łączy się z partią, która ją ma.
- Ten sam produkt z różnymi terminami to osobne partie. Wiersz pokazuje ich sumę i najbliższy termin.
- Dotknięcie wiersza rozwija partie. Każdą można poprawić (ilość, wielkość opakowania, miejsce, termin) albo usunąć po potwierdzeniu.
- Gdy inny domownik zmienił tę samą partię w międzyczasie, aplikacja pokazuje zapisane wartości i pozwala zapisać jeszcze raz.

### Przyciski − i +

Krok zależy od jednostki:

| Jednostka | Krok |
| --- | --- |
| g, ml | 100 |
| kg, l | 0,5 |
| pozostałe | 1 |

Minus zabiera najpierw z partii o najbliższym terminie.

Składniki ugotowanego dania schodzą razem, przyciskiem „Ugotowane” przy przepisie albo daniu ([opis](kuchnia.md#ugotowane)).

### Terminy i zużyte produkty

- **„Termin się kończy”** zbiera produkty po terminie i te, którym zostało najwyżej 7 dni („po terminie 2 dni”, „dziś”, „jutro”, „za 5 dni”). Kolor odróżnia ostatnie 3 dni od reszty tygodnia. Na telefonie widać trzy najpilniejsze, resztę pokaże „Pokaż wszystkie”. Link „Przepisy z tym produktem” przy produkcie (na telefonie i na szerokim ekranie ikona garnka) otwiera przepisy, które go zużyją (opis w [kuchnia.md](kuchnia.md#co-ugotować-z-tego-co-mam)).
- **„Skończyło się”** to zwinięta sekcja z produktami zużytymi do zera. Stamtąd dodasz produkt do listy zakupów albo go usuniesz.

Na Pulpicie można włączyć kartę „Zapasy: termin się kończy”.

### Przegląd zapasów

Cotygodniowe sprawdzenie przy lodówce. Przycisk „Przegląd zapasów” w nagłówku, adres `/zapasy/przeglad`.

1. Popraw ilości partii (pogrupowane według miejsc).
2. Zużyte wyzeruj przyciskiem „Wyzeruj”.
3. Brakujące wpisz w „Dopisz brakujące”, jedna linia to jeden produkt, np. „chleb 1” albo „ryż 2 opak. po 500 g”.
4. Sprawdź licznik „Zmienione: N” i wybierz „Zapisz przegląd”.

Zasady zapisu:

- Zapisuje się tylko wiersz, w którym ilość różni się od tej z chwili otwarcia.
- Partii zmienionej w międzyczasie przez kogoś innego aplikacja nie nadpisuje. Reszta zmian się zapisuje, a przy tej partii widać „Ktoś zmienił w międzyczasie: teraz X, Ty chciałeś Y” z wyborem „Zostaw ich wartość” albo „Zapisz moją”.
- Partia usunięta w międzyczasie znika z przeglądu z informacją.
- Powtórzone wysłanie tego samego formularza niczego nie dopisuje drugi raz.
- Wyjście z niezapisanymi zmianami wymaga potwierdzenia przeglądarki.

Zapis działa bez JavaScriptu, ale wtedy bez „Wyzeruj” i licznika.
