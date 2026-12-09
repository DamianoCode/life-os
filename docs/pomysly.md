# Pomysły do rozważenia

[← README](../README.md)

Notatki o tym, co może pojawić się w kolejnych wersjach. Nic z tej listy nie jest jeszcze zaplanowane na konkretny termin.

## Wdrożenie produkcyjne

Przed pilotażem z danymi osobistymi potrzebna jest weryfikacja konfiguracji hostingu, poczty i dostępu do bazy.

## PDF z piątkowego jadłospisu

Import JSON jest gotowy (opis w [kuchnia.md](kuchnia.md#import-z-pliku)). Piątkowe zadanie w ChatGPT nadal tworzy też jadłospis w PDF. Do rozważenia zostaje przechowanie tego PDF przy zaimportowanym tygodniu, żeby był dostępny do pobrania lub wydruku z Life OS.

## Dodawanie wydatku ze zdjęcia lub PDF

Stan: działa w „Dodaj wydatek” (budżet i Pulpit), opis w [budzet.md](budzet.md#jak-dodać-wydatek-ze-zdjęcia). Zostało: ten sam przycisk w propozycji wydatku po „Wyczyść kupione” na liście zakupów. Odczyt pliku i wybór dostawcy opisuje [rozwoj.md](rozwoj.md#odczyt-paragonów).

Domownik robi zdjęcie paragonu albo wybiera plik PDF z fakturą. Life OS odczytuje sprzedawcę, datę zakupu, kwotę brutto i walutę oraz proponuje jedną z istniejących kategorii budżetowych. Wstępnie wypełniony formularz pozwala poprawić dane i potwierdzić źródło płatności przed zapisem. Nieczytelne pola pozostają do uzupełnienia. Ten sam przepływ można udostępnić przy kończeniu zakupów z listy.

Roboczy zakres to jeden dokument i jeden szkic wydatku. Do porównania na polskich paragonach i fakturach są model z obsługą obrazu i PDF (np. OpenAI API) oraz gotowy ekstraktor dokumentów (np. Azure Document Intelligence). Przy wyborze dostawcy warto porównać poprawność odczytu kwoty i daty, trafność kategorii oraz koszt.

## Zapasy a jadłospis

Moduł Zapasy jest kompletny w wersji 1: ekran, przegląd, przenoszenie z listy zakupów i karta na Pulpicie (opis w [zakupy-i-zapasy.md](zakupy-i-zapasy.md#zapasy)).

Lista zakupów z jadłospisu odejmuje już ilości z zapasów (opis w [kuchnia.md](kuchnia.md#tydzień-na-listę-zakupów)). Do rozważenia zostaje układanie jadłospisu tak, żeby w pierwszej kolejności wykorzystać produkty z bliskim terminem ważności.

## Kalendarz

Kalendarz z własnymi wydarzeniami, zadaniami, jadłospisem, terminami i wydatkami jest gotowy (opis w [pulpit-i-kalendarz.md](pulpit-i-kalendarz.md#kalendarz)). Zostaje:

- Kanał ICS albo integracja z Google Calendar: prostszy wariant to subskrybowany kanał ICS tylko do odczytu, pełna synchronizacja jest znacznie bardziej złożona.
- Wydarzenia cykliczne (np. co tydzień, co miesiąc).
- Przypomnienia o wydarzeniach.

