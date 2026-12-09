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

### Po zakupach

1. Odhaczone pozycje trafiają do zwiniętej sekcji „Kupione”.
2. Opcjonalnie: „Przenieś do zapasów” (opis niżej).
3. „Wyczyść kupione” usuwa kupione pozycje po potwierdzeniu.
4. Aplikacja proponuje zapisanie wydatku: kategoria Żywność, dzisiejsza data, opis „Zakupy spożywcze”. Pole kwoty jest puste: wpisz kwotę z paragonu. Bez „Zapisz wydatek” budżet się nie zmienia.
5. Opcjonalnie: w „Dodaj wydatek” wybierz „Ze zdjęcia” i zrób zdjęcie paragonu. Kwota i data przychodzą z paragonu, a opis zmienia się na sprzedawcę („Biedronka”), jeśli dało się go odczytać. Kategoria zostaje Żywność. Gdy paragon wygląda na inną, uwaga nad przyciskiem zapisu mówi „Paragon wygląda na kategorię Transport — sprawdź”. Sprawdź pola oznaczone „z paragonu — sprawdź” i zapisz.

Szkic propozycji należy tylko do niej:

- „Zamknij” w arkuszu go zachowuje, a „Wróć do szkicu wydatku” otwiera go ponownie.
- „Odrzuć szkic” (tak brzmi „Nie teraz”, gdy coś już wpisano albo odczytano) zamyka propozycję razem ze szkicem.
- Każde kolejne „Wyczyść kupione” daje nową propozycję z czystym formularzem, także gdy poprzednia jeszcze wisi na ekranie.
- Przeładowanie strony albo wyjście z listy gubi propozycję i jej szkic. Samoczynne odświeżanie otwartej listy ich nie rusza.
- Szkic nie trafia do „Dodaj wydatek” w Budżecie ani na Pulpicie i odwrotnie. Odczyt, który przyjdzie po odrzuceniu propozycji, niczego nie wypełnia.

 Przycisk „Ze zdjęcia” działa tak jak w Budżecie (opis w [budzet.md](budzet.md#jak-dodać-wydatek-ze-zdjęcia)), także z tymi samymi limitami.

Lista nie zna cen. Skrót listy z szybkim dopisywaniem jest domyślnie widoczny na Pulpicie. Można go ukryć w „Dostosuj”.

### Z listy zakupów do zapasów

1. W sekcji „Kupione” wybierz „Przenieś do zapasów”.
2. Arkusz pokazuje odhaczone pozycje, których jeszcze nie ma w zapasach. Wszystkie są zaznaczone.
3. Odznacz zbędne, popraw kupioną ilość i jednostkę (pozycja bez ilości startuje od 1), dopisz termin ważności, zmień miejsce (aplikacja zgaduje je z nazwy).
4. Zatwierdź. Lista pokaże „Przeniesiono N pozycji do zapasów.” z linkiem „Zobacz zapasy”.

Przeniesione pozycje mają znacznik „w zapasach” i nie są proponowane ponownie. Nic nie trafia do zapasów samo. Ponowione wysłanie tego samego formularza nie zwiększa stanu drugi raz. Działa bez JavaScriptu.

---

## Zapasy

Adres: `/zapasy`.

### Najważniejsze

- Pokazuje, co jest w domu, według miejsc: Lodówka, Zamrażarka, Szafka, Inne.
- Sekcja „Termin się kończy” na górze mówi, co trzeba zużyć najpierw.
- Przyciski − i + zmieniają stan od razu.

### Jak dodać produkt

1. Wpisz w pole na górze „jajka 10” albo „mleko 2 l”, albo kilka linii naraz.
2. Opcjonalnie: wybierz termin ważności i miejsce pod polem.
3. Zatwierdź.

Bez wybranego miejsca aplikacja zgaduje je z nazwy: mleko trafia do lodówki, a ryż do szafki. Dodawanie działa bez JavaScriptu.

### Produkty i partie

- Produkt to nazwa z jednostką.
- Ten sam produkt z różnymi terminami to osobne partie. Wiersz pokazuje ich sumę i najbliższy termin.
- Dotknięcie wiersza rozwija partie. Każdą można poprawić (ilość, miejsce, termin) albo usunąć po potwierdzeniu.
- Gdy inny domownik zmienił tę samą partię w międzyczasie, aplikacja pokazuje zapisane wartości i pozwala zapisać jeszcze raz.

### Przyciski − i +

Krok zależy od jednostki:

| Jednostka | Krok |
| --- | --- |
| g, ml | 100 |
| kg, l | 0,5 |
| pozostałe | 1 |

Minus zabiera najpierw z partii o najbliższym terminie.

### Terminy i zużyte produkty

- **„Termin się kończy”** zbiera produkty po terminie i te, którym zostało najwyżej 7 dni („po terminie 2 dni”, „dziś”, „jutro”, „za 5 dni”). Kolor odróżnia ostatnie 3 dni od reszty tygodnia. Link „Przepisy z tym produktem” przy produkcie otwiera przepisy, które go zużyją (opis w [kuchnia.md](kuchnia.md#co-ugotować-z-tego-co-mam)).
- **„Skończyło się”** to zwinięta sekcja z produktami zużytymi do zera. Stamtąd dodasz produkt do listy zakupów albo go usuniesz.

Na Pulpicie można włączyć kartę „Zapasy: termin się kończy”.

### Przegląd zapasów

Cotygodniowe sprawdzenie przy lodówce. Przycisk „Przegląd zapasów” w nagłówku, adres `/zapasy/przeglad`.

1. Popraw ilości partii (pogrupowane według miejsc).
2. Zużyte wyzeruj przyciskiem „Wyzeruj”.
3. Brakujące wpisz w „Dopisz brakujące”, jedna linia to jeden produkt, np. „chleb 1”.
4. Sprawdź licznik „Zmienione: N” i wybierz „Zapisz przegląd”.

Zasady zapisu:

- Zapisuje się tylko wiersz, w którym ilość różni się od tej z chwili otwarcia.
- Partii zmienionej w międzyczasie przez kogoś innego aplikacja nie nadpisuje. Reszta zmian się zapisuje, a przy tej partii widać „Ktoś zmienił w międzyczasie: teraz X, Ty chciałeś Y” z wyborem „Zostaw ich wartość” albo „Zapisz moją”.
- Partia usunięta w międzyczasie znika z przeglądu z informacją.
- Powtórzone wysłanie tego samego formularza niczego nie dopisuje drugi raz.
- Wyjście z niezapisanymi zmianami wymaga potwierdzenia przeglądarki.

Zapis działa bez JavaScriptu, ale wtedy bez „Wyzeruj” i licznika.
