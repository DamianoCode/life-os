# Pomysły do rozważenia

[← README](../README.md)

Notatki o tym, co może pojawić się w kolejnych wersjach. Nic z tej listy nie jest jeszcze zaplanowane na konkretny termin.

## Wdrożenie produkcyjne

Przed pilotażem z danymi osobistymi potrzebna jest weryfikacja konfiguracji hostingu, poczty i dostępu do bazy. Import książek kucharskich trzyma żądanie do 180 s, więc proxy musi mieć czas odczytu co najmniej ok. 190 s (opis w [rozwoj.md](rozwoj.md#route-handler)).

## Pozycje z paragonu na liście zakupów

Paragon dopasowuje już listę zakupów: odhacza, rozlicza i dopisuje spoza listy (opis w [zakupy-i-zapasy.md](zakupy-i-zapasy.md#paragon-z-listą)). Krok 3 też jest zrobiony: ilość z paragonu podpowiada się w „Przenieś do zapasów” (opis w [zakupy-i-zapasy.md](zakupy-i-zapasy.md#z-listy-zakupów-do-zapasów)).

Zostaje porównanie trafności dopasowań na prawdziwych paragonach (`pnpm run receipt:try <plik> --pozycje "…"`, opis w [rozwoj.md](rozwoj.md#jak-spróbować)).

Poza tym zostają: kto odhaczył pozycję, przeliczanie jednostek (np. 2 szt. mleka po 1 l na 2 l), termin ważności z paragonu, ceny pojedynczych produktów i ich historia, przechowywanie pozostałych pozycji paragonu (nazwy, ceny) i dzielenie jednego paragonu na kilka kategorii.

## PDF z piątkowego jadłospisu

Import JSON jest gotowy (opis w [kuchnia.md](kuchnia.md#import-z-pliku)). Piątkowe zadanie w ChatGPT nadal tworzy też jadłospis w PDF. Do rozważenia zostaje przechowanie tego PDF przy zaimportowanym tygodniu, żeby był dostępny do pobrania lub wydruku z Life OS.

## Dostawca odczytu paragonów

Wydatek ze zdjęcia paragonu działa w „Dodaj wydatek” (Budżet, Pulpit) i w „Zapisz wydatek” na liście zakupów (opis w [budzet.md](budzet.md#jak-dodać-wydatek-ze-zdjęcia)). Do zrobienia zostaje porównanie dostawców z [rozwoj.md](rozwoj.md#porównanie-dostawców) na prawdziwych polskich paragonach i fakturach: poprawność kwoty i daty, trafność kategorii oraz koszt jednego odczytu.

## Import książek kucharskich

Import z e-booka PDF działa (opis w [kuchnia.md](kuchnia.md#import-z-książki-kucharskiej) i [rozwoj.md](rozwoj.md#import-książek-kucharskich)). Do rozważenia:

- porównanie modeli na prawdziwym e-booku właściciela (`pnpm run cookbook:try`): trafność linii składników i nazw zakupowych, koszt całej książki,
- OCR dla skanów (dziś odrzucane),
- przepisy na trzech i więcej stronach albo zaczynające się wyżej niż zakładka (dziś odczytywane w części),
- usuwanie powtarzalnych nagłówków i stopek stron (żywej paginy) przed wysłaniem do modelu,
- zdjęcie przepisu z książki papierowej przez tego samego dostawcę,
- postęp przerwanego importu w IndexedDB zamiast `sessionStorage`, żeby przetrwał zamknięcie karty (dziś znika razem z nią; tekstu książki i tak nie przechowujemy),
- edycja składników i kroków w podglądzie (dziś tylko tytuł; resztę poprawia się po zapisie w „Edytuj”).

## Przepis z linku

Krok 1 działa (opis w [kuchnia.md](kuchnia.md#przepis-z-linku) i [rozwoj.md](rozwoj.md#przepis-z-linku)): odczyt z danych schema.org/Recipe, bez AI. Dalej:

- **Krok 2: AI dla stron bez JSON-LD.** Gdy dostawca AI jest skonfigurowany, kolejny czytnik w `recipePageReaders` wysyła oczyszczony tekst strony do modelu (jak porcję książki) i zwraca ten sam szkic. Bez AI zostaje dzisiejsze 422. Dotyczy to m.in. kwestiasmaku.com i mojewypieki.com: w mikrodanych schema.org oznaczają tylko tytuł, opis i zdjęcie, a składniki i kroki mają w zwykłym HTML, więc obsłuży je dopiero odczyt przez AI (bez reguł pod konkretne strony).
- **Krok 2: nazwy zakupowe (`shoppingName`).** Gdy AI jest włączone, jedno małe zapytanie tylko o mianownik nazw składników („masła” → „masło”), także dla przepisów z JSON-LD. Bez AI przepis zapisuje się bez nazw zakupowych, jak dziś z formularza.
- Udostępnianie linku z telefonu prosto do „Nowy przepis” (PWA share target, `?link=`).
- Zdjęcie przepisu z JSON-LD (`image`). Dziś przepis nie ma pola zdjęcia.

## Zapasy a jadłospis

Moduł Zapasy jest kompletny w wersji 1: ekran, przegląd, przenoszenie z listy zakupów i karta na Pulpicie (opis w [zakupy-i-zapasy.md](zakupy-i-zapasy.md#zapasy)).

Lista zakupów z jadłospisu odejmuje już ilości z zapasów (opis w [kuchnia.md](kuchnia.md#tydzień-na-listę-zakupów)). Widok „Z tego, co mam” w Przepisach pokazuje, co ugotować z zapasów, najpierw przepisy zużywające produkty z bliskim terminem (opis w [kuchnia.md](kuchnia.md#co-ugotować-z-tego-co-mam)).

Do rozważenia zostaje:

- „Do jadłospisu” prosto z karty w „Z tego, co mam” (dziś ekran Jadłospisu nie przyjmuje przepisu w adresie),
- porównywanie ilości, nie tylko obecności produktu (wymaga przeliczania jednostek, np. łyżki na gramy),
- pełniejsze rozpoznawanie nazw: dziś działają typowe odmiany („mleka” → „mleko”), ale nie nazwy wielowyrazowe z dodatkiem („mąki” ↔ „Mąka pszenna”); import przepisów z książek zapisze nazwę zakupową w mianowniku od modelu, przepisy wpisane ręcznie jej nie mają,
- układanie całego tygodnia jadłospisu tak, żeby w pierwszej kolejności wykorzystać produkty z bliskim terminem.

## Kalendarz

Kalendarz z własnymi wydarzeniami, zadaniami, jadłospisem, terminami i wydatkami jest gotowy (opis w [pulpit-i-kalendarz.md](pulpit-i-kalendarz.md#kalendarz)). Zostaje:

- Subskrybowany kanał ICS z wydarzeniami jest gotowy (opis w [pulpit-i-kalendarz.md](pulpit-i-kalendarz.md#subskrypcja-w-innym-kalendarzu)). Do rozważenia jest rozszerzenie kanału o inne rodzaje wpisów, każdy jako osobny wybór przy linku:
  - zadania z zaplanowanym dniem jako `VTODO` albo całodniowe `VEVENT` (Google nie pokazuje `VTODO` z subskrypcji, więc raczej to drugie),
  - jadłospis jako całodniowe wpisy z nazwą dania,
  - terminy ważności zapasów jako całodniowe wpisy,
  - dzienne sumy wydatków. To dane finansowe, więc tylko za osobną zgodą.

  Każdy rodzaj wymaga własnego `UID` i decyzji, czy wpis gospodarstwa trafia do kanału domownika.
- Kanał ICS: skrót „Otwórz w aplikacji kalendarza” (`webcals://`) po sprawdzeniu, że Apple, Outlook i Thunderbird pobierają go przez HTTPS. Do rozważenia także osobny link dla każdego urządzenia (odwoływany pojedynczo) i ponowne pokazywanie adresu (token zaszyfrowany kluczem spoza bazy).
- Zapis z innych kalendarzy, synchronizacja dwukierunkowa, import plików ICS i połączenie z kontem Google przez OAuth. To znacznie więcej pracy niż kanał tylko do odczytu.
- Przypomnienia o wydarzeniach.

