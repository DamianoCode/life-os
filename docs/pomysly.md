# Pomysły do rozważenia

[← README](../README.md)

Notatki o tym, co może pojawić się w kolejnych wersjach. Nic z tej listy nie jest jeszcze zaplanowane na konkretny termin.

## Wdrożenie produkcyjne

Przed pilotażem z danymi osobistymi potrzebna jest weryfikacja konfiguracji hostingu, poczty i dostępu do bazy. Import książek kucharskich trzyma żądanie do 180 s, więc proxy musi mieć czas odczytu co najmniej ok. 190 s (opis w [rozwoj.md](rozwoj.md#route-handler)).

## Pozycje z paragonu na liście zakupów

Paragon dopasowuje już listę zakupów: odhacza, rozlicza i dopisuje spoza listy (opis w [zakupy-i-zapasy.md](zakupy-i-zapasy.md#paragon-z-listą)). Krok 3 też jest zrobiony: ilość z paragonu podpowiada się w „Przenieś do zapasów” (opis w [zakupy-i-zapasy.md](zakupy-i-zapasy.md#z-listy-zakupów-do-zapasów)).

Zostaje porównanie trafności dopasowań na prawdziwych paragonach (`pnpm run receipt:try <plik> --pozycje "…"`, opis w [rozwoj.md](rozwoj.md#jak-spróbować)).

Poza tym zostają: kto odhaczył pozycję, przeliczanie jednostek (np. 2 szt. mleka po 1 l na 2 l), termin ważności z paragonu i dzielenie jednego paragonu na kilka kategorii.

## PDF z piątkowego jadłospisu

Import JSON jest gotowy (opis w [kuchnia.md](kuchnia.md#import-z-pliku)). Piątkowe zadanie w ChatGPT nadal tworzy też jadłospis w PDF. Do rozważenia zostaje przechowanie tego PDF przy zaimportowanym tygodniu, żeby był dostępny do pobrania lub wydruku z Life OS.

## Dostawca odczytu paragonów

Wydatek ze zdjęcia paragonu działa w „Dodaj wydatek” (Budżet) i w „Zapisz wydatek” na liście zakupów (opis w [budzet.md](budzet.md#jak-dodać-wydatek-ze-zdjęcia)). Do zrobienia zostaje porównanie dostawców z [rozwoj.md](rozwoj.md#porównanie-dostawców) na prawdziwych polskich paragonach i fakturach: poprawność kwoty i daty, trafność kategorii oraz koszt jednego odczytu.

## Dodaj cokolwiek

Jedno pole, które rozkłada zdanie na wpisy, jest gotowe (opis w [pulpit-i-kalendarz.md](pulpit-i-kalendarz.md#dodaj-cokolwiek) i [rozwoj.md](rozwoj.md#dodaj-cokolwiek)). Dalej:

- **Zdjęcie: pismo ze szkoły, rachunek, plakat.** Miejsce jest przygotowane: karty przyjmują `Proposal[]` niezależnie od tego, kto je odczytał, `AiRequest` przyjmuje plik, a schemat odpowiedzi i jej sprawdzanie zostają te same. Potrzebne są: przycisk zdjęcia przy polu, zmniejszanie zdjęcia w przeglądarce jak przy paragonie, wariant `POST /dodaj/rozpoznaj` z plikiem (rozmiar, magiczne bajty) i własny limit. Zdjęcie zawsze trafia do AI, więc ekran musi to powiedzieć przed wysłaniem. Rachunek z terminem powinien proponować stałą opłatę albo zadanie, nie wydatek.
- Porównanie modeli zestawem `pnpm run capture:try` i poprawki promptu.
- Udostępnianie tekstu z innych aplikacji do „Dodaj” (dziś „Udostępnij” prowadzi do Przepisów).
- Nowe reguły dla zdań, które najczęściej trafiają do AI. Aplikacja ich nie zapisuje, więc trzeba je zbierać ręcznie do zestawu przykładów.
- Wydarzenia kilkudniowe („wyjazd 12-14 lutego”): kalendarz ma dziś tylko jeden dzień, a zakres zostaje w tytule.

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

Gotowe (opis w [kuchnia.md](kuchnia.md#przepis-z-linku) i [rozwoj.md](rozwoj.md#przepis-z-linku)): odczyt z danych schema.org/Recipe, odczyt przez AI stron bez nich, nazwy zakupowe z AI i link z „Udostępnij” na telefonie (Android: instalowalna aplikacja, iPhone: skrót). Dalej:

- Udostępnianie zdjęcia przepisu (zrzut ekranu, zdjęcie strony z książki) do Life OS: `share_target` z plikami (`POST`, `multipart/form-data`) i odczyt zdjęcia przez AI, jak paragon. Wymaga obsługi `POST` w trasie udostępniania (dziś tylko `GET` z linkiem) i limitu jak przy paragonach.
- Life OS w „Udostępnij” na iPhonie bez skrótu: tylko jeśli Safari zacznie obsługiwać Web Share Target.
- Zdjęcie przepisu z JSON-LD (`image`, a przy odczycie przez AI `og:image`). Przepis ma już [pole na zdjęcie](rozwoj.md#zdjęcia-przepisów), brakuje pobierania z obcej strony (przez `fetchPublicPage`) i zmniejszania go bez przeglądarki.
- Odczyt przez AI stron, które budują treść dopiero w przeglądarce (JavaScript): dziś serwer widzi pusty szablon i odpowiada „nie znalazłem przepisu”. Wymagałoby to przeglądarki na serwerze, więc tylko jeśli takich stron będzie dużo.
- Porównanie modeli i promptów dla nazw zakupowych (`baseName`), wspólne dla importu książek i przepisu z linku: jeden zestaw testowy (fragment wymyślonej książki i kilka zapisanych stron) z oczekiwanymi nazwami, uruchamiany ręcznie na kilku modelach i wersjach promptu. Prompt książek na razie zostaje bez zmian. Przypadki z ręcznego sprawdzenia PR #59 (Haiku):
  - „1 pierś z kaczki” dało „pierś”, więc na liście zakupów może się połączyć z piersią z kurczaka;
  - „2 cm kawałek imbiru” dało „imbir” z ilością 2, bo „cm” nie jest jednostką słownika, a „cm kawałek” nie jest na liście miar bez nazwy zakupowej.
  - dodatki do wyboru dostają zbyt ogólną nazwę (kwestiasmaku.com, naleśniki, po scaleniu #59): „np. bita śmietana lub serek homogenizowany” dało „śmietana”, a „owoce sezonowe np. maliny (jagody, pokrojone truskawki)” dało „owoce”. Linia z „lub” albo z „np.” to wybór domownika, więc lepiej bez nazwy zakupowej (albo z pierwszą opcją, „bita śmietana”) niż z nazwą, która połączy się na liście zakupów z inną śmietaną. Do sprawdzenia, czy wystarczy reguła w prompcie, czy kod ma pomijać `baseName` dla linii z „lub” i „np.”.
- Pamięć odczytów: ten sam link wczytany drugi raz w ciągu doby bez ponownego zapytania do AI (dziś każde wczytanie to nowe zapytanie i miejsce w limicie).

## Zapasy a jadłospis

Moduł Zapasy jest kompletny w wersji 1: ekran, przegląd, przenoszenie z listy zakupów i karta na Pulpicie (opis w [zakupy-i-zapasy.md](zakupy-i-zapasy.md#zapasy)).

Lista zakupów z jadłospisu odejmuje już ilości z zapasów (opis w [kuchnia.md](kuchnia.md#tydzień-na-listę-zakupów)). Widok „Z tego, co mam” w Przepisach pokazuje, co ugotować z zapasów, najpierw przepisy zużywające produkty z bliskim terminem (opis w [kuchnia.md](kuchnia.md#co-ugotować-z-tego-co-mam)).

Do rozważenia zostaje:

- łączenie g z kg i ml z l na samej liście zakupów: „ryż 1 kg” i dopisane „ryż 100 g” to dziś dwie pozycje. Propozycja z jadłospisu omija to, bo bierze nazwę i jednostkę pozycji, która już jest na liście. Zmiana łączenia (`itemKey`, `mergeIntoList`) wymaga jednoczesnej zmiany w kilku miejscach: zapisana kolejka offline i stara karta łączą po swojemu (`shopping-overlay.ts`), a `decideUndo` odejmuje ilość z dopisku od ilości w wierszu bez patrzenia na jednostkę, więc cofnięcie „100 g” z wiersza „1,1 kg” zostawiłoby złą ilość albo odmówiło. Najpierw kolejka musiałaby zapamiętywać, w jakiej jednostce i ile dodano do wiersza,
- „Do jadłospisu” prosto z karty w „Z tego, co mam” (dziś ekran Jadłospisu nie przyjmuje przepisu w adresie),
- „Ugotowane”: odejmowanie składników ugotowanego przepisu od zapasów. Ile zabrać z której partii, mówi już `compareNeeds` (`uses`, opis w [rozwoj.md](rozwoj.md#miary-przepisu-a-zapasy)),
- wielkość opakowania w „Dodaj cokolwiek” („do zapasów ryż 2 opak. po 500 g”) i z nazwy na paragonie,
- pełniejsze rozpoznawanie nazw: dziś działają typowe odmiany („mleka” → „mleko”), ale nie nazwy wielowyrazowe z dodatkiem („mąki” ↔ „Mąka pszenna”); import przepisów z książek zapisze nazwę zakupową w mianowniku od modelu, przepisy wpisane ręcznie jej nie mają,
- układanie całego tygodnia jadłospisu przez AI (bez AI robi to już [przegląd tygodnia](przeglad-tygodnia.md)).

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
- Przypomnienie inne dla jednego wystąpienia serii (dziś jest wspólne dla całej).

## Konto

Ekran `/konto` ma imię, hasło, urządzenia i eksport danych (opis w [gospodarstwo-i-konto.md](gospodarstwo-i-konto.md#twoje-konto)). Zostaje:

- Usuwanie konta. Najpierw trzeba ustalić, co dzieje się ze wspólnymi danymi, które ta osoba dodała (zadania, przepisy i wydatki wskazują autora), i z gospodarstwem, którego jest jedynym właścicielem.
- Zmiana adresu e-mail, z potwierdzeniem na nowym adresie i powiadomieniem na stary. Adres decyduje też o zaproszeniach i o uprawnieniach administratora (`ADMIN_EMAILS`).
- Import pliku z eksportu ([eksport-format.md](eksport-format.md)).
- Pojedyncze wpłaty do puli i historia rezerwacji na cele w eksporcie. Rola aplikacji nie ma dziś do nich dostępu, więc to wymaga migracji z nową funkcją odczytu.

## Agenci AI i n8n (serwer MCP)

Claude albo własna automatyzacja w n8n czyta i dopisuje dane w Life OS bez otwierania aplikacji, także według harmonogramu. Przykłady: „co mam dziś do zrobienia i dopisz mleko do zakupów”, jadłospis na kolejny tydzień bez wklejania JSON. Do zrobienia dopiero po wdrożeniu: Claude łączy się ze swojej chmury, więc potrzebuje publicznego adresu HTTPS.

Pierwsza wersja:

- jeden adres `POST /api/mcp`, bez sesji z ciasteczka, tylko z osobistym tokenem w nagłówku `Authorization: Bearer`,
- tokeny tworzone i odwoływane w „Konto”: kilka na osobę, z nazwą, terminem ważności i zakresem (odczyt albo odczyt i zapis), w bazie tylko jako skrót, jak link do kalendarza,
- około sześciu narzędzi: odczyt zadań, kalendarza, listy zakupów i jadłospisu, dodawanie wpisów, import tygodnia.

Na co uważać:

- Bez budżetu. Dziś nic nie zapisuje się w nim bez działania człowieka, więc zapis wydatków przez automat wymagałby zmiany tej zasady. Odczyt budżetu najwyżej później, jako osobny zakres.
- Kwoty nie mogą wyciekać bokiem: lista zakupów zawiera kwoty rozliczonych wydatków, a kalendarz domyślnie zwraca też opłaty i wydatki.
- Ponowione żądanie nie może dodać niczego drugi raz: zakupy przez `applyShoppingChanges`, a nie `addShoppingItems` (sumuje ilości), pozostałe wpisy przez `saveCaptureEntries`.
- Import tygodnia tylko dopisuje (`append`), bo `replace` usuwa posiłki zapisane na te dni.
- Reset hasła usuwa tokeny, tak jak dziś link do kalendarza.
- `access-entry-points.test.ts` potrzebuje osobnej grupy dla zapisu z tokenem: obca osoba, były domownik, zły zakres, odwołany token.
- Do dostawcy AI trafiają też wspólne dane gospodarstwa, więc ekran tworzenia tokenu musi to powiedzieć, a domownicy powinni się na to zgodzić.

Poza pierwszą wersją zostaje odczyt zapasów i przepisów („co ugotować z tego, co mam, i dopisz braki do zakupów”) oraz logowanie przez OAuth (przycisk „Połącz”). OAuth wymaga nowych pakietów, tabel, ekranu zgody i publicznych adresów przy logowaniu, a potrzebne jest głównie dla ChatGPT. Najpierw trzeba sprawdzić, czy używany plan ChatGPT pozwala dodać własny serwer MCP z zapisem.

Odczyty AI wewnątrz aplikacji (paragony, książki, linki, „Dodaj cokolwiek”) nadal korzystają z klucza API, nie z subskrypcji Claude lub ChatGPT.
