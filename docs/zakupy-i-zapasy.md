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
2. Nad listą pojawia się pasek „3 kupione bez wydatku” z przyciskiem „Zapisz wydatek”. Pasek jest widoczny bez rozwijania „Kupione”.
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

Przycisk „Ze zdjęcia” działa tak jak w Budżecie (opis w [budzet.md](budzet.md#jak-dodać-wydatek-ze-zdjęcia)), także z tymi samymi limitami.

### Wyczyść kupione

1. W sekcji „Kupione” wybierz „Wyczyść kupione”.
2. Potwierdzenie mówi, ile pozycji zniknie. Gdy część z nich nie ma wydatku, mówi też o tym („2 z nich bez wydatku”) i daje przycisk „Najpierw zapisz wydatek”, który otwiera arkusz wydatku.
3. „Tak, wyczyść” usuwa wszystkie kupione pozycje, także te bez wydatku. Budżet się nie zmienia.

Gdy ktoś w międzyczasie odhaczył inną pozycję albo zmienił rozliczenie, aplikacja nic nie usuwa i pokazuje potwierdzenie od nowa, z aktualną liczbą pozycji. Działa też bez JavaScriptu.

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
