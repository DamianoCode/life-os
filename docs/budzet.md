# Budżet

[← README](../README.md)

Adres: `/budzet`. Wymaga gospodarstwa.

## Najważniejsze

- Budżet planuje się na miesiąc, w PLN. Kwoty przyjmują przecinek albo kropkę i są zapisywane w groszach.
- Ekran ma pięć zakładek: **Przegląd**, **Wydatki**, **Opłaty**, **Cele** i **Plan**. Na telefonie są pod nazwą miesiąca, a „Dodaj wydatek” unosi się w prawym dolnym rogu (poza zakładką Plan, gdzie u dołu jest podsumowanie z „Zapisz plan”, i zakładką Opłaty, gdzie wydatek zapisuje „Zapłacone”). Strzałki obok miesiąca przechodzą do poprzedniego lub następnego, a dotknięcie jego nazwy otwiera listę miesięcy: dwanaście z wybranego roku, ze strzałkami do innych lat. Wygląda tak samo w każdej przeglądarce i działa z klawiatury oraz bez JavaScriptu.
- Kategorie są stałe: Mieszkanie, Rachunki, Żywność, Transport, Pozostałe.
- Domyślny miesiąc i data liczą się w strefie `Europe/Warsaw`.

## Plan miesiąca

Zakładka **Plan**.

1. Wybierz miesiąc.
2. Wpisz planowane wpłaty domowników i limity kategorii.
3. Wybierz „Zapisz plan”.

Zapisany plan pokazuje sumę wpłat, sumę limitów i różnicę między nimi.

- Plan może edytować każdy domownik.
- Pod limitem kategorii widać, ile zajmują z niego [stałe opłaty](#stałe-opłaty) tego miesiąca i o ile przekraczają limit. Limitu nic nie zmienia samo.
- Jeśli ktoś zapisał nowszą wersję albo zmienił się skład gospodarstwa, odśwież plan przed kolejnym zapisem.
- Kwoty byłych domowników zostają w planach swoich miesięcy i wliczają się do sumy.

## Wydatki

### Jak dodać wydatek

1. Wybierz „Dodaj wydatek” (albo „Zapisz wydatek” na pasku nad listą zakupów, opis w [zakupy-i-zapasy.md](zakupy-i-zapasy.md#wydatek-za-zakupy)).
2. Wpisz opis, kwotę, kategorię i datę zakupu.
3. Wybierz źródło płatności:
   - „Ze wspólnej puli”: formularz przypomina, ile jest dostępne,
   - płatność prywatna: wskaż płatnika,
   - „Z rezerwacji na cel”: wskaż cel (opis w [Celach](#cele-oszczędzania)).
4. Zapisz.

Wydatek można zapisać także w miesiącu bez planu. Ponowienie tej samej operacji nie nalicza zakupu drugi raz.

Wydatek za zakupy z listy zapisuje się tak samo (te same źródła płatności i zasady puli i celów), a dodatkowo oznacza wybrane kupione pozycje jako rozliczone ([opis](zakupy-i-zapasy.md#wydatek-za-zakupy)). Zwrot takiego wydatku nie zmienia listy zakupów. Po anulowaniu jego pozycje wracają do rozliczenia z dopiskiem „wydatek anulowany” i można zapisać poprawny wydatek.

### Jak dodać wydatek ze zdjęcia

Paragon albo faktura wypełnia formularz za Ciebie. Zapisujesz dopiero po sprawdzeniu, tym samym przyciskiem co zwykle.

1. Wybierz „Dodaj wydatek” (albo „Zapisz wydatek” na pasku nad listą zakupów, opis w [zakupy-i-zapasy.md](zakupy-i-zapasy.md#wydatek-za-zakupy)).
2. Wybierz „Ze zdjęcia”. Telefon pozwoli zrobić zdjęcie albo wybrać je z galerii. Można też wybrać PDF, jeśli dostawca odczytu go obsługuje (podpowiedź pod przyciskiem to mówi).
3. Poczekaj chwilę na „Odczytuję paragon…”.
4. Sprawdź pola oznaczone „z paragonu — sprawdź” i uwagi nad przyciskiem zapisu.
5. Wybierz źródło płatności i zapisz.

- **Co się wypełnia:** opis (sprzedawca), kwota do zapłaty, kategoria i data zakupu. Czego nie udało się odczytać, zostaje bez zmian, a uwaga mówi, co uzupełnić. Kursor staje na pierwszym pustym polu, a gdy wszystko jest wypełnione, na nagłówku „Nowy wydatek”, więc sprawdzanie zaczyna się od góry. Uwagi czytnik ekranu odczyta przy przycisku zapisu.
- **Źródła płatności nie ustawia odczyt.** Zostaje to, co było wybrane.
- **Inny miesiąc:** po odczycie miesiąc idzie za datą zakupu, także poprawioną ręcznie. Gdy to inny miesiąc niż otwarty ekran, formularz pokazuje „Wydatek trafi do: listopad 2026” i zapisuje wydatek w tamtym miesiącu. Po zapisie pojawia się link do tego miesiąca. Ręczny wpis bez paragonu zostaje w otwartym miesiącu, jak dotąd.
- **Kwota tylko w PLN.** Przy walucie obcej odczyt nie uzupełnia kwoty. Wpisz ją w PLN.
- **Kolejne zdjęcie:** nowy odczyt zastępuje wszystko, co wpisał poprzedni. Zostaje to, co wpisano lub poprawiono ręcznie, i źródło płatności.
- **Błąd odczytu:** krótki komunikat, a formularz zostaje do wypełnienia ręcznie.
- **Limit:** 10 odczytów na 10 minut i 50 na dobę na osobę oraz wspólny limit dobowy całej aplikacji (domyślnie 200). Po przekroczeniu komunikat mówi, za ile można spróbować.
- **Plik:** JPG, PNG, WebP albo PDF (jeśli dostawca go obsługuje), do 5 MB. Przeglądarka zmniejsza zdjęcie przed wysłaniem (do 2000 px dłuższego boku), więc zwykle mieści się z zapasem.
- **Prywatność:** plik trafia tylko do skonfigurowanego dostawcy odczytu. Aplikacja go nie przechowuje (co robi dostawca, opisuje [rozwoj.md](rozwoj.md#porównanie-dostawców)). Sam odczyt niczego nie zapisuje w budżecie.
- **Kiedy przycisku nie ma:** gdy serwer nie ma skonfigurowanego dostawcy AI (zmienne `AI_*`, opis w [rozwoj.md](rozwoj.md#dostawca-ai)) albo przeglądarka nie uruchomiła JavaScriptu. Ręczny wpis działa wtedy jak zwykle.
- **Po zakupach:** w „Zapisz wydatek” na liście zakupów kategoria zostaje Żywność, a opis „Zakupy spożywcze”, gdy paragon nie pokazuje sprzedawcy. Inna kategoria z paragonu daje tylko uwagę do sprawdzenia. „Ze zdjęcia” czyta tam tylko pięć pól, jak tutaj. Pozycje paragonu i dopasowanie do listy dają osobne przyciski „Mam paragon” i „Dopasuj z paragonu”, wolniejsze i droższe ([opis](zakupy-i-zapasy.md#paragon-z-listą)).
- **Przerwanie:** w trakcie odczytu „Przerwij odczyt” zatrzymuje go, a pola zostają takie, jak przed nim. Po 20 sekundach czytnik ekranu usłyszy „Długi paragon, jeszcze chwilę…”.

### Co pokazuje Przegląd

- **Karta miesiąca**: osobno pozostały limit i kwota dostępna we wspólnej puli, ile dni zostało i ile wypada na dzień.
- **„Wydatki a plan”**: każda kategoria jako pasek z opisem „zostało …” albo „ponad limit o …”. Czytniki ekranu dostają tabelę z limitem, wydatkami netto i różnicą.
- Skróty: stałe opłaty (ile zostało do zapłaty), wspólna pula, saldo planu, cele i trend.

### Wydatki miesiąca

Zakupy są pogrupowane po dniach. Filtr pokazuje wydatki wybranej osoby albo wspólnej puli.

### Zwrot od sprzedawcy

1. Rozwiń zakup na liście.
2. Wybierz „Zarejestruj zwrot”.
3. Podaj kwotę i dzień otrzymania zwrotu.

- Kilka zwrotów może sumować się najwyżej do kwoty zakupu.
- Koszt spada w miesiącu otrzymania zwrotu. Miesiąc bez zakupów może więc mieć ujemne wydatki netto.
- Zwrot do puli zwiększa jej saldo. Zwrot do prywatnego płatnika nie zmienia salda puli.

### Anulowanie błędnego wpisu

Dla zakupu bez zwrotów:

1. Rozwiń wpis.
2. Wybierz „Anuluj błędny wpis” i podaj powód.

Anulowanie odwraca koszt w miesiącu zakupu i przywraca środki, jeśli zakup obciążył pulę. Oryginał zostaje w historii z powodem. Poprawny zakup zapisz jako nowy wpis.

### Trend wydatków netto

Pod „Wydatki miesiąca” jest wykres 6 miesięcy.

- Wybierz kategorię albo „Razem”. Pod wykresem są dokładne kwoty i link do porównania z planem dla danego miesiąca.
- Trend kończy się na wybranym miesiącu. Przy przyszłym miesiącu kończy się na bieżącym, oznaczonym „W trakcie”.
- Zakup liczy się w miesiącu zakupu, zwrot w miesiącu otrzymania, a anulowanie w miesiącu zakupu.

Przykład: zakup za 120 zł w listopadzie i zwrot 40 zł w grudniu dają 120 zł w listopadzie i −40 zł w grudniu. Miesiąc bez operacji ma etykietę „Brak zapisów”. Zakup anulowany w całości daje 0 zł.

## Stałe opłaty

Zakładka **Opłaty** (`?widok=oplaty`): czynsz, prąd, internet, subskrypcje. Opłaty należą do gospodarstwa, widzi je i zmienia każdy domownik.

### Jak dodać opłatę

1. Wybierz „Dodaj opłatę”.
2. Wpisz nazwę i kwotę. Gdy kwota jest za każdym razem inna (np. prąd), zaznacz to i wpisz szacunek.
3. Wybierz, jak często wraca (co miesiąc, co 2 miesiące, co kwartał, co pół roku, co rok), i najbliższy termin.
4. Wybierz kategorię budżetu i to, kto zwykle płaci: domownik albo wspólna pula.
5. Opcjonalnie dopisz ostatni dzień umowy i notatkę, np. numer klienta.

- **Koniec miesiąca:** opłata z terminem 29., 30. albo 31. w krótszym miesiącu wypada ostatniego dnia, więc nie znika z żadnego miesiąca. Gdy pierwszy termin to ostatni dzień krótszego miesiąca (np. 30 kwietnia), formularz pyta, czy chodzi „zawsze o ostatni dzień miesiąca”. Wydarzenia i zadania działają po swojemu: pomijają miesiąc bez takiego dnia.
- **Bez zaległości na start:** terminy sprzed dnia dodania opłaty nie istnieją.

### Jak zapłacić

- **Stała kwota:** „Zapłacone” od razu zapisuje wydatek z dzisiejszą datą i zwykłym źródłem płatności. Pod opłatą widać, co zapisano, z „Cofnij” (anuluje ten wydatek i przywraca termin) i „Zobacz wydatek”.
- **Zmienna kwota:** „Zapłacone” otwiera arkusz z podpowiedzianą kwotą i dzisiejszą datą. Obok widać kwotę z ostatniego razu.
- **Inna kwota, data albo źródło** (także rezerwacja na cel): „Więcej” → „Zapłać inaczej”.
- **Wydatek jest już w Budżecie:** „Więcej” → wybierz go z listy i „Dołącz do terminu”. Budżet się nie zmienia. Lista zawiera ostatnie nieanulowane wydatki, które nie należą do innego terminu. „Odłącz” cofa połączenie.
- **Pomiń ten termin:** „Więcej” → „Pomiń ten termin”. Wydatek nie powstaje, a „Cofnij pominięcie” przywraca termin.

Zapłata to zwykły wydatek: te same zasady puli, celów i miesięcy co w „Dodaj wydatek”. Jeden termin daje jeden wydatek, także przy podwójnym dotknięciu, dwóch osobach naraz i ponowieniu po zerwanym połączeniu.

- Anulowanie wydatku w zakładce Wydatki przywraca termin do zapłaty. Zwrot nie.
- Niezapłacony termin zostaje na liście z dopiskiem „po terminie”, aż ktoś go zapłaci albo pominie. Lista bieżącego miesiąca zawiera też zaległości z wcześniejszych.
- „W tym miesiącu zostało do zapłaty” sumuje niezapłacone terminy miesiąca i zaległości. „ok.” oznacza, że część kwot to szacunki.
- Bez sieci zapis kończy się komunikatem, a ponowienie nie zapisze wydatku drugi raz. Dodanie i zapłacenie działają bez JavaScriptu.

### Zmiana i zakończenie

- **Zmień:** kwota, częstość i dzień zmieniają się od wybranego terminu. Wcześniejsze terminy i zapłacone rachunki zostają bez zmian. Nowa zmiana zastępuje późniejsze, wcześniej zaplanowane. Nazwa, kategoria, płatnik i notatka dotyczą całej opłaty, a zapisane wydatki zachowują swoje.
- **Zakończ:** po wybranym dniu nie ma nowych terminów. Zaległe zostają do zapłaty, historia i wydatki też. Zakończoną opłatę znajdziesz w „Zakończone”, a „Cofnij zakończenie” ją przywraca razem z terminami z przerwy.
- Przy opłacie widać ostatnią kwotę i zmianę, np. „o 12,00 zł więcej niż poprzednio”, a w „Zapłacone rachunki” ostatnie 12 wpłat.
- Opłaty nie można usunąć, tylko zakończyć.

Opłaty widać też w [Kalendarzu](pulpit-i-kalendarz.md#kalendarz) (rodzaj „Opłaty”) i na [Pulpicie](pulpit-i-kalendarz.md#dostępne-karty). Dzień przed terminem o 18:00 przychodzi [powiadomienie](gospodarstwo-i-konto.md#powiadomienia), a zaległe i dzisiejsze opłaty są w porannym skrócie. W kanale ICS opłat nie ma.

## Wspólna pula

Zakładka **Cele**, sekcja „Wspólna pula”. Każde gospodarstwo ma jedną pulę.

1. Wybierz „Dodaj wpłatę”.
2. Wpisz kwotę, datę i osobę, która wpłaciła.

Widać sumę wpłat w miesiącu i bieżące saldo ze wszystkich miesięcy. Planowane wpłaty z planu miesiąca to coś innego: rzeczywiste wpłaty zapisuje się tutaj.

- Zakup z puli zmniejsza saldo i wlicza się do wydatków miesiąca.
- Gdy na zakupy brakuje środków, zapis jest odrzucany.
- Zakup prywatny wlicza się do wydatków, a saldo puli zostaje bez zmian.

## Cele oszczędzania

Zakładka **Cele**.

1. **Dodaj cel** z nazwą i kwotą docelową.
2. **Zaplanuj odkładanie**: wybierz miesiąc i „Zaplanuj odłożenie”. Kwota wlicza się do podsumowania planu tego miesiąca.
3. **Odłóż pieniądze**: po wpłacie do puli wybierz „Odłóż na cel”. Rezerwacja zwiększa postęp celu i zmniejsza środki na zwykłe zakupy. Całkowite saldo puli się nie zmienia. Rezerwację możesz zwolnić w tej samej sekcji.
4. **Wydaj z celu**: przy zakupie wybierz źródło „Z rezerwacji na cel” i cel. Zakup zmniejsza rezerwację i saldo puli.

Zwrot albo anulowanie zakupu z celu przywraca środki do części dostępnej na zakupy.
