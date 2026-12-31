# Rozwój Life OS

[← README](../README.md)

Uruchomienie aplikacji opisuje [Szybki start w README](../README.md#szybki-start), a wdrożenie na własnym serwerze [wdrozenie.md](wdrozenie.md).

## Sprawdzenie zmian przed pull requestem

Uruchom w tej kolejności:

1. `pnpm run typecheck`
2. `pnpm test` (testy jednostkowe)
3. `pnpm run test:integration` (wymaga zmigrowanej bazy)
4. `pnpm run build`
5. `pnpm exec playwright install chromium webkit` (tylko za pierwszym razem), potem `pnpm run test:e2e`. Jedna przeglądarka: `--project=chromium` albo `--project=webkit`

Przed testami:

- Testy integracyjne i Playwright tworzą fikcyjne konta i dane. Używaj bazy przeznaczonej na testy.
- Testy zaproszeń i odzyskiwania konta potrzebują działającego Mailpit. Domyślne API to `http://127.0.0.1:8025`. Przy innym porcie ustaw `MAILPIT_API_URL`.
- Zwolnij porty 3000 i 3001, bo Playwright sam uruchamia zbudowaną aplikację dwa razy: z otwartą rejestracją i z zamkniętą ([Rejestracja](#rejestracja)).

**WebKit** to silnik Safari, więc te testy pilnują iPhone'a, ale go nie zastępują: nie ma tam powiadomień push, instalacji na ekranie początkowym ani klawiatury ekranowej. W CI nieudany test WebKit ma jedną powtórkę; w logu jest wtedy „flaky”. Testy importują `test` z `tests/e2e/test.ts`, a nie z `@playwright/test`: po `goto` czeka on, aż React przejmie formularze, bo tekst wpisany wcześniej ginie.

Playwright wczytuje `.env` i ustawia `LIFE_OS_DISABLE_RATE_LIMIT=1` dla swojego serwera. Better Auth bierze tę opcję pod uwagę tylko wtedy, gdy `BETTER_AUTH_URL` wskazuje lokalny adres HTTP (`localhost`, `127.0.0.1` albo `[::1]`). Limity w trybie produkcyjnym są domyślnie aktywne.

## Stos

- Next.js (App Router), TypeScript, React
- PostgreSQL 18 (w Dockerze), Drizzle ORM
- Better Auth z Organization Plugin: organizacja to gospodarstwo
- Vitest (testy jednostkowe i integracyjne), Playwright (testy przeglądarkowe)

Next.js w tym repo ma zmiany niezgodne ze starszymi wersjami. Przed pisaniem kodu przeczytaj dokumentację z `node_modules/next/dist/docs/` (patrz [AGENTS.md](../AGENTS.md)).

## Struktura katalogów

| Katalog | Zawartość |
| --- | --- |
| `src/app` | ekrany (trasy po polsku, np. `zadania`, `budzet`) i ich komponenty (`_tasks`, `_pantry` itd.) |
| `src/modules` | logika domenowa modułów: walidacja, zapytania, usługi |
| `src/db` | schematy tabel Drizzle |
| `drizzle` | migracje SQL, w tym polityki Row-Level Security |
| `tests` | `unit`, `integration`, `e2e`, `fixtures` |

## Baza danych i dostęp

Aplikacja używa trzech ról PostgreSQL z osobnymi połączeniami (`.env.example`):

- `MIGRATION_DATABASE_URL`: rola migracji, tylko dla `pnpm run db:migrate`,
- `AUTH_DATABASE_URL`: logowanie (Better Auth),
- `APP_DATABASE_URL`: dane aplikacji.

Zakres dostępu sprawdza serwer, a PostgreSQL dodatkowo wymusza go przez Row-Level Security:

- Zadanie dziedziczy widoczność z listy: jedna lista na konto, jedna na gospodarstwo.
- `0011_task_editing`: przypisanie osoby do zadania. Trigger sprawdza każde nowe przypisanie i zostawia dotychczasowe po odebraniu członkostwa.
- `0012_dashboard_layouts`: układ Pulpitu konta. Można odczytać i zmienić tylko własny.
- `0013`–`0020`: przepisy, lista zakupów, zapasy z historią operacji, jadłospis z importami i wydarzenia kalendarza. Każda nowa tabela ma włączone i wymuszone RLS. Dane gospodarstwa widzą jego aktywni członkowie, a prywatne wydarzenia tylko autor.
- `0021_recipe_source_book`: źródło przepisu z książki (`recipes.source_book`, `recipes.source_page`). Te same wiersze, więc te same polityki RLS. Nowe jest tylko uprawnienie `UPDATE` do dwóch kolumn dla roli aplikacji (bez niego edycja przepisu kończy się błędem uprawnień).
- `0022_cookbook_imports`: klucze idempotencji zapisu importu książki (`cookbook_imports`: klucz, gospodarstwo, autor, tytuł książki, liczba przepisów, SHA-256 zapisanej treści), jak `meal_plan_imports`. RLS: członkowie gospodarstwa widzą jego wiersze, wstawić może tylko autor (polityka restrykcyjna), bez `UPDATE` i `DELETE` dla roli aplikacji. Do tego `recipes.source_page_in_file` („s. N pliku”: numer strony pliku PDF, nie drukowany) z uprawnieniem `UPDATE` tej kolumny dla roli aplikacji.

- `0024_shopping_bought_quantity`: ilość z paragonu (`shopping_list_items.bought_quantity`, `bought_unit`), opis w [Wydatek za zakupy z listy](#wydatek-za-zakupy-z-listy). CHECK jak dla `quantity` i `unit`, do tego jednostka tylko z ilością i ilość tylko na kupionej pozycji. Uprawnienie `UPDATE` obu kolumn dla roli aplikacji.
- `0025_calendar_recurrence`: wydarzenia cykliczne. Reguła w kolumnach `calendar_events.repeat_*` (częstotliwość, odstęp, dni tygodnia jako maska bitowa, tryb miesięczny, `repeat_until` albo `repeat_count`), CHECK pilnują, że reguła zaczyna się w dniu wydarzenia. Tabela `calendar_event_exceptions` (seria, data wystąpienia, usunięte albo pełna kopia zmienionych pól), `ON DELETE CASCADE`. RLS wyjątków: wiersz jest widoczny i zapisywalny tylko wtedy, gdy rola widzi jego serię (polityka serii robi resztę). Rozwijanie reguły w `src/modules/calendar/recurrence.ts` (własny podzbiór RFC 5545, bez biblioteki).
- `0026_calendar_revision`: `calendar_events.revision`, rośnie przy każdej zmianie serii i jej wyjątków. Formularz wysyła rewizję, którą widział, a serwis porównuje ją po `SELECT … FOR UPDATE`. Inna rewizja oznacza konflikt i nic nie zapisuje. Odczyt serii z wyjątkami odbywa się w jednym snapshocie (`repeatable read`). Uprawnienie `UPDATE (revision)` dla roli aplikacji.
- `0027_calendar_feeds`: prywatny link ICS osoby (`calendar_feeds`: osoba jako klucz, SHA-256 tokenu w hex, utworzenie, ostatnie użycie), `ON DELETE CASCADE` z kontem. RLS: rola aplikacji widzi i zmienia tylko własny wiersz. Funkcja `calendar_feed_user(hash)` (`SECURITY DEFINER`) zwraca właściciela linku po skrócie tokenu, bo trasa kanału nie ma sesji. Właściciel tabeli dostaje do tego politykę odczytu, bo wymuszone RLS obejmuje też jego. Opis w [Kanał ICS kalendarza](#kanał-ics-kalendarza).
- `0028_calendar_repeat_end_day`: `calendar_events.repeat_end_day`, dzień, po którym seria nie ma już wystąpień, żeby kanał ICS pomijał w SQL serie dawno zakończone (seria z `COUNT` nie ma `repeat_until`). Zapisuje go serwis przy każdym zapisie reguły (`ruleEndDay` w `recurrence.ts`): dla `COUNT` dokładnie ostatnie wystąpienie, dla `UNTIL` ten dzień, bez końca 31.12.2100. Nigdy nie wcześniej niż ostatnie wystąpienie, a kanał i tak sprawdza każdą serię dokładnie. CHECK: kolumna jest ustawiona dokładnie wtedy, gdy wydarzenie się powtarza, i leży między `day` a 2100-12-31, więc ścieżka zapisu, która by o niej zapomniała, kończy się błędem. Istniejące serie dostają w migracji ograniczenie z góry: `UNTIL`, dla dziennych i tygodniowych z `COUNT` wyliczenie z rozpiętości reguły, dla miesięcznych i rocznych z `COUNT` 31.12.2100 (pominięte miesiące i lata nie mają krótkiego wzoru). Dokładny dzień zapisze następna zmiana serii. Migracja zdejmuje na czas `UPDATE` wymuszenie RLS, bo polityki dotyczą tylko roli aplikacji. Uprawnienie `UPDATE (repeat_end_day)` dla roli aplikacji.
- `0023_shopping_expense`: rozliczenie kupionych pozycji (`shopping_list_items.expense_id`, opis w [Wydatek za zakupy z listy](#wydatek-za-zakupy-z-listy)). Funkcje `household_purchase_expense_id` i `read_household_expense_labels`. Klucz obcy `(household_id, expense_id)` → `expenses` w obrębie gospodarstwa, `ON DELETE SET NULL (expense_id)` (zeruje tylko powiązanie, nie gospodarstwo), CHECK: powiązanie tylko na kupionej pozycji. Uprawnienie `UPDATE (expense_id)` dla roli aplikacji i funkcja `household_purchase_expense_id`.
- `0029_recurring_tasks`: zadania cykliczne, opis w [Zadania cykliczne](#zadania-cykliczne). Tabela `task_series` (reguła, CHECK jak w `calendar_events`), a w `tasks` kolumny `series_id`, `series_day`, `previous_task_id` i `completed_by_user_id`, puste w istniejących zadaniach. RLS serii: wiersz jest dostępny wtedy, gdy rola widzi jego listę. Do tego indeks `(task_list_id, completed_at)` pod „Ukończone”.
- `0030_task_details`: szczegóły zadań, opis w [Szczegóły zadań](#szczegóły-zadań). Kolumny `tasks.planned_time` i `tasks.note` oraz tabele `task_steps` (podpunkty) i `task_series_people` (kolejność osób). RLS: podpunkt jest dostępny razem ze swoim zadaniem, kolejność razem ze swoją serią. Trigger `task_series_person_check` wpuszcza do kolejności tylko aktywnych domowników. Migracja ustawia też `ROWS` funkcjom czytanym w liście zadań.
- `0031_shopping_list_changes`: klucze zapisanych zmian listy zakupów (`shopping_list_changes`, opis w [Konflikty i ponowienia](#konflikty-i-ponowienia-decidets-servicets)). RLS: członkowie gospodarstwa czytają jego klucze, wstawić klucz można tylko we własnym imieniu, `UPDATE` dotyczy samej kolumny `item_id`, a `DELETE` tylko kluczy starszych niż 90 dni.
- `0032_recurring_bills`: stałe opłaty, opis w [Stałe opłaty](#stałe-opłaty). Tabele `recurring_bills`, `recurring_bill_versions` (kwota i termin od miesiąca) i `recurring_bill_settlements` (termin zapłacony albo pominięty). RLS: członkowie gospodarstwa. Rola aplikacji nie ma prawa zapisu do `recurring_bill_settlements` ani do `recurring_bills.created_on`. Do eksportu dochodzą funkcje `read_household_pool_contributions` i `read_household_savings_history`, bo rola aplikacji nie czyta księgi.
- `0033_notifications`: powiadomienia, opis w [Powiadomienia](#powiadomienia). Tabele `push_subscriptions` (przeglądarki), `notification_settings` i `push_deliveries` (kolejka), każda z RLS „tylko własne wiersze”. Kolumny `tasks.reminder_minutes`, `assigned_at`, `assigned_by_user_id`, `scheduled_at` oraz `calendar_events.reminder_minutes` i `scheduled_at`, puste w istniejących wierszach. Funkcje `push_recipients()` i `release_push_endpoint()` (`SECURITY DEFINER`). Triggery `task_notices` i `calendar_event_schedule`.
- `0034_capture_keys`: klucze wpisów zapisanych z „Dodaj cokolwiek” (`capture_keys`: osoba, identyfikator wpisu, rodzaj, SHA-256 treści), opis w [Dodaj cokolwiek](#dodaj-cokolwiek). RLS: osoba widzi i wstawia tylko własne klucze, `DELETE` dotyczy tylko kluczy starszych niż 90 dni, `UPDATE` nie ma. Starsza wersja aplikacji nie używa tej tabeli.
- `0035_price_history`: ceny z paragonów, opis w [Historia cen](#historia-cen). Tabele `price_receipts`, `price_entries`, `price_products`, `price_product_names` i `price_shop_names`, klucze obce w obrębie gospodarstwa. RLS: członkowie gospodarstwa. Zapisanej ceny nie można zmienić, tylko usunąć. Funkcja `current_household_ids()` to ta sama reguła co `is_household_member`, ale jako zbiór: polityka pyta o członkostwo raz na zapytanie, a nie raz na wiersz (przy 20 tys. cen podpowiedź na liście trwała ponad sekundę, teraz ok. 50 ms). Same nowe obiekty, więc starsza wersja aplikacji działa bez zmian.
- `0036_household_policies`: polityki odczytu `expenses`, `recipes`, `meal_plan_entries` i `calendar_events` pytają o członkostwo raz na zapytanie (`current_household_ids()`), a nie raz na wiersz. Zasada dostępu i `WITH CHECK` bez zmian. Powód i pomiar: [Wyszukiwarka](#wyszukiwarka).
- `0037_week_review`: przegląd tygodnia, opis w [Przegląd tygodnia](#przegląd-tygodnia). Tabele `week_reviews` (jedna na gospodarstwo i tydzień albo na osobę bez gospodarstwa), `week_review_steps`, `week_review_rejections` i `week_review_dismissals`. RLS: przegląd widzą członkowie gospodarstwa albo właściciel, podpisać można tylko siebie, a zakończonego przeglądu nie da się zakończyć drugi raz. Kolumny `notification_settings.review_*` z wartościami domyślnymi. Powiadomienie powstaje bez żądania, więc gospodarstwa osoby podaje mu `current_household_ids()`. Starsza wersja aplikacji nie używa żadnej z tych rzeczy.
- `0038_security_decisions`: trzy decyzje po przeglądzie bezpieczeństwa. `user.can_create_households` ([Prawo do zakładania gospodarstw](#prawo-do-zakładania-gospodarstw)), prawo roli logowania do znalezienia i usunięcia linku kalendarza bez odczytu skrótu tokenu ([Konto](#konto)) i triggery `row_limit` ([Limity ilości danych](#limity-ilości-danych)). `cookbook_imports`: autor widzi własne wiersze także po odejściu z gospodarstwa (limit na osobę). Starsza wersja aplikacji działa na tej bazie.
- `0039_recipe_photos`: zdjęcia przepisów, opis w [Zdjęcia przepisów](#zdjęcia-przepisów). Tabela `recipe_photos` (klucz: przepis, `ON DELETE CASCADE`), klucz obcy razem z gospodarstwem, a do niego `UNIQUE (household_id, id)` w `recipes`. RLS: członkowie gospodarstwa, bez `UPDATE`. Trigger `row_limit` liczy bajty. Starsza wersja aplikacji nie używa tej tabeli.
- `0040_pantry_packages`: wielkość opakowania w zapasach (`pantry_items.package_quantity`, `package_unit`), opis w [Miary przepisu a zapasy](#miary-przepisu-a-zapasy). CHECK: obie kolumny albo żadna, ilość dodatnia, jednostka g, kg, ml, l albo szt, i tylko przy `opak`, `szt` albo bez jednostki. Uprawnienie `UPDATE` obu kolumn dla roli aplikacji. Starsza wersja aplikacji ich nie czyta i nie zapisuje. Nie zna też zasady o różnych wielkościach: w trakcie wdrożenia może dodać opakowania do partii z podaną wielkością.
- `0041_cooked_meals`: „Ugotowane”, opis w [Ugotowane](#ugotowane). Tabele `cooked_meals` i `cooked_meal_items` (co zeszło z której partii). Klucze obce razem z gospodarstwem, a do nich `UNIQUE (household_id, id)` w `meal_plan_entries`. Usunięcie przepisu albo dania zeruje tylko powiązanie (`ON DELETE SET NULL (kolumna)`). Częściowy indeks unikalny: jedno nieodwołane ugotowanie na danie. RLS: członkowie gospodarstwa czytają, zapisać i cofnąć można tylko we własnym imieniu. Bez `DELETE`, a `UPDATE` dotyczy tylko kolumn cofnięcia i tylko raz. Starsza wersja aplikacji nie używa tych tabel, a dania i przepisy zmienia i usuwa jak dotąd.

Testy integracyjne (`tests/integration`) sprawdzają te zakresy, także w zapytaniach wykonywanych bezpośrednio przez rolę aplikacji, oraz odebranie członkostwa przy ważnej sesji.

Nową migrację generuje `pnpm run db:generate`.

### Sonda dostępu

Dwa testy integracyjne pilnują granic między gospodarstwami. Próbują wszystkiego jako właściciel innego gospodarstwa, osoba bez gospodarstwa, były domownik i ktoś niezalogowany.

- `access-database.test.ts`: każda tabela i funkcja dostępna dla `life_app`, według listy z samej bazy. Nowa tabela potrzebuje RLS i wiersza w `tests/fixtures/full-home.ts`, a nowa funkcja z identyfikatorem gospodarstwa musi odmówić obcym.
- `access-entry-points.test.ts`: każda Server Action i każdy Route Handler, według listy ze źródeł. Obcy wysyła to, co wysłałby domownik: nic w gospodarstwie nie może się zmienić ani z niego wrócić. Potem to samo wysyła domownik i musi zadziałać. Nowa akcja lub trasa potrzebuje wpisu w `actions`, `posts` albo `open` (z powodem, dlaczego nie wymaga sesji).

**Błędy bazy bez wartości.** Drizzle wpisuje parametry zapytania do treści błędu, a nieobsłużony błąd trafia do logu. `src/db/private-errors.ts` usuwa z niego wartości dla obu pul (`life_app` i `life_auth`). Zostaje tekst zapytania, SQLSTATE i nazwa ograniczenia.

### Limity ilości danych

Jedna osoba nie może zapełnić dysku ani pamięci. Limity są w `src/db/row-limit.ts` (`rowLimits`: tabela, liczba, komunikat), a pilnuje ich baza, więc działają dla każdej drogi zapisu.

- Trigger `row_limit` po każdym `INSERT` (na polecenie, z tabelą przejściową) liczy wiersze gospodarstwa, listy albo osoby. Powyżej limitu rzuca `LFL01`. `asUser` zamienia to na `RowLimitError` z gotowym komunikatem, a akcje oddają go w `error`.
- **Równoległe zapisy.** W odległości 5000 wierszy od limitu zapis bierze blokadę (`pg_advisory_xact_lock`) i liczy jeszcze raz, więc kilka naraz go nie ominie. Przepisy (3000) blokują zawsze. Dalej od limitu blokady nie ma, żeby zwykłe zapisy na siebie nie czekały i nie zakleszczały się z blokadami modułów. Pula ma 5 połączeń, więc w toku jest mniej wierszy niż ten zapas.
- Funkcja liczy z prawami piszącego (bez `SECURITY DEFINER`): członek widzi wszystkie wiersze gospodarstwa, a osoba swoje.
- **Zdjęcia przepisów** mają limit w bajtach (200 MB). Osobna funkcja `enforce_photo_limit` sumuje kolumnę `bytes`, bez czytania zdjęć, i zawsze bierze blokadę. Zapis zdjęcia działa tylko w `READ COMMITTED`: przy innym poziomie izolacji suma nie widziałaby równoległych zapisów.
- **Import książki** sprawdza w swojej transakcji też 20 zapisów na dobę na osobę i podaje, ile przepisów jeszcze się zmieści.
- Gospodarstw jest najwyżej 20 na osobę (`HOUSEHOLDS_PER_PERSON`), bo limity są na gospodarstwo.
- **Nowa tabela** potrzebuje triggera i wpisu w `rowLimits` albo powodu w `tests/integration/row-limits.test.ts`. Ten test porównuje też liczby w bazie i w kodzie.
- Pomiar: przy 50 000 zadań dodanie następnego trwało ok. 0,1 s, a przy 20 000 pozycji listy zakupów ok. 1,2 s (razem ze scalaniem listy, na obciążonym laptopie).

## Układ Pulpitu

Opis dla domowników: [pulpit-i-kalendarz.md](pulpit-i-kalendarz.md#jak-ułożyć-karty). Kod: `src/modules/pulpit`, ekran: `src/app/_pulpit`.

- **Zapis:** `dashboard_layouts.widgets` to tablica `{ id, x, y, w, h }` na siatce 12 kolumn, z kartą `today` („Na dziś”). Miejsca dotyczą szerokiego ekranu, a kolejność tablicy to kolejność na telefonie i podstawa dwóch kolumn tabletu. Dopóki nikt nie zmieni jej ręcznie, idzie za miejscami (`followPlaces`). Układ równy domyślnemu nie ma wiersza.
- **`grid.ts`:** geometria. Karta zawsze opiera się o górę albo o inną kartę, więc `y` wynika z kolejności układania (`stack`). Przesunięcie i rozmiar to wstawienie karty w odpowiednie miejsce tej kolejności.
- **`arrange.ts`:** układ automatyczny. Pasy na całą szerokość z kolumnami o równej wysokości, programowanie dynamiczne po kolejności kart. Rozwiązanie istnieje zawsze, gdy każda karta dopuszcza 4–6 kolumn i wspólną wysokość 7 wierszy, a „Na dziś” całą szerokość. Pilnuje tego test katalogu.
- **`cards.ts`:** zasady Pulpitu. `resolveLayout` czyta też stary format (lista nazw) i nigdy nie rzuca błędu. `validation.ts` przyjmuje tylko układ poprawny w całości.
- **Ile wierszy się mieści** liczy `fit.ts` z rozmiaru karty i długości tekstów, zanim powstanie HTML. W stronie są wszystkie wysłane wiersze, a `data-over` mówi, na jakiej szerokości wiersz się nie mieści. Progi szerokości są w `fit.ts` i w `globals.css`: zmieniaj oba miejsca. Zmiana wysokości wiersza w stylach wymaga poprawy jego `rem` w widżecie.
- **Nowa karta:** wpis w `widget-catalog.ts` z rozmiarami, komponent w `widgets.tsx`, a dla listy `FitRows` i `FitItem`.

## Zadania cykliczne

Opis dla domowników: [zadania.md](zadania.md#powtarzanie). Kod: `src/modules/tasks/repeat.ts` (terminy, bez bazy), `series.ts` (zapisy serii), `service.ts`, `repeat-form.ts` (pola formularza).

- **Model.** Wystąpienie to zwykły wiersz `tasks`. `task_series` trzyma tylko regułę: `repeat_mode` `calendar` (silnik `calendar/recurrence.ts`, liczony od `start_day`) albo `completion`. Tytuł, osoba i dzień są na zadaniu, a następne wystąpienie je kopiuje.
- **Jedno otwarte wystąpienie** pilnuje baza: unikalny indeks częściowy na `series_id` dla nieukończonych i unikalny `previous_task_id` (jedno ukończenie tworzy jednego następcę). Kod blokuje zawsze najpierw serię, potem zadanie (`withLockedTask`), a ukończenie i następne wystąpienie zapisuje w jednej transakcji.
- **Klucz obcy** `(series_id, task_list_id)` trzyma zadanie i serię na tej samej liście. Usunięcie serii zeruje samo `series_id`, więc historia zostaje.
- **Były domownik:** następne wystąpienie wstawia się w savepoincie. Gdy `check_task_assignee` odmówi, powstaje bez osoby.
- **Cofnięcie** usuwa następcę tylko wtedy, gdy ma `updated_at = created_at`. Każdy zapis zadania musi więc ustawiać `updated_at`.
- **Formularz** wysyła regułę i dzień, z którymi go otwarto (`seenRepeat`, `seenDay`). Pole, którego ktoś nie ruszał, nie nadpisuje cudzej zmiany, a dwie różne zmiany reguły to konflikt.
- **Kto ukończył** zapisuje trigger `task_completed_by`, nie aplikacja. Imię czyta `read_task_series_last_completion` i tylko dla obecnego domownika.
- **Wycofanie wdrożenia.** Poprzednia wersja działa na nowej bazie, ale nie zna serii: ukończenie nie tworzy następnego zadania. Seria bez `ended_at` i bez otwartego zadania to ślad po tym. Nowa wersja przy najbliższym odczycie Zadań albo Pulpitu tworzy następne wystąpienie od tamtego ukończenia (`resumeInterruptedSeries`). Usunięcie zadania w starej wersji działa przez to jak pominięcie. Przywrócenie wcześniejszego wykonania przy otwartym następnym kończy się w niej błędem, bez zmiany danych.

## Szczegóły zadań

Opis dla domowników: [zadania.md](zadania.md#godzina-notatka-i-podpunkty). Kod: `src/modules/tasks/details.ts` (notatka, podpunkty z tekstu, linki), `rotation.ts` (czyja kolej, bez bazy), `steps.ts` (zapisy podpunktów).

- **Godzina** to `planned_time` bez strefy, w pełnych minutach, jak w wydarzeniach. CHECK wymaga dnia, a trigger `task_details` zeruje ją razem z dniem, także gdy dzień usuwa starsza wersja aplikacji. Chwilę przypomnienia można policzyć z `planned_for`, `planned_time` i `Europe/Warsaw`.
- **Podpunkt to osobny wiersz**, a każda akcja zmienia jeden, więc równoległe odhaczenia się nie nadpisują. `position` idzie od 0 bez przerw, a CHECK `0–49` pilnuje limitu 50. Klucz `(task_id, position)` jest `DEFERRABLE`, żeby jeden `UPDATE` mógł zamienić miejsca.
- **Każda zmiana podpunktu** idzie przez `withLockedTask` i ustawia `updated_at` zadania. Dzięki temu ma ustaloną kolejność z ukończeniem, a cofnięcie widzi, że ktoś ruszył następne wystąpienie. Nowy zapis przy zadaniu musi robić to samo.
- **Następne wystąpienie** dostaje godzinę, notatkę i podpunkty z triggerów `task_details` i `task_steps_continue`, nie z aplikacji. Tak samo działa więc poprzednia wersja po wycofaniu wdrożenia. Nie zna ona tylko kolejności osób: zostawia tę samą osobę, a nowa wersja idzie dalej od niej.
- **Na zmianę:** `task_series_people` trzyma kolejność, a czyja jest kolej, mówi `assigned_user_id` otwartego wystąpienia. Wiersz osoby, która odeszła, zostaje: `turnsFrom` ją pomija i wie, kto był po niej. Cofnięcie nie musi nic odtwarzać, bo ukończone zadanie ma swoją osobę.
- **Równoczesna edycja:** formularz wysyła wszystko, z czym go otwarto (`seen…`). Pole nietknięte nie jest zapisywane. Dwie różne zmiany notatki to `TaskNoteConflictError` z obecną treścią. Otwarty formularz, w którym ktoś pisze, nie zmienia się przy odświeżeniu strony.
- **`ROWS` w funkcjach.** Domyślne 1000 wierszy z każdej funkcji `lateral` dawało szacunek miliona wierszy i kompilację JIT: około 0,3 s na odczyt kilku zadań. Nowej funkcji czytanej w liście też podaj `ROWS`.

## Stałe opłaty

Kod: `src/modules/budget/bills`, ekran: `src/app/budzet/bill*.tsx`. Działanie opisuje [budzet.md](budzet.md#stałe-opłaty).

- **Terminy się liczy, nie zapisuje** (`schedule.ts`). W bazie są tylko wersje opłaty i terminy zapłacone albo pominięte.
- **Termin rozpoznaje miesiąc.** Opłata ma najwyżej jeden termin w miesiącu, więc zmiana dnia nie robi z zapłaconego terminu nowego.
- **Koniec miesiąca.** `recurrence.ts` pomija miesiąc bez 31. dnia i tak ma zostać dla wydarzeń i zadań. Opłaty pytają ten sam silnik o pierwszy dzień miesiąca, który jest zawsze, a dzień terminu wstawiają potem (`dueDayIn`), najdalej na ostatni dzień.
- **Jeden wydatek na termin.** `pay_recurring_bill_term` blokuje wiersz opłaty, sprawdza rozliczenie, wywołuje `record_household_expense` i zapisuje rozliczenie w tej samej transakcji. Drugiego rozliczenia nie dopuszcza klucz główny (gospodarstwo, opłata, miesiąc). Ten sam klucz żądania dostaje pierwszą odpowiedź, a klucz wydatku już anulowanego `stale_request`. Kolejność blokad: opłata, potem kolejność księgi z `0008`, na końcu rozliczenie.
- **Anulowanie** przywraca termin triggerem na `journal_entries`, więc działa też z wersji aplikacji sprzed opłat.
- **Zmiana od terminu** usuwa wersje od tego miesiąca i dodaje nową. `revision` opłaty wykrywa równoległą edycję.
- **Przypomnienia:** `listDueBills(userId, householdId, days, today)` zwraca zaległe (`overdue`) i nadchodzące (`upcoming`) terminy gospodarstwa. Czyta przez RLS, więc potrzebuje aktywnego członka.

## Ugotowane

Opis dla domowników: [kuchnia.md](kuchnia.md#ugotowane). Kod: `src/modules/cooking`, ekran: `src/app/_cooking`.

- **Jeden plan, dwa miejsca.** `planCooking` (`plan.ts`, czysta) liczy to samo w arkuszu i na serwerze. Formularz niesie tylko wybory: zaznaczenia, poprawione ilości z jednostką, wielkości opakowań oraz identyfikatory i rewizje pokazanych partii.
- **Zapis** (`cook`) w jednej transakcji, pod blokadami jadłospisu i zapasów, w tej kolejności. Partie idą w FEFO, a opróżnia je `settleBatches`, wspólne z przyciskiem −.
- **Nieaktualny arkusz** (`stale`): zmieniła się partia zaznaczonego składnika, zniknęła któraś z pokazanych, plan sięgnąłby po partię, której nie było widać, albo przepis ma inne składniki. Nowy zakup, który tylko czeka w kolejce, nie przeszkadza.
- **Klucz żądania** to `cooked_meals.id`. Wiersz zostaje po cofnięciu, więc spóźniona powtórka formularza też nic nie zabierze.
- **Cofnięcie** (`planUndo`) dodaje do partii o tym samym identyfikatorze, dopóki ma ten sam termin i wielkość opakowania. Opróżniony wiersz mógł już przyjąć nowy zakup, więc w innym razie ilość wraca tak, jak dodaje się nowy towar (`planPantryAdd`). Wielkości opakowania cofnięcie nie zabiera.
- **Okruchy.** Trzy razy ⅓ opakowania to 0,999, więc resztka do 0,002 opakowania albo sztuki też schodzi. Miary metryczne liczą się co do tysięcznej.
- **Arkusz w adresie** (`href.ts`): `?gotuj=4` i `?ugotowane=<id>` na stronie przepisu, `&ugotowane=<danie>` w Jadłospisie. `RoutedSheet` (`src/app/sheet.tsx`) bez JavaScriptu jest zwykłym otwartym `<dialog>`, a potem staje się modalny.
- **Zakupy:** `listWeekIngredients` oznacza ugotowane dania, a `addWeekToShopping` odrzuca arkusz otwarty przed ugotowaniem.

Testy: `tests/unit/cooking-plan.test.ts`, `tests/integration/cooking.test.ts` (wyścigi, RLS, eksport), `tests/e2e/cooking.spec.ts`.

## Przegląd tygodnia

Opis dla domowników: [przeglad-tygodnia.md](przeglad-tygodnia.md). Kod: `src/modules/week-review`, ekran: `src/app/przeglad` i `src/app/_review`.

- **Bez kopii danych.** Baza trzyma tylko postęp: kto przeszedł krok, kto zakończył, których propozycji nie chciano. Odczyt nie zakłada przeglądu, robi to pierwszy zapis (`openReview`).
- **Krok w adresie.** Bez `?krok=` strona przekierowuje na pierwszy nieprzejrzany krok (`steps.ts`). Dzięki temu krok nie znika po załatwieniu ostatniej rzeczy.
- **Zadania** (`tasks/replan.ts`): `moveTask` i `handOverTask` dostają dzień albo osobę, które ktoś widział. Ten sam cel to brak zmiany, inny stan to `TaskConflictError`. Wszystkie decyzje kroku mają jeden stan akcji (`DecisionStep`), bo wiersz może zniknąć razem z odpowiedzią, a komunikat zostaje w dolnym pasku.
- **Ta sama decyzja w wierszu zadania** (`_tasks/task-move.tsx`): „Dziś”, „Jutro” i „Wybierz dzień” wysyłają `decideTaskAction` z `op=move`. Po zapisie wiersz powstaje od nowa w innej sekcji (na Pulpicie znika), więc odpowiedź mówi `TaskNoticeHost` w ramie aplikacji (`onAnswer` w `useOnlineAction`), a fokus wraca na wiersz.
- **Propozycje** (`meals.ts`) są czystą funkcją: to samo wejście daje to samo. Zapisane są tylko odmowy. Pierwsza runda liczy się tak, jakby odmów nie było, a zmieniane posiłki wybierają na końcu z tego, co zostało. Dlatego „Inne danie” nie rusza pozostałych. Zaplanowanie jednego dania może zmienić inną propozycję tylko wtedy, gdy oba zużywają ten sam produkt.
- **Planowanie** (`fillEmptyMeals`) pod blokadą jadłospisu wypełnia tylko puste posiłki. Powtórka znajduje swoje danie i nic nie dodaje.
- **Zakupy:** `addWeekToShopping` pamięta dodane dania. Szybkie dopisanie używa kluczy `shopping_list_changes`, z identyfikatorem liczonym z klucza formularza.
- **Odejmowanie zapasów** (`meal-plan/shopping-plan.ts`) korzysta z `compareNeeds`, jak „Z tego, co mam” ([Miary przepisu a zapasy](#miary-przepisu-a-zapasy)). Inaczej propozycja mówiłaby „zużyje szpinak”, a zakupy kazałyby kupić „szpinaku”. Jeden zapas liczy się raz także dla dwóch form nazwy. Ilości liczą się w g i ml (`kitchen/units.ts`), przed przeliczeniem porcji, a kg i l wracają dopiero przy pokazywaniu i tylko wtedy, gdy oddają ilość co do grama. Nazwę podpowiadają lista, przepisy tygodnia, zapasy i `listName` (`kitchen/list-name.ts`). Łączenie na samej liście dalej wymaga tej samej jednostki ([dlaczego](pomysly.md#zapasy-a-jadłospis)).

Testy: `tests/unit/week-review.test.ts` (wymyślony dom z 30 przepisami), `tests/integration/week-review.test.ts`, `tests/e2e/week-review.spec.ts`.

## Miary przepisu a zapasy

Opis dla domowników: [kuchnia.md](kuchnia.md#miary-przepisu-a-zapasy). Kod: `src/modules/kitchen/amounts.ts` i `density.ts` (czyste), wielkość opakowania w `src/modules/pantry/package.ts`, zdania w `src/app/_recipes/stock-line.ts`.

- **Interfejs.** `compareNeeds(needs, stock)` dostaje potrzeby (nazwa zakupowa, ilość, jednostka) i zapas z `stockByProduct(batches)`, a oddaje po jednym wyniku na potrzebę. Zapas zużyty przez jedną potrzebę nie liczy się dla następnej. `coverageOf(wynik)` streszcza go do `enough`, `short`, `unknown` albo `none`.
- **Wynik** to unia: `exact` i `approximate` mają `available` i `missing` w jednostce potrzeby oraz `uses`, czyli ile zabrać z której partii w jej własnej jednostce (300 g z „2 opak. po 500 g” to 0,6). `incomparable` ma powód: `package-size` (pomoże podanie wielkości opakowania), `units` albo `no-amount` („do smaku”). `uncompared` to partie, których nie dało się policzyć. Przy nich `short` zamienia się w `unknown`.
- **Kolejność partii** wybiera wywołujący: `uses` bierze je tak, jak przyszły. `listPantryItems` oddaje w obrębie nazwy najpierw te z najbliższym terminem.
- **Nazwy** łączy `matchKey`. Sztuki i opakowania wymagają też tego samego `inflectionKey`, bo `matchKey` pomija słowa miary, a ząbek to nie główka.
- **Zaokrąglenia.** Trzecia część opakowania zapisuje się jako 0,333, więc brak mniejszy niż połowa tysięcznej opakowania to nie brak. Przybliżone łyżki i szklanki są w ćwiartkach, a od 10 w górę bez ułamków.
- **Propozycja zakupu** (`purchaseAmount` w `units.ts`) zaokrągla w górę dopiero to, co trafia na listę. `needed`, `inPantry` i `toBuy` zostają dokładne, a o zaznaczeniu wiersza decyduje `coverageOf`.
- **Gęstości** są średnimi kuchennymi i pasują tylko do całej nazwy produktu: „mleko w proszku” to nie „mleko”. Nową dopisz do tabeli w `density.ts`.

## Rejestracja

Konto zakłada się tylko z linku z maila: z zaproszenia do gospodarstwa, z zaproszenia do aplikacji od administratora albo z jednorazowego linku dla adresu z `ADMIN_EMAILS` (opis dla wdrożenia: [wdrozenie.md](wdrozenie.md#pierwsze-konto)). Sam adres nigdy nie wystarcza.

- Dowód sprawdza kod serwera, zanim wywoła Better Auth: `signUpWithProof` (`src/modules/registration/service.ts`), wołany z Server Action formularzy na `/logowanie?zaproszenie=<id>#klucz=<sekret>`, `/logowanie/zaproszenie#klucz=<sekret>` i `/logowanie/pierwsze-konto/<token>`. Adres konta pochodzi z zaproszenia albo tokenu, nie z formularza. Potem formularz loguje się tym samym hasłem.
- Dowód trafia do Better Auth przez `AsyncLocalStorage` (`withRegistrationProof`, `src/lib/registration.ts`). Żyje tylko w pamięci procesu, w łańcuchu wywołań tej akcji, więc żadne żądanie HTTP nie może go podać.
- Better Auth egzekwuje go w dwóch miejscach (`src/lib/auth.ts`):
  - hook `before` na `/sign-up/email` działa przed walidacją body i przed odczytem tabeli użytkowników. Bez dowodu dla tego adresu odpowiedź jest zawsze ta sama (`403`, `REGISTRATION_NOT_ALLOWED`), więc publiczny endpoint nie jest wyrocznią zaproszeń ani kont,
  - `databaseHooks.user.create.before` pod każdym zapisem użytkownika (także `auth.api.*`, adapter i przyszłe logowanie przez dostawców) **zużywa** dowód w transakcji rejestracji przez `consumeVerificationValue`. To działa na połączeniu tej transakcji: drugie połączenie z puli (np. `authDb`) w tym hooku zakleszcza pulę przy kilku równoległych rejestracjach. Wycofanie transakcji przywraca sekret. Konto ma od razu `emailVerified`, bo każdy sekret poszedł tylko do tej skrzynki.
- Sekrety (32 losowe bajty) są w tabeli `verification` Better Auth jako skrót (prefiksy `invitation-signup:`, `app-invitation-signup:` i `registration-start:`, jak tokeny resetu hasła), z terminem. Bez własnej tabeli i migracji, a zużycie jest atomowe (`DELETE … RETURNING`). Wiersz sekretu zaproszenia ma wartość `<id zaproszenia>:<adres>`.
  - Sekret zaproszenia powstaje przy każdym wysłaniu (`issueInvitationSecret`) i zastępuje poprzedni, wygasa z zaproszeniem. Anulowanie i usunięcie domownika usuwają go. Anulowanie i rejestracja usuwają ten sam wiersz, więc wygrywa ta, która zatwierdzi się pierwsza: po anulowaniu konto nie powstanie, a anulowanie po rejestracji daje konto bez członkostwa.
  - Sekret jest tylko we fragmencie adresu (`#klucz=`), więc nawigacja (żądanie strony, logi adresów, `Referer`) go nie zawiera. Formularz czyta go w przeglądarce (`useFragmentSecret`), trzyma w `sessionStorage` karty (powrót z „Nie pamiętam hasła” ani wylogowanie go nie gubi) i usuwa z paska adresu.
  - Do serwera sekret trafia jednak w treści POST Server Action: przy sprawdzeniu adresu zaproszenia i przy zakładaniu konta (razem z hasłem). `next dev` domyślnie wypisuje argumenty Server Actions, więc `next.config.ts` ma `logging.serverFunctions: false`. W produkcji treść żądań trafia do logów tylko wtedy, gdy zapisuje ją infrastruktura (proxy, APM).
  - Token startowy jest ważny godzinę. Otwarcie strony z tokenem go nie zużywa. Formularz startowy zajmuje miejsce w limicie (3 na kwadrans) tylko dla adresu z `ADMIN_EMAILS`, a przy pustej liście strona daje 404.
  - Zaproszenie do aplikacji (`src/modules/registration/app-invitations.ts`, ekran `/aplikacja/zaproszenia`): wiersz ma wartość `app-invitation:<adres> <adres administratora>`. Zapisany identyfikator to skrót całego `prefiks + sekret`, więc oczekujących zaproszeń nie da się wypisać po prefiksie identyfikatora; lista, ponowne wysłanie i anulowanie wybierają wiersze po początku wartości (`starts_with`). Termin to `expiresAt` wiersza (7 dni). Dzięki temu nie ma własnej tabeli ani migracji. Ponowne wysłanie usuwa wiersze adresu i zapisuje nowy w jednej transakcji z `pg_advisory_xact_lock` na adresie (identyfikator haszowany tak jak w Better Auth, `storedSecretIdentifier`). Anulowanie bierze tę samą blokadę. Równoległe wysyłki zostawiają więc jeden ważny sekret, a nieudany zapis nie kasuje poprzedniego linku. Mail wychodzi po zatwierdzeniu. Rejestracja zużywa sekret w `consumeProof` i sprawdza, że administrator z wiersza nadal jest w `ADMIN_EMAILS`. Limit to 20 prób wydania linku w ciągu 24 h na administratora, liczony w pamięci procesu: restart go zeruje, a kilka procesów liczyłoby osobno. To świadome, jak przy pozostałych limitach, bo wdrożenie to jeden proces.
- Administrator instancji (`isInstanceAdmin`, `src/lib/registration.ts`): adres konta w `ADMIN_EMAILS` i `emailVerified`. Bez roli w bazie. Potwierdzony adres jest wymagany, bo przy `REGISTRATION_OPEN=true` każdy może założyć niepotwierdzone konto na dowolny adres. Każda funkcja serwisu sprawdza uprawnienie sama, a strona dla innych daje 404. `REGISTRATION_EMAILS` jest przestarzała: nie działa, a przy starcie aplikacja ostrzega, jeśli jest ustawiona. Na produkcji ostrzega też przy pustym `ADMIN_EMAILS`.
- `REGISTRATION_OPEN=true` pomija bramkę tylko dla rejestracji bez linku. Dowód z linku jest zawsze sprawdzany i zużywany w transakcji, a dopiero zużyty ustawia `emailVerified`. Lokalnie administrator z linku startowego ma więc potwierdzony adres i widzi ekran zaproszeń.
- Zalogowana przeglądarka, która otwiera link zaproszenia do aplikacji albo link startowy, widzi „Jesteś zalogowany jako …” z przyciskiem wylogowania (`SignedInNotice`). Po wylogowaniu wraca na ten sam link, a sekret z fragmentu czeka w `sessionStorage`.
- Przyjęcie zaproszenia: wystarcza id (Better Auth wymaga też tego samego adresu konta), bo konto na ten adres powstaje tylko z sekretu ze skrzynki. Konto bez linku nie pozna id, bo `listUserInvitations` wymaga potwierdzonego adresu.
- `/verify-email` i `/send-verification-email` są wyłączone (`disabledPaths`): adresy potwierdzają tylko sekrety, a stare linki potwierdzające z wcześniejszych wersji nie działają.
- **Limity maili**, w pamięci procesu: reset hasła 3 na kwadrans na skrzynkę (ponad limit odpowiedź jest ta sama, a mail nie wychodzi; okno jest krótsze niż godzina ważności linku, więc działający link zawsze jest w skrzynce), zaproszenia do gospodarstwa 20 na dobę na osobę, licząc ponowne wysłania i wszystkie jej gospodarstwa.
- **Rozmiar żądania:** `POST /api/auth/*` przyjmuje do 16 KB (`withLimitedBody`), bo Next nie ogranicza treści w Route Handlerach, a Better Auth czyta ją całą przed sprawdzeniem sesji.
- **Adres klienta** dla limitów Better Auth (np. 3 logowania na 10 s) pochodzi z nagłówka `TRUST_PROXY`, jak w kanale ICS. Bez tej zmiennej Better Auth czyta `x-forwarded-for`.
- Pula `AUTH_DATABASE_URL` ma `connectionTimeoutMillis: 10000`: żądanie bez wolnego połączenia kończy się błędem, zamiast czekać bez końca.
- Lokalnie i w CI `REGISTRATION_OPEN=true` (`.env.example`, krok testów integracyjnych, serwer Playwright). Wtedy formularz bierze adres z pola. Drugi serwer Playwright (projekt `rejestracja-zamknieta`, port aplikacji + 1) działa bez niej, z dwoma świeżymi adresami w `ADMIN_EMAILS` (pierwsze konto i zaproszenia do aplikacji), i sprawdza tryb zamknięty.
- Na produkcji `REGISTRATION_OPEN=true` daje ostrzeżenie przy starcie (`src/instrumentation.ts`), ale nie blokuje.

### Prawo do zakładania gospodarstw

- `mayCreateHousehold` (`src/lib/auth.ts`): administrator instancji, konto z `user.can_create_households` albo każdy przy `REGISTRATION_OPEN=true`. Czyta bazę przy każdym pytaniu, więc odebranie działa od razu.
- Better Auth pyta o to w `allowUserToCreateOrganization`, czyli także przy bezpośrednim `POST /api/auth/organization/create`. Ekrany używają tej samej funkcji (`src/app/household-start.tsx`), żeby nie pokazywać przycisku, który odmówi.
- Sekret zaproszenia znika przy rejestracji, dlatego hook `user.create.before` zapisuje prawo w tym samym `INSERT` co konto: `true` tylko dla dowodu `app-invitation`. Pole ma `input: false` i `returned: false`: nie ustawi go żądanie i nie trafia do przeglądarki.
- Administrator zarządza prawem w `src/modules/registration/household-founders.ts`. Lista pokazuje tylko osoby z prawem, a nie wszystkie konta.
- Migracja dała prawo kontom, które miały wtedy własne gospodarstwo.

## Konto

Ekran `/konto` (`src/app/konto`), logika w `src/modules/account/` (opis dla domowników w [gospodarstwo-i-konto.md](gospodarstwo-i-konto.md#twoje-konto)).

- **Tylko przez serwer.** Imię, hasło i sesje zmieniają Server Actions przez `auth.api`. Odpowiednie adresy HTTP Better Auth są wyłączone (`disabledPaths` w `src/lib/auth.ts`): `/list-sessions` zwraca tokeny wszystkich sesji, a `/change-password` omijałby limit na konto i maila.
- **Limit prób hasła.** Limity Better Auth (3 na 10 s dla `/change-password`) dotyczą żądań HTTP, a nie `auth.api`. Dlatego `changePassword` liczy próby sam, na konto: 5 na 15 minut i 20 na dobę, w pamięci procesu. Miejsce zajmuje się przed sprawdzeniem hasła, więc równoległe próby go nie omijają.
- **Zmiana hasła** z wylogowaniem pozostałych urządzeń usuwa w Better Auth wszystkie sesje i tworzy nową dla tego urządzenia. Akcja przepisuje jej `Set-Cookie` do `cookies()`. Strona renderuje się w tym samym żądaniu, więc `/konto` czyta sesję z `cookies()`: `headers()` ma tam jeszcze stare ciasteczko.
- **Mail** o zmianie wychodzi po odpowiedzi (`sendMailAfterResponse`). Awaria poczty zostawia tylko wpis w logu.
- **Reset hasła a link kalendarza.** Better Auth w jednej transakcji zużywa token, kończy sesje i zapisuje hasło. Hook `verification.delete.before` usuwa w niej też wiersz `calendar_feeds`, więc jedno bez drugiego nie zostaje. Adapter dostaje `adapterDb`, które zapamiętuje bieżącą transakcję w `AsyncLocalStorage`. Rola `life_auth` może znaleźć i usunąć link, ale nie odczyta skrótu tokenu.
  - Tworzenie linku i reset biorą tę samą blokadę (`calendarFeedLock`), a tworzenie sprawdza pod nią sesję jeszcze raz. Żądanie wpuszczone tuż przed resetem nie zostawi więc linku po nim.
  - Hook `after` dopisuje do odpowiedzi `calendarDisabled` (dla strony) i wysyła mail o zmianie hasła (`src/lib/password-mail.ts`).
- **Lista urządzeń** czyta tabelę `session` wprost. `listSessions` wymaga „świeżej” sesji (`freshAge`, doba od logowania) i zwraca tokeny. Pozostałe użyte operacje (`revokeSession`, `revokeOtherSessions`, `changePassword`) nie wymagają świeżej sesji. Przeglądarka dostaje tylko id sesji, a `revokeDevice` szuka go wśród aktywnych sesji tej osoby. Cudza, zakończona i nieznana sesja dają tę samą odpowiedź.
- **Długość sesji:** 60 dni od ostatniego użycia (`src/lib/auth-options.ts`). Strona renderowana na serwerze nie może ustawić ciasteczka, więc odczyt sesji jej nie przedłuża (`deferSessionRefresh`). Robi to `KeepSignedIn` w ramie aplikacji: `POST /api/auth/get-session` po otwarciu i raz na dobę, a serwer przesuwa termin w bazie i w ciasteczku najwyżej raz na dobę. Bez JavaScriptu sesja kończy się 60 dni po zalogowaniu.
- **Co jest zapisane:** `created_at` (logowanie), `updated_at` (najwyżej raz na dobę, `updateAge`), `user_agent` i `ip_address`. Adresu IP ekran nie pokazuje.
- **Rejestracja** przez `signUpWithProof` usuwa sesję, którą Better Auth tworzy razem z kontem. Nie trafia ona do żadnej przeglądarki, więc na liście byłaby „Nieznanym urządzeniem”.
- **Eksport** (`POST /konto/eksport`): kolejno to samo pochodzenie (403), sesja (401), limity (429: 10 na godzinę na osobę, jeden plik naraz na osobę i dwa przygotowywane naraz na instancji), potem plik. Wszystko czyta jedna transakcja `asUser` (`repeatable read`, tylko odczyt), a każde zapytanie zawęża też właściciela albo gospodarstwo. Kolumny są wypisane jawnie, więc nowa kolumna nie trafi do pliku sama. Zmiana, która psuje czytanie pliku, podnosi `exportVersion` i wymaga zmiany w [eksport-format.md](eksport-format.md).
  - **Pamięć.** Duże listy są czytane partiami w trakcie pisania (`Rows`, `Later` w `export-json.ts`), a tekst trafia do pliku tymczasowego (`export-file.ts`), usuniętego od razu po otwarciu. Baza jest wolna, zanim zacznie się pobieranie, a błąd nadal daje zwykłą odpowiedź.
  - **Pomiar** w kontenerze z limitem 1 GB: gospodarstwo przy wszystkich limitach (3000 przepisów po 20 000 znaków i 60 składników, 50 000 zadań z notatkami) daje plik 539 MB w 23 s przy 352 MB pamięci procesu. Dwa takie naraz: 71 s i 454 MB.
  - **Zdjęcia przepisów** są czytane po jednym. Same zdjęcia przy limicie (200 MB, 1426 sztuk): plik 249 MB w 6,5 s, proces do 435 MB. Dwa naraz: 8 s i 450 MB (lokalnie, sterta Node 560 MB jak w kontenerze 1 GB).

## Zdjęcia przepisów

Kod: `src/modules/kitchen/photo/`, pola `src/app/_recipes/photo-field.tsx` i `recipe-photo.tsx`. Opis dla domowników: [kuchnia.md](kuchnia.md#zdjęcie-przepisu).

- **Przeglądarka** robi dwa JPEG-i: zdjęcie do 1200 px i miniaturę do 320 px (`photo-image.ts`; rysowanie wspólne z paragonami w `src/app/_images/draw.ts`). Jakość 0,74 i 0,7 wybrana z porównania na ekranie telefonu z trzykrotną gęstością: 0,82 daje plik o jedną trzecią większy i wygląda tak samo. Gdy plik jest za duży, jakość spada krok po kroku.
- **Serwer** niczemu nie ufa (`jpeg.ts`): czyta segmenty, sprawdza wymiary i przepisuje tylko to, czego potrzebuje dekoder. EXIF z miejscem, XMP, profile, komentarze i wszystko po końcu obrazu odpadają. Obrazu nie dekoduje. Limity są w `photo/limits.ts` i jako CHECK w bazie, więc zmiana wymaga migracji.
- **Zapis** idzie w transakcji przepisu, w Server Action z domyślnym limitem 1 MB. Nowe zdjęcie to nowy wiersz z nowym `id`. Formularz bez pól zdjęcia zostawia je bez zmian. `useSaveAction` zostawia formularz na ekranie także wtedy, gdy serwer nie odpowie albo działa już nowsza wersja aplikacji. Wygasła sesja daje przy tych zapisach link do logowania w nowej karcie, a nie przekierowanie.
- **Bez podwójnych przepisów:** formularz nadaje nowemu przepisowi `id` (`newId`) i wysyła je przy każdej próbie. Gdy zginęła odpowiedź, `createRecipeOnce` niczego nie zapisuje drugi raz, a formularz pokazuje link do zapisanego przepisu. Bez tego pola (bez JavaScriptu) `id` losuje serwer.
- **Odczyt:** `GET /przepisy/zdjecie/<id>/<duze|male>`. Obcy, były domownik i niezalogowany dostają to samo `404` co przy nieznanym `id`. Przeglądarka trzyma zdjęcie 7 dni (`private, immutable`). Service worker ich nie zapisuje.
- **Listy** znają tylko `id` zdjęcia (`readPhotoIds`), nigdy bajtów.

**Pomiary** (grudzień 2026, zdjęcia sztuczne, średnio ok. 145 KB z miniaturą):

- Dysk: tabela z TOAST i indeksami zajmuje o 5% więcej niż same JPEG-i, przy 300 i przy 1000 zdjęć.
- Po 500 zamianach w tabeli z 1000 zdjęć zajęte miejsce urosło do ok. 1,4 rozmiaru JPEG-ów i po 2000 było takie samo. Domyślny autovacuum wystarcza.
- Przy 1000 przepisów lista trwa ok. 24 ms zamiast 21 ms, a „Z tego, co mam” ok. 51 ms zamiast 49 ms. Jadłospis bez zmian. Sprawdzenie limitu czyta 26 stron i trwa 0,4 ms.
- Lista 100 przepisów to 100 miniatur (ok. 1,1 MB) i ok. 6 poleceń SQL na każdą, a przy następnym otwarciu żadnego. Strona otwarta w trakcie wczytywania 100 miniatur naraz czekała ok. 100 ms zamiast 20 ms.

## Kanał ICS kalendarza

Prywatny link, który osoba dodaje w innym kalendarzu (opis dla domowników w [pulpit-i-kalendarz.md](pulpit-i-kalendarz.md#subskrypcja-w-innym-kalendarzu)). Kod: `src/modules/calendar/feed/` (`ics.ts`: czysty generator, `service.ts`: baza, `http.ts`: odpowiedź, `token.ts`, `actions.ts`), trasa `src/app/kalendarz/ics/[token]/route.ts`, ekran `src/app/kalendarz/subskrypcja`.

### Link i token

- Jeden link na osobę, niezależny od gospodarstwa: 32 losowe bajty jako base64url (43 znaki), adres `https://…/kalendarz/ics/<token>.ics` (trasa przyjmuje też token bez `.ics`). Adres publiczny powstaje z `BETTER_AUTH_URL`, nie z nagłówka `Host`.
- Nie ma skrótu `webcal://`: część aplikacji otwiera `webcal:` przez zwykłe HTTP, więc token mógłby przejść przez sieć bez szyfrowania. Ekran podaje tylko adres `https://` do skopiowania i instrukcje ręcznego dodania. Skrót `webcals://` można dodać po sprawdzeniu na docelowych aplikacjach.
- Baza trzyma tylko SHA-256 tokenu. Kopia bazy nie otwiera więc żadnego kanału, czyli nie pozwala czytać zmian po wycieku. Token widać tylko w odpowiedzi na „Utwórz link” (stan akcji, renderowany w odpowiedzi na `POST`, nigdy w przekierowaniu ani w adresie), z prośbą o zapisanie go np. w menedżerze haseł. Kosztem jest brak ponownego kopiowania: kto zgubi adres, tworzy nowy link i dodaje go od nowa na wszystkich urządzeniach. Przechowywanie tokenu wymagałoby szyfrowania kluczem spoza bazy, a daje tylko wygodę.
- „Utwórz nowy link” zastępuje skrót w tym samym wierszu, „Wyłącz link” usuwa wiersz. Wyłączony i nieznany link to więc ten sam stan bazy. Wyłączenie odcina kolejne pobrania, ale nie usuwa kopii, które aplikacje już pobrały.
- Obie akcje mają drugi krok z potwierdzeniem (`<details>`, działa bez JavaScriptu). Formularz wysyła stan linku, który pokazywała strona (`version`: chwila utworzenia albo pusty napis), a serwis porównuje go pod blokadą wiersza, jak `revision` w seriach. Inny stan oznacza, że nic się nie zmienia, i komunikat. Odświeżenie strony po „Utwórz link” bez JavaScriptu (ponowny `POST`) nie tworzy więc drugiego linku i nie unieważnia właśnie dodanego.

### Odpowiedź trasy

`GET` bez sesji (`handleFeedGet`). `HEAD` to jawnie ta sama funkcja (`export const HEAD = GET`): te same limity i ten sam zapis `last_used_at`, a serwer odsyła same nagłówki. Kolejność:

1. Segment, który nie może być tokenem (format), dostaje od razu to samo 404 „Nie znaleziono.”, bez SQL i bez liczników.
2. Limit na adres klienta: 60 na minutę, przed wyszukaniem. Działa tylko z `TRUST_PROXY`, czyli nazwą nagłówka, w którym zaufane proxy podaje adres klienta, np. `x-real-ip`. Dla `x-forwarded-for` liczy się ostatni wpis, dopisany przez proxy, bo wcześniejsze podaje sam klient. Bez tej zmiennej aplikacja nie zna adresu klienta i limitu na adres nie ma.
3. Bezpiecznik instancji: 6000 żądań na minutę, dla każdego żądania o poprawnym formacie. Chroni tylko bazę. Bez limitu na adres jeden klient może go wyczerpać, więc publiczne wdrożenie potrzebuje `TRUST_PROXY` albo limitu na proxy.
4. `calendar_feed_user(hash)`. Brak wiersza: to samo 404, bez rozróżniania nieznanego i wyłączonego linku.
5. Limit na link, dopiero dla znalezionego: 30 pobrań na 10 minut i 1500 na dobę. Trzy urządzenia Apple odświeżające co 5 minut to 864 pobrania na dobę. Klucze tego limitera pochodzą tylko z istniejących linków, więc losowe tokeny nie powiększają jego pamięci.
6. Odczyt wydarzeń jako ta osoba (`asUser`, jeden snapshot `repeatable read`, tylko do odczytu), a w nim ponowne sprawdzenie skrótu tokenu. Link wymieniony albo wyłączony po kroku 4 daje 404. Zapytanie nie filtruje po gospodarstwie: polityka `calendar_event_access` zwraca wspólne wydarzenia gospodarstw, w których osoba jest teraz członkiem, i jej prywatne. Po usunięciu z gospodarstwa jego wydarzenia znikają przy następnym pobraniu.
7. `last_used_at` warunkowym `UPDATE` najwyżej raz na godzinę.
8. `ETag` (słaby) z SHA-256 identyfikatorów, rewizji i `updated_at` serii oraz wyjątków w kolejności wpisów, dnia granicznego i wersji formatu (teraz `2`). Usunięte wydarzenie i utracone gospodarstwo zmieniają zbiór, więc i znacznik. `If-None-Match` z tym znacznikiem: 304 bez treści.
9. 200: `text/calendar; charset=utf-8`, `Cache-Control: private, no-cache` (także przy 304: prywatny cache musi zapytać przy każdym użyciu, więc wyłączony link przestaje działać od razu), `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow`, `X-Content-Type-Options: nosniff`.

Każde przekroczenie limitu: 429 z `Retry-After`. Liczniki są w pamięci procesu (`createRateLimiter` z `src/lib/rate-limit.ts`, wspólny z limitami AI). Restart je zeruje, a kilka procesów liczy osobno. Błąd budowy kanału trafia do logu z samą nazwą błędu, bez adresu żądania (w adresie jest token).

### Zakres i limity

- Pojedyncze wydarzenia od dnia sprzed 12 miesięcy (`feedCutoff`, 29 lutego → 28 lutego) i wszystkie przyszłe.
- Serie z wystąpieniem od tego dnia, z regułą od pierwszego wystąpienia i ze wszystkimi wyjątkami. Liczą się daty reguły, które nie są ani usunięte, ani zastąpione zmienioną kopią, oraz zmienione kopie według ich własnego dnia. Seria `COUNT=1` przeniesiona przed dzień graniczny nie trafia do kanału.
- W SQL kandydatami są tylko serie, których `repeat_end_day` sięga dnia granicznego (albo mają kopię przeniesioną za niego). Serie dawno zakończone nie zajmują więc miejsca w limicie. Dokładną kwalifikację (`qualifyFeed`) liczy się raz na odpowiedź.
- Kolejność ważności: najpierw to, co jeszcze trwa albo dopiero będzie (od najwcześniejszego początku), potem przeszłość od najnowszej.
- **Limity, zawsze całymi wydarzeniami.** Kanał nigdy nie wysyła serii bez części wyjątków, bo przywróciłoby to usunięte daty u subskrybenta:
  - Najwyżej 3000 wydarzeń. Przekroczenie wykrywa odczyt o jeden wiersz więcej, a resztę liczy `count(*)`.
  - Najwyżej 5000 wyjątków. Najpierw liczy się je dla każdej serii, potem serie wchodzą w kolejności ważności, dopóki starcza budżetu. Seria, która się nie mieści, wypada w całości. Wyjątki są pobierane tylko dla przyjętych serii.
  - Najwyżej 4 MiB treści w UTF-8 (`feedMaxBytes`). Wpisy, które się nie mieszczą, wypadają w całości.
- Gdy coś wypada, odpowiedź to nadal 200 z kompletnymi wydarzeniami. Do logu trafia ostrzeżenie z `userId` i liczbą pominiętych, bez tokenu, a `/kalendarz/subskrypcja` pokazuje „Kanał zawiera tylko część wydarzeń” z liczbą. Strona liczy to tym samym odczytem i tymi samymi limitami. Błąd zamiast kanału odciąłby wszystkie wydarzenia z powodu kilku najdawniejszych, więc go nie zwracamy.
- **Najgorszy przypadek, zmierzony** (3000 wydarzeń, 1000 serii po 5 zmienionych wystąpień, wszystkie pola o maksymalnej długości ze znaków 4-bajtowych): bez limitu byłoby 12,7 MB, z limitem 4 MiB wypada 2285 wpisów. Kwalifikacja trwa ok. 40 ms, budowa treści ok. 220 ms CPU (laptop, Node 24, bez bazy). Przy znakach ASCII to samo daje 3,9 MB. Odczyt z bazy przy takiej liczbie wierszy nie był mierzony.
- Tylko wydarzenia. Zadania, jadłospis, zapasy i wydatki są poza kanałem (pomysł w [pomysly.md](pomysly.md#kalendarz)).

### Format (RFC 5545)

- `VCALENDAR`: `VERSION:2.0`, `PRODID:-//Life OS//Kalendarz//PL`, `CALSCALE:GREGORIAN`, `X-WR-CALNAME:Life OS`, `X-WR-TIMEZONE`, `REFRESH-INTERVAL;VALUE=DURATION:PT1H` i `X-PUBLISHED-TTL:PT1H` (Google i Outlook w przeglądarce je pomijają i odświeżają po swojemu). Bez `METHOD`: subskrypcja nie jest wiadomością iTIP, a `PUBLISH` wymagałoby `ORGANIZER` w każdym wydarzeniu.
- Linie kończą się CRLF i są zawijane na 75 oktetach, nigdy wewnątrz znaku UTF-8 ani pary zastępczej. Długość znaku wynika z kodu znaku, a linia w ASCII ma szybką ścieżkę. Tekst escapuje `\`, `;`, `,` i znaki nowej linii.
- `UID`: `<id wydarzenia>@life-os`, stały dla serii i jej zmienionych wystąpień. `SEQUENCE` to `revision`. `DTSTAMP` i `LAST-MODIFIED` to `updated_at` (wyjątku dla zmienionego wystąpienia), więc te same wiersze dają te same bajty. Prywatne wydarzenie ma `CLASS:PRIVATE`.
- Treść: `SUMMARY`, `LOCATION`, `DESCRIPTION` (notatka). Bez imion, e-maili i gospodarstwa.
- **Strefa czasowa.** Wydarzenie z godziną ma `DTSTART;TZID=Europe/Warsaw` i blok `VTIMEZONE` (reguły UE: CEST od ostatniej niedzieli marca, CET od ostatniej niedzieli października). Godziny w aplikacji są lokalne, a gospodarstwo jest zawsze w `Europe/Warsaw` (`src/lib/warsaw-date.ts`). Czas „pływający” (bez strefy) każdy klient czyta inaczej, Outlook bywa w UTC. Ta decyzja zastępuje floating DATE-TIME z kroku 1.
- **Całodniowe:** `DTSTART;VALUE=DATE` i `DTEND;VALUE=DATE` następnego dnia. Wydarzenie z początkiem i bez końca nie ma `DTEND` (czas trwania zero, RFC 5545 3.6.1).
- **Reguła:** `FREQ`, `INTERVAL` (od 2), `BYDAY` z maski dla tygodnia, `BYMONTHDAY=<dzień>`, `BYDAY=2TU` albo `BYDAY=-1FR` dla miesiąca, `BYMONTH` i `BYMONTHDAY` dla roku (jawnie, także 29 lutego), `COUNT` albo `UNTIL`, zawsze `WKST=MO`.
- **`COUNT`** jest obcięty do liczby dat reguły do 31.12.2100, bo dalej aplikacja nie rozwija (np. co 99 lat od 2026 z `COUNT=2` daje `COUNT=1`). Nie ma przy nim `UNTIL`, bo RFC zabrania obu naraz.
- **`UNTIL`** ma typ `DTSTART`: DATE dla całodniowych, a dla wydarzeń z godziną koniec dnia w Warszawie zapisany w UTC (`20270630T215959Z` latem, `…T225959Z` zimą), bo RFC 5545 wymaga UTC, gdy `DTSTART` ma `TZID`. Seria bez końca dostaje `UNTIL` 31.12.2100, bo dalej aplikacja nie rozwija.
- **Wyjątki:** `EXDATE` (usunięte) i `RECURRENCE-ID` (zmienione) mają datę z reguły (`occurrence_day`) i godzinę serii, z tym samym `TZID` albo `VALUE=DATE` co `DTSTART`, nigdy godzinę zmienionej kopii. Zmienione wystąpienie to osobny `VEVENT` z tym samym `UID` i własnym dniem, godzinami i polami.
- Seria bez wystąpień od dnia granicznego (np. stara część po „To i następne” z usuniętymi wszystkimi datami) jest pomijana. Pomijane są też osierocone wyjątki: z datą spoza reguły albo pod wydarzeniem jednorazowym. Aplikacja ich nie tworzy, ale rola SQL mogłaby je zapisać.

**Znane ograniczenie: czas trwania przy zmianie czasu.** RFC 5545 przypisuje każdemu wystąpieniu serii czas trwania pierwszego wystąpienia (`DTEND` − `DTSTART`). W Life OS każde wystąpienie ma te same godziny na zegarze. Różnica pojawia się tylko wtedy, gdy pierwsze wystąpienie przecina godzinę zmiany czasu, np. seria od 28 marca 2027, 01:30–03:30: pierwszego dnia trwa godzinę rzeczywistą, więc u klientów kolejne kończą się o 02:30. To rzadkie i nie jest poprawiane. Także godzina z wiosennej luki (np. 02:30 w dniu zmiany) jest rozwiązywana różnie przez różnych klientów.

Testy: `tests/unit/calendar-feed.test.ts` porównuje rozwinięcie kanału przez niezależny parser `ical.js` z `recurrence.ts` na zestawie reguł (wszystkie tryby, wyjątki, obie zmiany czasu, serie do 2100). Porównuje początki i końce, lokalnie i jako chwile UTC. Sprawdza też zawijanie, limity rozmiaru, kwalifikację i limitery. `tests/integration/calendar-feed.test.ts` sprawdza RLS linków, zawartość kanału, limity całymi wydarzeniami, `repeat_end_day` we wszystkich ścieżkach zapisu i porównanie stanu linku. `tests/e2e/calendar-feed.spec.ts` przechodzi cały przepływ w przeglądarce, także bez JavaScriptu.

### Wymagania hostingu

- Token jest w ścieżce adresu, więc **adres trzeba ukryć wszędzie, gdzie trafia pełny URL**:
  - logi dostępu proxy (nginx, Caddy, load balancer),
  - APM i collector OpenTelemetry: Next wpisuje `req.url` do atrybutu `http.target` spanu żądania,
  - logi platformy hostingowej.

  Wyłącz logowanie ścieżki `/kalendarz/ics/` albo ją maskuj, a logi traktuj jak dane wrażliwe. Aplikacja sama adresu nie loguje, a `next dev` pomija tę ścieżkę w logu żądań (`logging.incomingRequests.ignore` w `next.config.ts`).
- Tylko HTTPS: `BETTER_AUTH_URL` musi być publicznym adresem `https://`, bo Google, Apple i Outlook pobierają kanał ze swoich serwerów i z niego powstaje adres w UI. Kanał na `localhost` widzi tylko przeglądarka na tym komputerze.
- Proxy nie może cache'ować odpowiedzi między osobami (`Cache-Control: private, no-cache` to mówi; wyłącz ewentualny cache dla tej ścieżki).
- **Limit na klienta:** ustaw `TRUST_PROXY` na nagłówek, w którym Twoje proxy podaje adres klienta, np. `x-real-ip` albo `x-forwarded-for`. Proxy musi nadpisywać ten nagłówek, a nie przepuszczać go od klienta. Przy kilku warstwach (np. CDN, potem nginx) ostatni wpis `x-forwarded-for` to adres CDN, więc wszyscy klienci dzieliliby jeden limit. Wtedy wskaż nagłówek z jedną wartością, który pierwsza warstwa ustawia z prawdziwego adresu klienta (np. `cf-connecting-ip` albo `x-real-ip` ustawiany na brzegu). Inaczej ustaw limit na proxy, np. `limit_req` dla `/kalendarz/ics/`. Bez żadnego z nich jeden klient może wyczerpać bezpiecznik instancji (6000 na minutę) i wstrzymać kanały wszystkich.
- Limity są w pamięci jednego procesu. Przy kilku instancjach każda liczy osobno, więc wtedy limit na proxy jest właściwym miejscem.
- Konfiguracja dla Dokploy (Traefik, `TRUST_PROXY=x-real-ip`, access log bez ścieżek): [wdrozenie.md](wdrozenie.md#limit-kanału-ics-i-trust_proxy).

## Nagłówki bezpieczeństwa

Kod: `src/lib/security-headers.ts`. Stałe nagłówki ustawia `next.config.ts` dla każdej odpowiedzi, a CSP i HSTS `src/proxy.ts` dla stron.

| Nagłówek | Wartość |
| --- | --- |
| `Content-Security-Policy` | wszystko tylko z własnego adresu, skrypty z `nonce`, `frame-ancestors 'none'` |
| `X-Content-Type-Options` | `nosniff` |
| `X-Frame-Options` | `DENY`, dla odpowiedzi bez CSP i starszych przeglądarek |
| `Referrer-Policy` | `same-origin`: inne strony nie poznają adresu instancji |
| `Permissions-Policy` | wyłączone m.in. mikrofon i lokalizacja; aparat tylko dla własnych stron |
| `Strict-Transport-Security` | rok, bez subdomen; tylko w produkcji, gdy `BETTER_AUTH_URL` zaczyna się od `https://` |

`X-Powered-By` jest wyłączony.

### Dlaczego `nonce`

Next wstawia w każdą stronę skrypty inline. Bez `nonce` trzeba by zezwolić na wszystkie (`script-src 'unsafe-inline'`), a wtedy CSP nie zatrzyma wstrzykniętego skryptu. Aplikacja trzyma dane domowe i pokazuje treść z zewnątrz (przepisy z linków, odczyty AI), więc wybrany jest `nonce`: `proxy` losuje go dla każdego żądania, a Next dopisuje do swoich skryptów.

- **Koszt:** każda strona musi powstawać na żądanie. Tu wszystkie poza 404 i tak czytają sesję, więc zmieniło się tylko 404. Pilnuje tego `await connection()` w `src/app/layout.tsx`. Nie można włączyć Partial Prerendering ani cache'u stron w CDN.
- **Bez `'strict-dynamic'`:** wszystkie skrypty są z własnego adresu, więc wystarcza `'self'`.
- **`style-src 'unsafe-inline'` zostaje:** szerokości pasków i położenie na wykresach to atrybuty `style`, a `nonce` ich nie obejmuje. Style nie uruchamiają kodu, a CSP nie pozwala im pobrać niczego z obcego adresu.
- `next dev` dostaje dodatkowo `'unsafe-eval'` (stosy błędów Reacta) i `ws:` (odświeżanie na żywo).

### Na co uważać przy zmianach

- **Nagłówek z `next.config.ts` wygrywa z tym samym nagłówkiem z Route Handlera.** Trasa z ostrzejszym `Referrer-Policy` musi być też na liście `noReferrerSources`. Dziś są tam kanał ICS i `/przepisy/udostepnij`.
- `matcher` w `src/proxy.ts` pomija pliki statyczne i Route Handlery. Nie zwracają HTML, a `proxy` trzymałby przesyłane pliki w pamięci drugi raz. Nową trasę API warto tam dopisać. Pominięcie jej niczego nie psuje.
- Nowy obcy adres (obraz, font, skrypt, `fetch` z przeglądarki) trzeba dodać do CSP.
- `worker-src 'self'` obejmuje worker PDF.js i [service worker](#service-worker).
- Strona `/bez-sieci` jest zapisana na urządzeniu razem ze swoim nagłówkiem, więc jej `nonce` się powtarza. Nie wolno na nią wstawić niczego od użytkownika.
- Zod sprawdza w przeglądarce, czy może użyć `new Function`, i CSP zgłasza to jako naruszenie. Wyłącza to `src/instrumentation-client.ts` (`jitless`).
- `upgrade-insecure-requests` jest tylko przy HTTPS, bo Safari podnosiłby też `http://localhost`.

Zdjęcia przepisów pokazuje zwykły `<img>`: są tylko dla zalogowanych, więc optymalizator Next.js i tak by ich nie pobrał.

`tests/e2e/security-headers.spec.ts` otwiera główne ekrany i nie dopuszcza żadnego naruszenia. Sprawdza też zdjęcie paragonu, eksport danych, worker PDF, manifest, nagłówki tras i HSTS.

### Trasy i limity samego Next.js

- **`/_next/image` jest wyłączone** (`images.unoptimized` w `next.config.ts`) i odpowiada `404`. Aplikacja nie używa `next/image`, a ten punkt domyślnie przetwarza obrazy dla każdego, bez logowania, i wracał w ogłoszeniach o lukach. Ikony i manifest z niego nie korzystają: rysuje je `ImageResponse`. Jeśli kiedyś użyjesz `next/image`, obrazy pójdą bez zmniejszania. Zanim włączysz optymalizator, przeczytaj ogłoszenia o lukach.
- **`HEAD`:** trasa z samym `GET` odpowiada też na `HEAD`: Next uruchamia `GET` i wysyła same nagłówki, więc praca i limity są takie same. Kanał ICS ma `HEAD` wpisany wprost. Żadna trasa nie wysyła odpowiedzi strumieniem bez końca. Gdy taka powstanie, dodaj jej własny `HEAD` bez treści.
- **Nagłówki żądania** mogą mieć razem 16 KB. To limit Node, którego Next nie zmienia. Większe dostają `431`, zanim ruszy kod aplikacji.

Pilnuje tego `tests/e2e/security-headers.spec.ts`.

## Motyw

Jasny, ciemny albo jak w systemie. Kolory i zasady: DESIGN.md, „Motyw ciemny”.

- **Kolory.** Tokeny w `src/app/globals.css` to `light-dark(dzień, noc)`, a wybiera `color-scheme` na `<html>`. Budowanie (Lightning CSS) zamienia `light-dark()` na zmienne i `prefers-color-scheme`, więc działa też na iPhone'ach starszych niż iOS 17.5. Zmiana systemu działa na żywo, bez skryptu.
- **Wybór** jest w ciasteczku `life-os-motyw` (`light` albo `dark`, brak = system; `src/lib/theme.ts`). Należy do urządzenia, nie do konta, więc nie ma go w bazie ani w eksporcie i zostaje po wylogowaniu. Główny układ czyta je i daje `<html data-theme>` oraz `theme-color`: pierwszy HTML ma już właściwy motyw, bez skryptu w nagłówku i bez zmian w CSP.
- **Zmiana** (`ThemeChoice` na `/konto`): najpierw `data-theme` w otwartej stronie, potem Server Action `chooseThemeAction` ustawia ciasteczko i Next rysuje stronę z nowym `theme-color`. Gdy zapis się nie uda, motyw wraca. Bez JavaScriptu ten sam formularz ma przycisk. Ciasteczko ustawia serwer, bo Safari skraca życie ciasteczek ze skryptu do 7 dni. `src/proxy.ts` odnawia jego 400 dni przy każdej otwartej stronie, tylko dla `GET`.
- **Inne karty** dostają motyw z następnym ekranem (`ThemeSync` w ramie).
- **Strona bez sieci** jest jedna dla wszystkich i zapisana bez ciasteczek. `ThemeSync` odkłada wybór w cache'u `life-os-motyw`, a `sw.js` wstawia go do HTML dopiero przy oddawaniu strony (`inTheme`): `data-theme` i jeden `theme-color`. Zapisana kopia się nie zmienia.
- **`global-error.tsx`** rysuje własny dokument w przeglądarce, więc czyta ciasteczko sam. Dlatego nie jest `httpOnly`.

Testy: `tests/unit/theme-colors.test.ts` (żadnego koloru poza tokenami, każdy ma wartość na noc), `tests/unit/theme.test.ts` (ciasteczko), `tests/e2e/theme.spec.ts` (wybór, pierwszy HTML, system na żywo, bez JavaScriptu, bez sieci, kontrast). Kontrast liczy `tests/e2e/contrast.ts` z kolorów, które naprawdę są na ekranie, w czterech stanach: spoczynek, najechanie, fokus, niedostępny. Nowy ekran dopisz w `theme.spec.ts` do listy `screens`.

Ograniczenia: strona błędu samego serwera Next (`_global-error`) nie zna wyboru. Pomiar nie widzi kontrolek rysowanych przez przeglądarkę (pole wyboru, kalendarz w polu daty).

## Dolny pasek na telefonie

Poniżej `60rem` `AppShell` pokazuje dolny pasek (`src/app/app-shell.tsx`, `shell-tabbar.tsx`, `shell-menu.tsx`): cztery linki, „Dodaj” pośrodku i „Więcej” (natywne `<details>`). Pasek stoi w dokumencie po treści, tak jak na ekranie. Linki i „Więcej” działają bez JavaScriptu.

- **Dwie zmienne CSS** na `:root` (`globals.css`) mówią, co zajmuje dół ekranu. `--dock` to pasek razem z bezpiecznym obszarem iPhone'a, a gdy paska nie ma, sam bezpieczny obszar. `--float` to rzeczy pływające nad paskiem: stan zapisu listy zakupów i własny pasek zapisu przeglądów. Dolny odstęp strony, `scroll-padding-bottom` i pozycje przyklejonych rzeczy liczą się z nich. Nowy element u dołu ustaw przez `bottom: calc(1rem + var(--dock))`, a gdy pływa nad treścią, dopisz jego wysokość do `--float`.
- **Góra tak samo:** `--head` to wysokość górnego paska, a na szerokim ekranie zero. Liczy się z niej `scroll-padding-top`, więc kotwica i pole z fokusem nie chowają się pod paskiem. Nie dodawaj wysokości paska do `scroll-margin` elementu: obie wartości się sumują.
- **„Dodaj” w pasku** (`TabbarAdd`) otwiera formularz modułu. Formularz sam się zgłasza przez `useModuleAdd` (`src/app/_capture/module-add.ts`), póki jest na stronie: podaje nazwę dla czytnika i funkcję otwarcia, a osobna strona adres (`ModuleAddLink`). Gdy nikt się nie zgłosił, także w przyszłym miesiącu, bez gospodarstwa i przed uruchomieniem JavaScriptu, „Dodaj” otwiera „Dodaj cokolwiek”. Nowy moduł z formularzem dodawania zgłasza go tak samo, a jego przycisk w nagłówku trafia do reguły `scripting: enabled` w `globals.css`: na telefonie widać go tylko bez JavaScriptu.
- **Kiedy paska nie ma.** Jedna reguła: ekran z własnym paskiem zapisu u dołu pokazuje go zamiast nawigacji, a „Dodaj” przechodzi do górnego paska. Dziś to `.recipe-form-actions`, `.cookbook-save-actions`, `.pantry-review-bar` i `.review-bar`. Przegląd zapasów ukrywa pasek także bez zmian, żeby dół ekranu nie skakał po pierwszej poprawce. Z takiego ekranu wychodzi się linkiem powrotu, „Anuluj” albo logo. Plan w Budżecie to zakładka, nie osobny ekran, więc pasek zostaje, a nad nim jest tylko podsumowanie planu.
- **Arkusze** zakrywają pasek (`z-index` paska to 15, tego, co nad nim pływa, 20, arkuszy od 30). Otwarte „Więcej” podnosi pasek na 26.
- **Klawiatura ekranowa.** Safari i Chrome kładą ją na stronie, więc pasek zostaje pod nią. Przeglądarka, która zmniejsza stronę, podniosłaby pasek nad klawiaturę. Wtedy `shell-tabbar.tsx` go ukrywa: fokus jest w polu tekstowym, a widoczna wysokość spadła o ponad 150 px. Sam fokus nie wystarcza, bo Android może schować klawiaturę i zostawić fokus.
- **Każda strona z ramą** eksportuje `viewport = { viewportFit: "cover" }`. Bez tego `env(safe-area-inset-*)` jest zerem.

Pilnuje tego `tests/e2e/bottom-bar.spec.ts`: nową stronę z ramą dopisz tam do listy ekranów.

## Strony błędów

Wspólny ekran to `src/app/_errors/error-screen.tsx` (bez hooków i danych). Używają go:

- `src/app/not-found.tsx`: nieznany adres i każde `notFound()`. Status zostaje 404. Działa bez JavaScriptu.
- `src/app/error.tsx`: błąd strony, np. niedostępna baza. Status 500. „Spróbuj ponownie” wywołuje `retry()` z Next, czyli pobiera i rysuje stronę jeszcze raz bez przeładowania.
- `src/app/global-error.tsx`: błąd głównego układu. Ma własne `<html>`, `<body>` i style.

Na ekranie jest tylko `digest`, czyli kod błędu. Ten sam kod stoi przy pełnym błędzie w logu serwera.

Ograniczenia Next.js 16.5:

- Ekrany `error` i `global-error` rysuje dopiero przeglądarka. Bez JavaScriptu odpowiedź 500 jest pustą stroną.
- Gdy zawiedzie sam serwer Next, zanim zacznie rysować aplikację, pokazuje własną stronę po angielsku (`_global-error`, tworzona przy budowaniu). `global-error.tsx` jej nie zastępuje.

Testy: `tests/e2e/errors.spec.ts` odcina bazę jednemu serwerowi (przekaźnik TCP z `tests/e2e/extra-server.ts`) i sprawdza powrót po „Spróbuj ponownie”. `tests/unit/error-screens.test.tsx` sprawdza treść obu ekranów.

## Wydatek za zakupy z listy

„Zapisz wydatek” na liście zakupów (`settleShoppingExpenseAction` w `src/modules/kitchen/settlement-action.ts`, serwis `shopping-settlement.ts`, czysta logika `settlement.ts`) w jednej transakcji zapisuje wydatek i łączy z nim wybrane kupione pozycje (`shopping_list_items.expense_id`). Opis dla domowników: [zakupy-i-zapasy.md](zakupy-i-zapasy.md#wydatek-za-zakupy).

1. Formularz to `ExpenseForm` z innymi propsami (`actionState`, `children` z polami `item`, `blocked`, `onSaved`). Stan akcji trzyma `ShoppingList`, więc odpowiedź widać też nad listą, gdy arkusz jest zamknięty albo zniknął (strona bez JavaScriptu wraca z zamkniętym arkuszem). Odpowiedź sprzed zamontowania formularza nie jest w nim pokazywana. Pola wydatku sprawdza to samo `parseExpenseForm` co „Dodaj wydatek” (`src/modules/budget/expense-input.ts`).
2. Pole `item` to `id@checkedAt`: identyfikator i chwila odhaczenia. Odhaczenie z powrotem i ponowne to nowy zakup tej samej pozycji, więc stary paragon do niego nie pasuje. Najwyżej 500 pozycji (`settlementMaxItems`), z osobnym komunikatem.
3. Członkostwo i blokada listy (`lockShoppingList`), więc równoległy zapis, czyszczenie i ponowienie czekają.
4. Ponowienie: `household_purchase_expense_id(gospodarstwo, klucz)` szuka wydatku, który ten sam domownik zapisał z tym kluczem (`journal_entries`, do których rola aplikacji nie ma dostępu, stąd `SECURITY DEFINER`). Jest: odpowiedź `record_household_expense` (`saved` albo `conflict` przy innej treści) i nic więcej się nie zmienia, także gdy ponowienie wybrało inne pozycje.
5. Wybrane pozycje (`FOR UPDATE`): każda musi być na liście tego gospodarstwa, kupiona w tej samej chwili co w arkuszu i bez nieanulowanego wydatku. Inaczej `items_changed` z listą zmian i nic nie jest zapisywane.
6. `record_household_expense` bez zmian: pula, cele, płatnik i idempotencja jak w Budżecie. Odpowiedź inna niż `saved` zostawia pozycje bez zmian.
7. Identyfikator wydatku z tej samej funkcji co w kroku 4 i `UPDATE ... RETURNING` pozycji (także tych z anulowanym wydatkiem). Liczba się nie zgadza (błąd programu): wyjątek wycofuje też wydatek.

**Z paragonu.** Ten sam zapis obsługuje arkusz „Z paragonu” (opis odczytu niżej, w [Odczyt z pozycjami w Zakupach](#odczyt-z-pozycjami-w-zakupach)). `settleShoppingExpense` dostaje drugi argument `{ toBuy, added }` zamiast osobnej ścieżki, więc idempotencja, blokada listy i konflikty są te same:

- Pole `buy` to `id@updatedAt`: pozycja do kupienia do odhaczenia. Znacznik wersji to `updated_at`, bo zmienia go każda zmiana pozycji (edycja, dopisanie ilości, odhaczenie, rozliczenie). Porównanie jest w JavaScripcie, jak `checkedAt`: baza trzyma mikrosekundy, a formularz milisekundy.
- Pola `add` (indeks linii), `addName.N`, `addQuantity.N`, `addUnit.N`: linie spoza listy do dopisania. Nazwa przychodzi z przeglądarki (domownik może ją poprawić), więc `parseReceiptSelection` i serwis sprawdzają ją jak każdą nazwę listy (`shoppingItemInputSchema`, do 120 znaków). Pusta nazwa zaznaczonej linii ma własny komunikat.
- Kolejność w transakcji: członkostwo, blokada listy, ponowienie (wtedy nic więcej: bez odhaczenia i bez drugiego dopisania), odczyt obu zbiorów `FOR UPDATE`, konflikty, `record_household_expense`, a dopiero po `saved`: powiązanie kupionych, odhaczenie (`checked`, `checked_at`, `expense_id` jednym `UPDATE`) i `INSERT` dopisanych jako kupione z `expense_id` i działem z `guessAisle`. Każda odpowiedź inna niż `saved` zatwierdza transakcję bez zmian na liście.
- Konflikty pozycji do kupienia: usunięta (`removed`), odhaczona przez kogoś (`ticked`), zmieniona (`changed`). Łączny limit 500 obejmuje kupione, odhaczane i dopisywane.
- Rola aplikacji ma `INSERT` na całej tabeli i `UPDATE` kolumn `checked`, `checked_at`, `expense_id`, `updated_at`, więc migracja nie jest potrzebna. Testy integracyjne zapisują przez rolę aplikacji.
- **Ilość z paragonu** (migracja `0024`). Przy zaznaczonej dopasowanej pozycji (`toTick`, `onReceipt`) z ilością w linii arkusz wysyła `boughtName.ID` (nazwa pozycji, jaką pokazał), `boughtQuantity.ID` i `boughtUnit.ID`. `parseReceiptQuantities` czyta je tylko dla identyfikatorów z `item` i `buy` tego samego formularza, nigdy przez przeglądanie pól. Ilość pochodzi z modelu, więc to dane niezaufane: serwer sprawdza tylko granice (`receiptBoughtSchema`: schemat ilości listy, czyli dodatnia, najwyżej 9 999 999,999 i trzy miejsca po przecinku; jednostka z `receiptLineUnits`; jednostka bez ilości odrzucona). Zła wartość odrzuca cały formularz komunikatem, a serwis rzuca wyjątek przed zapisem (także ilość dla pozycji spoza wyboru albo powtórzona). Kupiona pozycja jest wersjonowana `checked_at`, którego zmiana nazwy nie rusza, więc `settlementConflict` porównuje jeszcze `itemNameKey` nazwy z formularza z nazwą zablokowanego wiersza: inny produkt to `changed` i nic się nie zapisuje (ręczne potwierdzenie wysyła już nową nazwę). Po `saved` każdy wiersz dostaje swoją wartość osobnym `UPDATE` z `updated_at = now()`, warunkiem `expense_id` = nowy wydatek i kontrolą liczby wierszy. Interfejs wysyła najwyżej 150 takich wierszy (limit linii paragonu); serwer przyjmuje je w ramach limitu 500 pozycji wyboru (`settlementMaxItems`). Ponowienie nic nie zmienia.
- Kolumna `quantity` zostaje, jak była na liście. Dopisane spoza listy dostają tę samą ilość także w `bought_*` (jednostka spoza `receiptLineUnits` nie trafia tam), więc arkusz przeniesienia pokazuje przy nich „z paragonu”.
- `setShoppingItemChecked(false)` zeruje `bought_quantity` i `bought_unit` razem z `expense_id` i `transferred_at`. CHECK `shopping_item_bought_checked` pilnuje tego w bazie. `updateShoppingItem` zeruje je przy zmianie nazwy na inny produkt (inny `itemNameKey`), a dział, ilość na liście i pisownia ich nie ruszają.
- „Przenieś do zapasów” bierze podpowiedź z `transferSuggestion` (`src/modules/kitchen/transfer-suggestion.ts`, raz na pozycję w renderze): paragon, potem lista, potem 1. Inna jednostka paragonu: ilość i jednostka z paragonu, dopisek z obiema, bez przeliczania. Paragon bez jednostki przy liście z jednostką: ilość i jednostka z listy, dopisek „na liście 1 l · z paragonu 2 (bez jednostki)”; bez jednostki na obu: ilość z paragonu. `formatQuantity` pokazuje g, kg, ml i l do trzech miejsc (jak `numeric(10,3)`), resztę do dwóch z ułamkami, więc przepisy wyglądają jak dawniej (`roundQuantity` i tak zaokrągla je do 0,01).
- **Nieaktualna podpowiedź.** Arkusz przeniesienia wysyła przy każdej pozycji `ver_ID` = `updated_at`, które widział. `transferShoppingToPantry` po rozpoznaniu ponowienia (`claimPantryOperation`) porównuje je pod blokadą listy z wierszem; inne `updated_at` to `PantryTransferStaleError`, rzucony w transakcji, więc zajęty klucz wraca i ten sam formularz można wysłać po odświeżeniu. Akcja odpowiada błędem z listą zmienionych (`stale`), odświeża `/zakupy`, a arkusz zapomina wpisane wartości tylko tych pozycji. Wersją jest `updated_at`, a nie porównanie `bought_*`, bo podpowiedź zależy też od nazwy i ilości na liście, a każda z tych zmian (i zapis ilości z paragonu) podbija `updated_at`. Koszt: zapis samego wydatku dla tej pozycji też odmawia przeniesienia, co kończy się jednym dodatkowym kliknięciem. Pole `version` jest opcjonalne w schemacie dla wywołań bez arkusza.
- Arkusz trzyma tylko mapę linia → identyfikator pozycji z odciskiem pozycji z tego samego odczytu bazy (`readAs`: nazwa, stan i wersja; do modelu nie trafia). Grupy liczy z aktualnej listy (`receiptGroups` w `src/modules/kitchen/receipt/groups.ts`), więc po konflikcie same się przestawiają, bez drugiego płatnego odczytu. Linia, której pozycji już nie ma, staje się linią spoza listy. Po odczycie arkusz wywołuje `router.refresh()`, bo otwarty arkusz wstrzymuje samoczynne odświeżanie listy.
- Pozycja zmieniona od odczytu (inna nazwa, kupiona ponownie, edytowana, odhaczona z powrotem) ma dopisek „zmieniona od odczytu, sprawdź” i nie jest zaznaczona. Formularz wysyła wtedy wersję z odczytu, nie aktualną, więc zaznaczona ręcznie daje `items_changed`, gdy wersja się zmieniła. Kupiona pozycja z samą zmianą nazwy ma tę samą wersję (`checkedAt` nie zmienia się przy edycji), więc ręczne zaznaczenie jest tu potwierdzeniem i zapis przechodzi. Wyjątek: pozycja do kupienia przy odczycie, odhaczona od tamtej pory pod tą samą nazwą, zostaje dopasowana z aktualnym `checkedAt`, bo paragon dowodzi właśnie tego zakupu (tak kończy się też odmowa zapisu po odhaczeniu przez kogoś innego).
- Wybory domownika są zapisane po identyfikatorze pozycji (`item:ID`) albo po miejscu linii (`line:N`), a pole formularza (`buy` czy `item`) wynika z grupy przy renderowaniu. Odznaczenie zostaje, gdy pozycja przechodzi między grupami po odświeżeniu.
- Linia bez dopasowania z tym samym kluczem nazwy (`itemNameKey`) co niedopasowana pozycja do kupienia jest dopasowana do niej, więc „Dopisz: Chleb” nie tworzy drugiego chleba.
- Odczyt bez linii, sama suma albo za długa lista: zwykły arkusz bez zaznaczeń (kupione mogą być z kilku sklepów), wybór zostaje po zamknięciu. Ręczne „Zapisz wydatek” bez paragonu i „Ze zdjęcia” (pięć pól) zostawiają zaznaczenie jak dotąd.

Dlaczego osobna funkcja do identyfikatora, a nie nowa wersja `record_household_expense`: funkcja zwraca kod wyniku, z którego korzystają Budżet i Pulpit, a jej skróty żądań są zapisane w dzienniku. Odczyt po kluczu idempotencji daje ten sam identyfikator za pierwszym razem i przy ponowieniu, bez zmiany sygnatury.

Odhaczenie z powrotem (`setShoppingItemChecked(false)`) zeruje `expense_id` razem z `transferred_at`. Wydatek zostaje w budżecie, a lista mówi o tym domownikowi.

**Anulowany wydatek.** Anulowanie zostawia wiersz `expenses` (to wpis `cancellation` w dzienniku), więc powiązanie zostaje. Moduł kuchni nie czyta tabel budżetu: dopiski i stan anulowania daje `readExpenseLabels` z `src/modules/budget/expenses.ts` (funkcja `read_household_expense_labels`, `SECURITY DEFINER`, tylko dla członków). Pozycja z anulowanym wydatkiem liczy się jako nierozliczona (`isSettled` w `shopping.ts`), a nowy zapis nadpisuje jej powiązanie. Anulowanie jest ostateczne, więc odczyt pod blokadą listy nie zdezaktualizuje się przed `UPDATE`. Zwrot niczego nie zmienia, a dopisek pokazuje kwotę zakupu.

**Czyszczenie.** Formularz potwierdzenia wysyła wyświetlone kupione pozycje (`shown`: `id:1` rozliczona, `id:0` nie). `clearCheckedItems` pod blokadą listy porównuje je z kupionymi teraz. Przy różnicy nic nie usuwa i odpowiada `stale`, a lista otwiera potwierdzenie z aktualną liczbą (`<details open>`, także bez JavaScriptu).

**Testy współbieżności** (`tests/integration/shopping-settlement.test.ts`, `whileLocked`): osobna transakcja trzyma blokadę listy albo wiersza, test czeka, aż `pg_blocking_pids` pokaże czekające operacje, potem zmienia dane i zatwierdza. Pokryte są: rozliczenie kontra odhaczenie z powrotem, usunięcie i ponowne odhaczenie, czyszczenie w obu kolejnościach, dwa rozliczenia różnych pozycji (czekają tylko na blokadę listy) i podwójne wysłanie. Z paragonu: odhaczenie, edycja i usunięcie pozycji do kupienia, gdy zapis czeka, oraz dwóch domowników z tą samą pozycją (jeden `saved`, drugi `items_changed` z `ticked`).

**Reset formularza.** React po każdej akcji formularza (także zakończonej błędem) wywołuje `form.reset()`. Kontrolowany `select` pokazuje wtedy pierwszą opcję, a React nadal trzyma wybraną wartość, więc ponowny zapis wysłałby inne dane albo zatrzymałby go pusty płatnik. `ExpenseForm` przywraca po każdej odpowiedzi pola z `data-controlled` (selecty i zaznaczenia pozycji).

## Historia cen

Kod: `src/modules/kitchen/prices/`, ekrany `src/app/zakupy/ceny/` i `src/app/_prices/`. Opis dla domowników: [zakupy-i-zapasy.md](zakupy-i-zapasy.md#ceny).

**Zapis.** Arkusz „Z paragonu” wysyła wszystkie linie z pewną ceną jednym polem `priceLines` (JSON, `receiptPriceLines` w `receipt/groups.ts`), sprzedawcę w `priceSeller` i pole wyboru `priceAll`. `parseReceiptPrices` sprawdza je ponownie, bo przechodzą przez przeglądarkę. `settleShoppingExpense` zapisuje ceny w swojej transakcji, już po rozpoznaniu ponowienia, więc nie powstają drugi raz.

**Linia bez ceny w historii.** `priceMinor` w odpowiedzi `/zakupy/paragon` jest `null`, gdy paragon nie jest w złotych (`pricesInZloty`), kwoty nie odczytano albo model mimo promptu wypisał rabat lub zwrot jako linię (`priceUnsure`). Prompt się nie zmienił: już wcześniej kazał podać cenę po rabacie, a wielkość opakowania jest w nazwie z paragonu.

**Co jest liczone przy odczycie, a co zapisane.** W bazie jest to, co na paragonie: nazwa, ilość, jednostka i kwota linii. Reszta powstaje przy odczycie, więc poprawka reguł działa też wstecz:

- `package.ts`: wielkość opakowania z nazwy i cena za kg, l albo sztukę. Dwie wielkości w nazwie, brak ilości albo „6x1,5L” z ilością 6 to brak pewności, czyli `null`.
- `stats.ts`: jedna podstawa (kg, l, szt.) na produkt, mediana, zakres, najtańszy sklep, trend i szacunek dla listy. „1 szt.” z kasy jest sztuką tylko wtedy, gdy żadna linia produktu nie ma wielkości.
- `shops.ts`: sklep z opisu wydatku, potem ze sprzedawcy, na końcu poprawki gospodarstwa. Lista sieci jest w tym pliku.
- Dzień i anulowanie pochodzą z wydatku (`readPurchases` w module Budżetu), więc nie mogą się rozjechać z cenami.

**Produkty.** Cena wskazuje klucz nazwy (`productKey`: nazwa bez opakowania przez `matchKey`), a klucz wskazuje produkt. Połączenie i rozłączenie przenoszą klucze, nigdy ceny. Klucz jest zapisany w bazie, więc zmiana `matchKey` albo `withoutPackage` wymaga migracji `price_product_names` i `price_entries`. Zmiany nazw idą pod blokadą `kitchen-prices`, zawsze po blokadzie listy.

**Lista zakupów.** `readListPrices` czyta równolegle z listą, ma limit 1 s na zapytanie, a błąd oznacza listę bez cen. Ceny idą osobnym propem `prices`, nie w `items`, bo `items` zapisuje się na urządzeniu ([Prywatność](#prywatność)).

**Testy.** `tests/unit/prices.test.ts` ma wymyślone układy paragonów, `tests/integration/prices.test.ts` zapis, dostęp i poprawki, `tests/e2e/prices.spec.ts` całą drogę z atrapą dostawcy.

## Odhaczenia bez sieci

Odhaczanie i dopisywanie na `/zakupy` idzie zawsze przez kolejkę na urządzeniu, także z siecią. Kod: `src/modules/kitchen/changes/` (bez Reacta) i `src/app/_shopping/use-shopping-sync.ts`. Opis dla domowników: [zakupy-i-zapasy.md](zakupy-i-zapasy.md#bez-zasięgu).

### Kolejka (`queue.ts`)

- **`localStorage`, nie IndexedDB.** Zapis jest synchroniczny: odhaczenie jest na dysku, zanim skończy się dotknięcie, także gdy karta zaraz się zamknie. Pierwszy render po otwarciu strony już je pokazuje, a inne karty dostają zdarzenie `storage`. Danych jest mało. [Service worker](#service-worker) nie czyta `localStorage`, ale nie musi: iPhone nie ma Background Sync, więc wysyła zawsze otwarta strona. Zablokowany albo pełny magazyn: kolejka działa w pamięci karty.
- Klucz: `life-os:zakupy:1:<konto>:<gospodarstwo>:check:<pozycja>`. Osobny klucz na pozycję sprawia, że dwie karty nie nadpisują sobie zmian. Liczy się ostatni wybór. Cofnięcie zmiany, która nigdy nie wyszła z urządzenia, usuwa ją z kolejki.
- Rodzaj zmiany (`kind`: `check` albo `add`) jest w kluczu i w treści.
- Kolejka czyta tylko klucze swojego konta i gospodarstwa. Do tego żądanie niesie `userId`, a serwer porównuje go z sesją (`409 other_account`), bo strona może być starsza niż sesja. „Wyloguj” ostrzega i czyści klucze konta.

### Wysyłka (`sender.ts`)

- `POST /zakupy/zmiany`: `{ householdId, userId, changes }`, do 50 zmian i 60 kB. Route Handler, bo identyfikatory Server Actions zmieniają się między wdrożeniami, a kolejka może je przeżyć. Kształt żądania zmieniaj tylko przez dodawanie: z serwerem rozmawiają też karty i zapisane strony ze starszych wdrożeń.
- Kiedy: po każdym odhaczeniu, otwarciu listy, `online`, `pageshow`, powrocie do karty, po udanym sprawdzeniu połączenia i z przerwami 2, 5, 10, 20, 40, 60 s. `navigator.onLine` nie decyduje o wysyłce.
- Dwie karty: Web Locks z nazwą konta i gospodarstwa. Karta po wejściu w blokadę czyta kolejkę jeszcze raz. Bez Web Locks (HTTP w sieci domowej) mogą wysłać to samo, co serwer znosi.

| Odpowiedź | Kolejka |
| --- | --- |
| brak odpowiedzi, nie-JSON (strona logowania Wi-Fi), 5xx, 408, 429 | zostaje, ponawia z przerwą |
| 401 | zostaje, prośba o zalogowanie (`/logowanie?powrot=/zakupy…`), bez ponawiania |
| 409 `other_account` | zostaje dla swojego konta, bez ponawiania |
| 403 `no_access` | usunięta, z komunikatem |
| inne 4xx | zostaje, bez ponawiania w kółko; próba po odświeżeniu strony albo kolejnym odhaczeniu |
| 200 | wynik dla każdej zmiany: `saved`, `conflict` z powodem, `invalid` |

### Konflikty i ponowienia (`decide.ts`, `service.ts`)

Paczka to jedna transakcja: członkostwo, blokada listy (`lockShoppingList`), potem po kolei każda zmiana: klucz, wiersz `FOR UPDATE`, decyzja, zapis. Zmiana niesie pozycję, jaką widziała osoba: nazwę, `updated_at`, wydatek i znak przeniesienia do zapasów.

1. Pozycji nie ma: `removed`. Pozycja innego gospodarstwa wygląda tak samo.
2. Jest już w wybranym stanie: `saved` bez zapisu.
3. Inny `itemNameKey`: `renamed`.
4. Cofnięcie, a wydatek albo przeniesienie pojawiło się po tym, co widziała osoba: `settled`, `transferred`. Znaki, które widziała, może skasować jak dotąd.
5. W innym wypadku zapis.

**Klucze zapisanych zmian.** Każda zapisana zmiana zostawia w tej samej transakcji wiersz w `shopping_list_changes` (gospodarstwo i `id` zmiany, pozycja, autor). Zmiana, której klucz już jest, niczego nie zapisuje: serwer oddaje tylko obecny stan pozycji. Dlatego ponowione „mleko 2 l” nie dodaje się drugi raz, a ponowione odhaczenie nie cofa tego, co ktoś zrobił później. Blokada listy ustawia równoległe powtórki w kolejce. Klucz jest unikalny w obrębie gospodarstwa, więc obcy klucz niczego nie zdradza ani nie blokuje.

- Klucze żyją 90 dni (`changeKeyDays`, ta sama liczba w polityce RLS). Starsze kasuje następny zapis w tym gospodarstwie, a młodszych baza nie da skasować.
- Telefon dodaje `resent`, gdy wcześniejsze żądanie mogło wyjść z urządzenia i nie dostało odpowiedzi. Znacznik zapisuje się przed żądaniem, więc działa też po zamknięciu karty w trakcie. Zmiana z `resent`, bez klucza i starsza niż 89 dni (`at`) dostaje `expired`: nie wiadomo już, czy się zapisała.

### Dopisywanie (`add`)

- „mleko 2 l” to zmiana `add` z nazwą, ilością i jednostką, po jednej na pozycję. Kształt sprawdza ten sam kod co formularz (`parseShoppingTextForm`). Zapis idzie przez `mergeShoppingItemsInTx`, jak z formularza. Zbyt duża suma: `quantity`, bez zapisu.
- Klucz w `localStorage`: `…:add:<id zmiany>`. Karta sprzed wdrożenia pomija te wpisy i dalej wysyła swoje odhaczenia.
- **Kolejność.** `at` rośnie z każdą zmianą, także przy cofniętym zegarze i wklejonej liście. Serwer stosuje zmiany w tej kolejności, a `overlayChanges` odtwarza je na ekranie tymi samymi regułami (`mergeTargets`), więc lista bez sieci wygląda tak, jak będzie wyglądać po wysłaniu. Dopisane przed odhaczeniem sumuje się z pozycją, dopisane po nim to nowa pozycja.
- **Odhaczenie dopisanej pozycji** nazywa ją przez `id` jej `add`. Serwer znajduje wiersz po kluczu, także w późniejszym żądaniu. Gdy telefon pozna wiersz, przepisuje czekające odhaczenie na niego (`renameItem`).
- **Usunięcie przed wysłaniem.** Zmiana, która nie wyszła z telefonu, znika z kolejki. Gdy mogła się zapisać, idzie jeszcze raz z `removed`: serwer usuwa pozycję albo odejmuje dodaną ilość (`decideUndo`). Pozycja zmieniona od tego czasu zostaje, z komunikatem `changed`. Klucz zostaje też wtedy, gdy nic się nie zapisało, więc spóźnione pierwsze żądanie nic nie doda.
- Odpowiedź niesie cały wiersz (`row`), żeby pozycja nie zniknęła z listy do czasu następnych danych strony.
- Bez JavaScriptu i na Pulpicie formularz woła `addShoppingTextAction`. Na Pulpicie bez sieci zostaje błąd i wpisany tekst.

### Lista

- `overlayChanges` nakłada kolejkę na dane z serwera przy każdym renderze, więc odświeżenie nie cofa odhaczenia. Wiersz z odpowiedzi serwera przykrywa starsze dane strony, dopóki nie przyjdą nowsze (`knownItems`). Leży w `localStorage` obok kolejki (`…:zapisane:<pozycja>`, najwyżej 30 s), a nie w pamięci: przeładowywana strona może jeszcze odebrać odpowiedź i opróżnić kolejkę, gdy nowa ma już dane sprzed zapisu.
- `AutoRefresh` (Zakupy, Zapasy, Jadłospis) najpierw pyta `/zdrowie/proces`. `router.refresh()` bez sieci przechodzi w zwykłe ładowanie strony, a to zastąpiłoby listę stroną błędu przeglądarki.
- `useOnlineAction` zamienia brak sieci w Server Action na błąd formularza. Samo `useActionState` wyrzuca wtedy całą stronę. Bez JavaScriptu formularz wysyła akcję jak dotąd.
- Bez JavaScriptu wiersz jest formularzem z `setShoppingItemCheckedAction`.

Testy: `tests/unit/shopping-changes.test.ts`, `tests/integration/shopping-changes.test.ts`, `tests/e2e/shopping-offline.spec.ts`.

## Service worker

Ostatnio otwarta lista zakupów otwiera się bez sieci, a inne adresy mówią „Bez połączenia”. Kod: `public/sw.js` (ręcznie pisany, bez budowania), `src/app/_offline/` i strona `src/app/bez-sieci/`. Opis dla domowników: [zakupy-i-zapasy.md](zakupy-i-zapasy.md#bez-zasięgu).

### Jak to działa

1. Każda strona z ramą aplikacji rejestruje `/sw.js` (`OfflineSetup` w `AppShell`). Pierwszy raz dopiero po 2 s na jednej stronie, potem od razu. Przy instalacji worker zapisuje jedną stronę, `/bez-sieci`, z jej plikami `_next/static` i fontami.
2. Otwarta lista zapisuje swoje dane na urządzeniu (`useSavedList`) po każdej zmianie danych z serwera.
3. Bez sieci worker oddaje `/bez-sieci` pod adresem, o który pytano. Strona patrzy na adres: na `/zakupy` rysuje tę samą `ShoppingList` z zapisanych danych i nakłada na nie kolejkę, gdzie indziej pokazuje komunikat z linkiem do listy.
4. Gdy serwer znowu odpowiada, strona wysyła kolejkę i ładuje prawdziwą stronę. Nie robi tego w trakcie pisania i przy otwartej edycji; wtedy jest przycisk „Odśwież listę”.

Zapisana strona nie woła Server Actions (`useOnlineAction` od razu zwraca błąd połączenia), bo może pochodzić ze starszego wdrożenia. Kolejka idzie do Route Handlera ze stałym adresem.

### Co worker obsługuje

| Żądanie | Zachowanie |
| --- | --- |
| strona (nawigacja `GET`) | zawsze sieć. Brak odpowiedzi: `/bez-sieci` |
| `/zakupy` | jak wyżej, a gdy jest zapisana ta lista, także po 4 s bez odpowiedzi i przy 502–504 z proxy |
| `/_next/static/`, `/fonts/` | plik z zapisanej strony, inaczej sieć bez zapisywania |
| logowanie, zaproszenia, `/api`, `/zdrowie`, kanał ICS, eksport (`untouched`) | nic, worker się nie wtrąca |
| `/przepisy/nowy`, `/przepisy/udostepnij` | z siecią nic, bo żądanie z workera traci `Sec-Fetch-Site: none`, od którego zależy [automatyczne wczytanie linku](#udostępnij--life-os). Gdy telefon wie, że nie ma sieci: `/bez-sieci` |
| `POST`, Server Actions, dane routera (`_rsc`), reszta | nic |

Limit 4 s dotyczy początku odpowiedzi. Strona, która zaczęła się ładować i utknęła, czeka jak bez workera.

### Prywatność

Na urządzeniu są tylko trzy rzeczy (Cache API):

- `life-os-bez-sieci-<czas>`: strona `/bez-sieci` i pliki statyczne. Czas w nazwie zawsze rośnie, także gdy telefon cofnie zegar, bo wyznacza kolejność wersji. Strona jest pobierana bez ciasteczek i nie ma żadnych danych.
- `life-os-motyw`: wybrany motyw, jedno słowo, tylko gdy ktoś go wybrał ([Motyw](#motyw)). Zostaje po wylogowaniu, bo należy do urządzenia.
- `life-os-lista`: jedna, ostatnio otwarta lista jako JSON: konto, nazwa i identyfikator gospodarstwa, czas odczytu i pozycje.

**Dlaczego nie HTML `/zakupy`.** Ma w sobie saldo wspólnej puli, cele, imiona domowników, nazwy wszystkich gospodarstw i dane arkusza wydatku. Zapisana osobno lista tego nie potrzebuje. Z pozycji znika też dopisek wydatku (tytuł i kwota). Dzięki temu przekierowanie na logowanie ani strona błędu nie mogą zastąpić listy: zapisuje ją tylko narysowana lista.

| Zdarzenie | Zapisana lista |
| --- | --- |
| „Wyloguj” | usunięta |
| logowanie na inne konto, nowe konto | usunięta zaraz po zalogowaniu i jeszcze raz przy pierwszej stronie (`keepSavedListOf`) |
| utrata członkostwa | usunięta przy następnej dowolnej stronie z ramą |
| wygasła sesja, nikt inny się nie zalogował | zostaje dla tej samej osoby |
| otwarta lista innego gospodarstwa | zastąpiona |

Ograniczenie: urządzenie bez sieci nie wie o odebraniu członkostwa ani o zdalnym wylogowaniu. Pokazuje ostatnią listę do następnego połączenia.

### CSP

`/bez-sieci` zapisuje się z własnym nagłówkiem, więc jej skrypty mają pasujący `nonce`, a polityka jest taka sama jak na innych stronach. `nonce` powtarza się przy każdym otwarciu bez sieci. Jest to bezpieczne, bo w HTML tej strony nie ma nic od użytkownika. Nazwy pozycji rysuje React z danych.

### Nowe wdrożenie

- Zapisana strona ma komplet plików ze swojego wdrożenia, więc działa niezależnie od tego, co jest teraz na serwerze. Zapisuje się w całości albo wcale: HTML trafia do cache'u ostatni.
- Otwarta lista prosi worker o sprawdzenie strony (`postMessage`). Gdy treść się zmieniła (bez `nonce`), powstaje nowa wersja. Zostaje najwyżej jedna poprzednia, dla karty, która właśnie się z niej otwiera.
- Nowy `sw.js` przejmuje pracę od razu (`skipWaiting`), bo traktuje strony wszystkich wdrożeń tak samo. Plik ma `Cache-Control: no-cache` (`next.config.ts`), a rejestracja `updateViaCache: "none"`.
- Samoczynny powrót na stronę serwera ma rosnące przerwy (30 s, 1 min, 2 min…), więc słaba sieć nie robi pętli przeładowań (`return-to-server.ts`).
- Lista otwarta z urządzenia nie prosi od razu o nowe dane, nawet gdy serwer przed chwilą przyjął zmianę (`start({ fromServer: false })`): serwer właśnie nie odpowiedział w 4 s. Przeładowanie podmieniłoby listę po kolejnych 4 s, razem z wpisywanym tekstem. Wraca po ok. 15 s, gdy serwer odpowiada, albo po wysłaniu kolejki.
- Kształt zapisanej listy (`SavedList`) i kolejki zmieniaj tylko przez dodawanie albo z nową `version`.
- Obraz produkcyjny ma worker, bo Dockerfile kopiuje cały `public/`.

### Wyłącznik

`OFFLINE_WORKER=off` i restart aplikacji, bez budowania. Wyłącza też [powiadomienia](#powiadomienia): serwer przestaje wysyłać, a Konto mówi, że są wyłączone na instancji. `src/proxy.ts` oddaje wtedy pod `/sw.js` plik `public/sw-wylacznik.js`: przeglądarka bierze go za nową wersję, a on usuwa zapisane dane i sam się wyrejestrowuje. Strony przestają też rejestrować worker i sprzątają po nim. Działa na każdym urządzeniu przy następnym otwarciu z siecią. `next dev` zachowuje się tak samo, bo tam pliki zmieniają się pod tą samą nazwą.

Nie usuwaj samego pliku `sw.js`: przeglądarka z zainstalowanym workerem trzymałaby starą wersję.

### Testy i ograniczenia

- Playwright domyślnie blokuje service workery (`serviceWorkers: "block"` w `playwright.config.ts`), więc inne testy nie widzą zapisanych stron. Wyjątek to `tests/e2e/shopping-open-offline.spec.ts`. Słabą sieć, 502 i nowe wdrożenie udaje w nim `httpRelay` z `extra-server.ts`.
- Worker potrzebuje HTTPS (lokalnie wystarcza `localhost`). Bez niego lista działa jak dotąd, tylko nie otwiera się bez sieci.
- iPhone ma osobny magazyn dla Safari i dla ikony na ekranie początkowym: listę trzeba raz otworzyć tam, gdzie będzie używana. Safari kasuje dane stron nieużywanych przez 7 dni; ikona na ekranie początkowym ma własny licznik.
- WebKit gubi wpisy z cache'u, który chwilę wcześniej usunięto i utworzono od nowa pod tą samą nazwą. Dlatego strony usuwają wpis z listą, a nie cały cache.
- **Zakleszczona rejestracja w WebKit** (sprawdzone na silniku z Playwrighta 1.65, także na pustej stronie bez Life OS): gdy stronę opuści się tuż po pierwszym `register()`, może zostać rejestracja bez workera. Każde następne `register()` i `unregister()` wisi wtedy bez błędu, także w nowej karcie, więc nie ma listy bez sieci ani powiadomień. Strona nie umie z tego wyjść, dlatego pierwsza rejestracja czeka 2 s: przed zmianą zdarzało się to w 18 z 200 prób „załóż konto i otwórz listę”, po zmianie w 0 ze 140. Nie rejestruj workera wcześniej.
- Ten sam worker pokazuje [powiadomienia](#powiadomienia).

## Powiadomienia

Opis dla domowników: [gospodarstwo-i-konto.md](gospodarstwo-i-konto.md#powiadomienia), klucz i lista do sprawdzenia na telefonach: [wdrozenie.md](wdrozenie.md#powiadomienia). Kod: `src/modules/notifications/`, `src/app/_notifications/`, trasy `src/app/powiadomienia/`, koniec `public/sw.js`.

### Przepływ

1. `src/instrumentation.ts` uruchamia `scheduler.ts`: co 30 s jedno `deliverDue`.
2. `push_recipients()` mówi, które konta mają przeglądarkę do powiadamiania.
3. Dla każdej osoby źródła (`sources/`) zwracają to, co jest już do wysłania. Kolejka zapisuje wiersz na przeglądarkę i powiadomienie (`push_deliveries`, unikalny klucz).
4. Wiersz jest zajmowany, źródło pytane jeszcze raz, a wiadomość szyfrowana i wysyłana.

### Uprawnienia

Zadanie w tle nie ma roli omijającej RLS. `push_recipients()` zwraca tylko identyfikatory kont i subskrypcji z ważną sesją: ani adresów, ani terminów, ani treści. Resztę (ustawienia, zadania, wydarzenia, kolejkę) czyta i zapisuje `asUser` jako dana osoba. Prywatne dane domownika nie mogą więc trafić do kogoś innego, a członkostwo sprawdza się przy każdej wysyłce.

Kto przypisał zadanie, zapisuje trigger `task_notices` w samym zadaniu. Odbiorca sam odczytuje „przypisane mi przez kogoś innego”, więc nikt nie pisze do cudzej kolejki. Trigger działa też przy starszej wersji aplikacji.

### Co i kiedy

| Rodzaj | Kiedy | Najpóźniej | Cisza nocna |
| --- | --- | --- | --- |
| `digest` | wybrana godzina | 4 godziny później | czeka |
| `task`, `event` | godzina minus wyprzedzenie | godzinę później albo do rozpoczęcia, jeśli to później | nie dotyczy |
| `bill` | 18:00 dzień przed terminem | 12:00 w dniu terminu | czeka |
| `assigned` | minutę po przypisaniu (czas na cofnięcie pomyłki) | dobę później | czeka |
| `review` | wybrany dzień tygodnia i godzina, raz na tydzień (klucz to poniedziałek) | 4 godziny później | czeka |

- **Domyślne wyprzedzenie:** zadanie o czasie, bo godzina mówi, kiedy je zrobić. Wydarzenie 15 minut wcześniej, bo o tej godzinie trzeba już być. `null` w bazie to domyślne, `-1` bez przypomnienia. W serii wydarzeń przypomnienie jest wspólne dla całej serii.
- **Klucz** zawiera chwilę przypomnienia. Przełożone zadanie dostaje nowe, a stare znika, bo źródło już go nie zwraca.
- **`scheduled_at`**: chwila, która minęła, zanim ktoś ją ustawił, nie przypomina. Zadanie zapisane o 15:10 na 15:00 milczy.
- **Do kogo:** wspólne zadanie z osobą do niej, bez osoby do wszystkich. Zadanie kogoś, kto odszedł, trafia do wszystkich. Tak samo opłata: do osoby, która zwykle płaci, a opłata z puli do wszystkich.
- **Czas** liczy `warsawInstant` (`src/lib/warsaw-date.ts`). Godzina, która jesienią wypada dwa razy, to pierwsza z nich, a pominięta wiosną przesuwa się o godzinę.

**Nowe źródło:** wpis w `kinds.ts` (nazwa w ustawieniach), `NoticeSource` czytające jako osoba i wiersz w `sources/index.ts`. Bez migracji, bo ustawienia trzymają listę wyłączonych rodzajów.

### Kolejka

- **Stan jest w bazie.** Po restarcie źródła znajdują to samo, a unikalny klucz nie pozwala zaplanować drugi raz.
- **Dwa procesy:** wiersz zajmuje jeden `UPDATE … WHERE next_attempt_at <= teraz`, który przesuwa `next_attempt_at` o 2 minuty. Drugi proces nie trafia w ten warunek.
- **Tuż przed wysyłką** źródło jest pytane ponownie. Ukończone, przełożone, usunięte i wyciszone kończą jako `dropped`.
- **Dokładnie raz się nie da.** Gdy proces zginie między odpowiedzią usługi push a zapisem `sent`, wiadomość wyjdzie drugi raz. Ma wtedy ten sam `Topic` i `tag`, więc zastępuje pierwszą, zamiast stanąć obok.
- **Błędy:** 404 i 410 usuwają subskrypcję. Reszta to ponowienia po 30 s, 1, 2, 5 i 15 minutach (albo `Retry-After`), do terminu z tabeli.
- **Log** ma tylko rodzaj powiadomienia i kod błędu. Bez tytułów, adresów i osób.

### Urządzenia

- Subskrypcja należy do sesji (`ON DELETE CASCADE`). Wylogowanie, zdalne wylogowanie, reset hasła i usunięcie sesji kończą ją w bazie, a wygasłą sesję pomija `push_recipients()`.
- Przeglądarka pamięta konto, które włączyło powiadomienia (`localStorage`). Każde otwarcie aplikacji potwierdza subskrypcję w bieżącej sesji, więc nowe hasło i ponowne zalogowanie tej samej osoby niczego nie wyłączają. Inne konto na tym urządzeniu od razu wypisuje przeglądarkę.
- Najwyżej 10 przeglądarek na konto. Następna zastępuje najdawniej widzianą.
- Przed włączeniem strona pyta workera, czy zna powiadomienia (`postMessage`). Telefon ze starszym workerem najpierw go aktualizuje.

### Wiadomość

- **Szyfrowanie na `node:crypto`, bez `web-push`.** To dwa krótkie, zamknięte standardy (RFC 8291 i 8292) z oficjalnym przykładem, który sprawdza test. Biblioteka wysyła własnym klientem HTTP, którego nie da się przypiąć do sprawdzonego adresu, i dokłada kilka zależności.
- **Klasyczny Web Push wystarcza na iPhonie** od iOS 16.4. Treść ma kształt Declarative Web Push (`web_push: 8030`), bo nic to nie kosztuje: iOS od 18.4 może ją pokazać także wtedy, gdy worker zniknął albo zawiódł. Pozostałe przeglądarki czytają ten sam JSON w workerze.
- Do treści tylko dodawaj pola: telefon może mieć przez chwilę starszy worker.
- Adres otwiera `/powiadomienia/otworz?cel=…`, które w razie potrzeby najpierw prosi o zalogowanie. `cel` przechodzi przez `safeReturnPath`.
- „Zrobione” idzie do `POST /powiadomienia/zrobione` (to samo pochodzenie, sesja, rozmiar, konto). Powtórzenie nic nie zmienia, a zadanie przełożone na inny dzień zostaje nietknięte (409).

### SSRF

Adres subskrypcji podaje przeglądarka. Serwer wysyła tylko na HTTPS do listy znanych usług (`pushServices` w `send.ts`). `postToPublicAddress` sprawdza potem adres IP, łączy się dokładnie z nim, nie podąża za przekierowaniami, nie czyta odpowiedzi i ma limit 10 s.

### Testy

- `tests/fixtures/push-browser.ts` to osobno napisana strona przeglądarki: odszyfrowuje wiadomość i sprawdza podpis VAPID.
- `LIFE_OS_PUSH_RECEIVER` kieruje wszystkie wysyłki na serwer testowy. Działa tylko na lokalnym adresie HTTP, jak `LIFE_OS_DISABLE_RATE_LIMIT`. Zwykłe serwery Playwright mają pusty klucz, więc nic nie wyjdzie do prawdziwych usług.
- Chromium w testach nie ma usługi push, więc subskrypcja jest podstawiona, a wiadomość trafia do workera przez CDP. Prawdziwe są worker, powiadomienie, szyfrowanie i kolejka. Spec używa pełnego Chromium (`channel: "chromium"`), bo wersja headless shell nie ma powiadomień.
- Bez telefonu i HTTPS nie da się sprawdzić: zgody i dostarczenia przez Google, Apple i Mozillę, iPhone’a, przycisku w prawdziwym powiadomieniu i oszczędzania baterii.

## Dostawca AI

Funkcje AI (odczyt paragonów, import przepisów z książek kucharskich, przepis z linku i „Dodaj cokolwiek”) używają jednego dostawcy skonfigurowanego przez właściciela instancji. Kod jest w `src/modules/ai/`, a każda funkcja ma własny moduł z promptem, schematem odpowiedzi i walidacją (np. `src/modules/budget/receipt/`).

Bez konfiguracji funkcje AI są wyłączone, a aplikacja działa bez nich. CI działa bez kluczy: testy e2e ustawiają zmienne `AI_*` na lokalną atrapę dostawcy (opis w [Atrapa dostawcy w testach e2e](#atrapa-dostawcy-w-testach-e2e)).

### Zmienne

| Zmienna | Znaczenie |
| --- | --- |
| `AI_PROVIDER` | `openrouter`, `openai-compatible` albo `anthropic`. Puste wyłącza funkcje AI. |
| `AI_API_KEY` | Klucz dostawcy. Wymagany dla `openrouter` i `anthropic`, opcjonalny dla `openai-compatible`. |
| `AI_MODEL` | Wymagany dla `openrouter` i `openai-compatible`. Dla `anthropic` domyślnie `claude-haiku-5-5`. Do paragonów potrzebny model z obsługą obrazu. |
| `AI_BASE_URL` | Tylko `openai-compatible`, np. `http://localhost:11434/v1` (Ollama). Adres http(s) bez parametrów, fragmentu i danych logowania. |

Niepełna konfiguracja wyłącza funkcje AI i zostawia w logu serwera jeden wpis z powodem (bez klucza i adresu).

**Przeniesienie ze starszej wersji.** Do PR #44 odczyt paragonów miał własne zmienne. Zmień w `.env` nazwy: `RECEIPT_PROVIDER` → `AI_PROVIDER`, `RECEIPT_MODEL` → `AI_MODEL`, `RECEIPT_API_KEY` → `AI_API_KEY`, `RECEIPT_BASE_URL` → `AI_BASE_URL`. Wartości zostają te same, a `RECEIPT_DAILY_LIMIT` zostaje bez zmian. Stare nazwy nie działają jako zamienniki: gdy są ustawione bez `AI_PROVIDER`, funkcje AI są wyłączone, a log serwera raz o tym przypomina.

### Interfejs

- `readAiConfig`, `aiEnabled`, `aiPdfSupported`, `createAiProvider` (`config.ts`): wybór dostawcy z env.
- `AiProvider.generate(request)` (`provider.ts`): jedno wywołanie modelu. `request` ma `system`, treść użytkownika (`text` i/lub `file`: obraz JPG/PNG/WebP albo PDF), `output` (nazwa i JSON Schema wyniku, structured outputs) oraz parametry funkcji: `timeoutMs`, `maxOutputTokens`, `effort` (tylko Anthropic, bez niego pole nie jest wysyłane) i opcjonalny `signal` do przerwania wywołania. Pusty tekst bez pliku jest odrzucany przed wysłaniem. Zwraca surowy JSON do walidacji przez funkcję i zużycie tokenów, jeśli dostawca je podaje (tylko liczby; w Anthropic wejście razem z tokenami cache promptów). `pdf` mówi, czy dostawca przyjmuje PDF, i jest jedynym źródłem tej informacji (`aiPdfSupported` je czyta).
- Duży `maxOutputTokens` w Anthropic bez streamingu działa tylko dzięki jawnemu `timeoutMs` (SDK bez timeoutu odmawia od ok. 21 tys. tokenów). Adapter zawsze podaje timeout, a import książek zostaje poniżej tego progu (16 000), więc streaming nie jest potrzebny.
- Adaptery: `openai-compatible.ts` (fetch, Chat Completions, `json_schema` strict, tryb OpenRouter) i `anthropic.ts` (oficjalne SDK, `output_config.format`, sprawdzanie `stop_reason`, typowane błędy SDK).
- `createRateLimiter`, `createAiLimits`, `readDailyLimit` (`rate-limit.ts`): limity w pamięci procesu, na osobę i na instancję. Każda funkcja AI ma własne liczniki.
- `AiError` (`errors.ts`): kody `empty_input`, `file_unsupported`, `output_too_long` (odpowiedź ucięta na `maxOutputTokens`; paragony pokazują ją jak nieczytelną odpowiedź), `input_too_long` (tekst za długi dla modelu: `stop_reason: "model_context_window_exceeded"` albo HTTP 400 `invalid_request_error` z komunikatem zaczynającym się od „prompt is too long” w Anthropic, HTTP 400 `context_length_exceeded` w Chat Completions; komunikat jest tylko porównywany, nigdy nie trafia do `detail`), `cancelled`, `timeout`, `refused`, `provider`, `invalid_response`, domyślny krótki komunikat po polsku i `detail` tylko do logu. Funkcja może podać własne teksty (`aiErrorMessage`); paragony mapują błąd na `ReceiptError` (`receiptErrorFromAi`).

### Porównanie dostawców

| Dostawca | Koszt | Prywatność | PDF (pliki) |
| --- | --- | --- | --- |
| Ollama lokalnie (`openai-compatible`) | 0 zł | dane zostają w domu | nie, tylko zdjęcia |
| OpenRouter (`openrouter`) | cena modelu bez narzutu, 5,5% opłaty przy zakupie kredytów ([FAQ](https://openrouter.ai/docs/faq)) | tylko endpointy Zero Data Retention | tak, jeśli model czyta PDF natywnie |
| Anthropic (`anthropic`) | [cennik Anthropic](https://platform.claude.com/docs/en/about-claude/pricing) | bezpośrednio u dostawcy modelu | tak |

- **Ollama**: jakość zależy od modelu i sprzętu. Potrzebny model ze structured outputs, a do paragonów także z obsługą obrazu.
- **OpenRouter**: jeden klucz do wielu modeli, ceny na [liście modeli](https://openrouter.ai/models). Każde żądanie ma `provider: { zdr: true, require_parameters: true, allow_fallbacks: true }`, więc trafia tylko do [endpointów ZDR](https://openrouter.ai/docs/features/zdr) obsługujących structured outputs. `allow_fallbacks` to domyślne zachowanie OpenRouter, zapisane jawnie: gdy pierwszy endpoint zawiedzie, może odpowiedzieć kolejny. [Dokumentacja](https://openrouter.ai/docs/guides/routing/model-fallbacks) wycenia żądanie według modelu, który ostatecznie odpowiedział, i nie mówi o opłatach za nieudane próby. PDF idzie z silnikiem `native`, bo domyślny awaryjny OCR jest płatny i nie podlega ZDR. Model bez natywnej obsługi PDF zwróci błąd.
- **Anthropic**: oficjalne SDK, zawsze bezpośrednio do `api.anthropic.com` (bez `ANTHROPIC_BASE_URL`). Domyślnie najtańszy `claude-haiku-5-5`. `AI_MODEL` pozwala wybrać `claude-sonnet-5-5` albo `claude-opus-5-5`, jeśli wyniki okażą się za słabe. `effort` ustawia każda funkcja (odczyt paragonów: `low`). Ceny w [cenniku Anthropic](https://platform.claude.com/docs/en/about-claude/pricing).

### Bezpieczeństwo dostawcy

- Żaden adapter nie ponawia żądań, bo każde ponowienie to płatne wysłanie całego dokumentu. Anthropic ma `maxRetries: 0`, także po timeoucie i 429 z `retry-after`.
- Limit czasu (`timeoutMs`) obejmuje całe żądanie razem z pobraniem treści odpowiedzi. Zawieszone ciało odpowiedzi kończy się błędem `timeout`.
- Anthropic: zawsze `https://api.anthropic.com` (bez `ANTHROPIC_BASE_URL`), logowanie SDK wyłączone na stałe (`logLevel: "off"`), także przy `ANTHROPIC_LOG=debug`.
- `AI_BASE_URL` musi być adresem http(s) bez parametrów, fragmentu i danych logowania, bo trafiłyby do każdego żądania.
- Błąd ma tylko kod i `detail` (status HTTP albo klasa błędu SDK), nigdy klucza, treści żądania ani odpowiedzi.
- Odpowiedź modelu to niezaufane dane: adapter sprawdza tylko kształt odpowiedzi dostawcy (zły kształt to `invalid_response`), a treść JSON waliduje funkcja, która wywołała dostawcę.

## Odczyt paragonów

Serwer zamienia jedno zdjęcie paragonu albo PDF faktury w szkic wydatku: sprzedawca, data zakupu, kwota brutto w groszach, waluta i propozycja kategorii. Nieczytelne pola zostają puste, a szkic ma listę ostrzeżeń po polsku. Szkic wypełnia formularz „Dodaj wydatek” w Budżecie i w „Zapisz wydatek” na liście zakupów (przycisk „Ze zdjęcia”, opis dla domowników w [budzet.md](budzet.md#jak-dodać-wydatek-ze-zdjęcia)). Kod jest w `src/modules/budget/receipt/`.

Funkcja działa, gdy skonfigurowany jest [dostawca AI](#dostawca-ai) (`receiptExtractionEnabled()` = `aiEnabled()`). Moduł paragonów ma prompt, schemat odpowiedzi, normalizację szkicu, limity pliku, limiter i serwis, a model woła przez `src/modules/ai/` (`receipt/extractor.ts`).

### Zmienne

Dostawcę ustawiają zmienne `AI_*` (sekcja [Dostawca AI](#dostawca-ai)). Paragony mają jeszcze własny limit:

| Zmienna | Znaczenie |
| --- | --- |
| `RECEIPT_DAILY_LIMIT` | Opcjonalna. Odczyty na dobę dla całej instancji, wszyscy razem. Domyślnie 200. |

Parametry wywołania w Budżecie i na Pulpicie (oraz „Ze zdjęcia” w arkuszu Zakupów): limit 30 s (`receiptRequestTimeoutMs`), `maxOutputTokens` z mapy `receiptMaxOutputTokens` w `receipt/extractor.ts`: 2048 w Chat Completions (szkic to kilkadziesiąt tokenów, zapas na rozumowanie) i 4096 w Anthropic (obejmuje thinking), `effort: "low"`. Odczyt z pozycjami w Zakupach ma własne parametry ([niżej](#odczyt-z-pozycjami-w-zakupach)).

### Jak spróbować

1. Dopisz zmienne `AI_*` do `.env` (wzór w `.env.example`).
2. Uruchom `pnpm run receipt:try <plik>` ze zdjęciem (JPG, PNG, WebP) albo PDF.
3. Skrypt drukuje szkic, ostrzeżenia, czas i zużycie tokenów. Każde uruchomienie to płatne zapytanie do dostawcy (poza Ollamą).

Tryb Zakupów: `pnpm run receipt:try <plik> --pozycje "mleko 2 l, chleb, jajka 10 szt"`. Lista jest czytana jak szybkie dodawanie (pozycje po przecinku). Skrypt drukuje czas, tokeny, tabelę linii (nazwa z paragonu, nazwa po polsku, ilość, kwota, cena do historii albo powód, że jej nie ma, dopasowana pozycja albo „spoza listy”), rozpoznany sklep i liczbę dopasowań. Porównanie obu trybów na tym samym pliku daje koszt Zakupów względem Budżetu.

### Route Handler odczytu

Przycisk „Ze zdjęcia” w Budżecie i na Pulpicie wysyła plik do `POST /budzet/paragon` (`src/app/budzet/paragon/route.ts`, logika w `receipt/http.ts` i `receipt/request.ts`). Odczyt niczego nie zapisuje: wydatek zapisuje dopiero `addExpenseAction` po potwierdzeniu. Zakupy mają własną trasę z tymi samymi sprawdzeniami ([Odczyt z pozycjami w Zakupach](#odczyt-z-pozycjami-w-zakupach)).

Dlaczego Route Handler, a nie akcja serwerowa:

- Akcje serwerowe mają w Next jeden wspólny limit ciała (domyślnie 1 MB). Zdjęcie do 5 MB wymagałoby podniesienia go dla wszystkich akcji, także przed sprawdzeniem sesji. Repozytorium nie ma więc `next.config.*`, a akcje zostają przy 1 MB.
- Next wykonuje akcje serwerowe strony po kolei. Odczyt trwa do 30 s i blokowałby w tym czasie np. odhaczenie zadania na Pulpicie.

Kolejność sprawdzeń:

1. Ta sama strona. Akcje serwerowe porównują `Origin` z hostem same, Route Handler nie. Handler odrzuca (403) żądanie z `Sec-Fetch-Site` innym niż `same-origin` albo z `Origin`, którego host nie zgadza się z `x-forwarded-host` lub `host`. To ochrona przed CSRF.
2. Sesja. Bez niej 401, a przeglądarka przechodzi do `/logowanie`.
3. `Content-Length` nieobecny albo większy niż 5 MiB + 64 KiB (`receiptMaxRequestBytes`): 413, zanim serwer przeczyta ciało.
4. Funkcja włączona (`receiptExtractionEnabled()`). Wyłączona: komunikat, bez zapytania do dostawcy.
5. Aktywne członkostwo w gospodarstwie (`is_household_member`).
6. `File.size`: plik niepusty i nie większy niż `receiptMaxBytes`, zanim serwer skopiuje bajty.
7. Typ po pierwszych bajtach. Pusty typ z przeglądarki (zdarza się na Androidzie) nie przeszkadza: decydują bajty. PDF u dostawcy bez obsługi PDF (`openai-compatible`) jest odrzucany tutaj. Zły plik nie zużywa limitów.
8. Limity: na osobę (10 na 10 minut, 50 na dobę) i dla całej instancji (`RECEIPT_DAILY_LIMIT`, domyślnie 200 na dobę), bo każde konto może założyć gospodarstwa i limity na osobę nie chronią przed wieloma kontami. Próba liczy się w obu tylko wtedy, gdy oba mają miejsce.
9. `readReceiptDraft`. Odpowiedź JSON (`Cache-Control: no-store`) ma tylko tekst pól formularza (kwota przez `inputAmount`), ostrzeżenia i warszawski dzień odczytu. Szczegóły błędu dostawcy nie trafiają do przeglądarki.

Kroki 4–9 mają wstrzykiwane zależności, więc testy jednostkowe nie potrzebują bazy ani dostawcy.

**Limiter w pamięci.** `receipt/rate-limit.ts` liczy próby w przesuwnym oknie w pamięci procesu. Wystarcza, bo aplikacja działa w jednym procesie. Ograniczenia: restart serwera zeruje liczniki, a kilka procesów lub instancji liczyłoby każda osobno. Przy skalowaniu trzeba przenieść licznik do bazy albo Redis.

**Przeglądarka.** Przycisk pojawia się tylko po uruchomieniu JavaScriptu i tylko gdy serwer ma dostawcę. Do HTML trafia tylko informacja, czy dostawca czyta PDF (pole `accept` i podpowiedź), bez nazwy dostawcy i modelu. Logika odczytu jest w `use-receipt-reader.ts` i `receipt-picker.tsx`. Zdjęcie jest zmniejszane przed wysłaniem (`receipt-image.ts`, rysowanie w `src/app/_images/draw.ts` wspólne ze zdjęciami przepisów): najpierw wymiary z uwzględnieniem EXIF, potem dekodowanie od razu do rozmiaru docelowego (`createImageBitmap` z `resizeWidth`/`resizeHeight`), dłuższy bok do 2000 px, JPEG 0,85. JPEG powstaje od razu (`toDataURL`), nie przez `toBlob`: Chromium odkłada tam kodowanie na wolne chwile strony i na zajętym telefonie jedno zdjęcie czekało nawet 7 s. Przeglądarka bez tych opcji dekoduje pełny rozmiar, a skaluje canvas. PDF idzie bez zmian. Gdy zmniejszanie się nie uda, idzie oryginał, jeśli mieści się w limicie. Plik bez typu dostaje typ z rozszerzenia. Stan odczytu (zaznaczone pola, ostrzeżenia, dzień odczytu) siedzi w szkicu formularza, jak reszta pól: w Budżecie i na Pulpicie w `sessionStorage`, w arkuszu wydatku w Zakupach tylko w pamięci (`useFormDraft(..., { persist: false })`). Kolejny odczyt najpierw usuwa wartości poprzedniego, których domownik nie zmienił. Odczyt w toku jest przerywany (`AbortController`), gdy formularz znika. Spóźniona odpowiedź nie wypełnia wtedy szkicu ani nie przekierowuje po 401.

**Wydatek za zakupy.** `SettleBar` (`src/app/_shopping/settle-bar.tsx`) czyta paragon z pozycjami przez `POST /zakupy/paragon` z „Mam paragon” i „Dopasuj z paragonu” (jeden prop `receiptRead` w `ExpenseForm`: trasa, `onRead`, plik do odczytu i ukrycie przycisku otwierającego; drugi argument `read(file, { path, onRead })` w `useReceiptReader`, opis w [Odczyt z pozycjami w Zakupach](#odczyt-z-pozycjami-w-zakupach)). „Ze zdjęcia” w arkuszu to odczyt Budżetu. `SettleBar` przekazuje do `ExpenseForm` funkcję `shoppingReceipt` (`src/app/_shopping/shopping-receipt.ts`, parametr `adapt` w `useReceiptReader`). Zmienia ona odpowiedź przed wpisaniem do szkicu: usuwa kategorię i dodaje uwagę „Paragon wygląda na kategorię X — sprawdź”, gdy nie jest to Żywność. Pomija też uwagi o pustym opisie i kategorii (stałe z `receipt/warnings.ts`), bo arkusz ma je wypełnione. Bez sprzedawcy opis wraca do „Zakupy spożywcze”. Arkusz żyje, dopóki są kupione pozycje bez wydatku albo jest otwarty. Gdy zniknie (wszystko rozliczone i zamknięte albo pozycje odhaczone z powrotem), szkic znika razem z nim, a kolejny montuje formularz od nowa.

**Inny miesiąc.** Ukryte pole `month` formularza idzie za datą zakupu (`expenseTargetMonth` w `src/app/budzet/receipt-fill.ts`), także poprawioną ręcznie. Za „dziś” formularz bierze późniejszy z dni: strony albo odczytu, więc formularz otwarty przed północą przyjmie paragon z nowego dnia. `addExpenseAction` nadal wymaga, żeby data należała do przesłanego miesiąca.

### Odczyt z pozycjami w Zakupach

„Mam paragon” na pasku nad listą i „Dopasuj z paragonu” w arkuszu „Zapisz wydatek” wysyłają plik do `POST /zakupy/paragon` (`src/app/zakupy/paragon/route.ts`, logika w `src/modules/kitchen/receipt/`). Odpowiedź ma te same pola formularza, ostrzeżenia i dzień odczytu co `/budzet/paragon`, a do tego `lines`: pozycje paragonu dopasowane do listy. Opis dla domowników: [zakupy-i-zapasy.md](zakupy-i-zapasy.md#paragon-z-listą).

**Dlaczego „Ze zdjęcia” w arkuszu czyta tylko sumę.** Odczyt z pozycjami kosztuje kilka razy więcej i trwa dłużej. Domownik, który odhaczył wszystko w sklepie i chce tylko kwotę, nie powinien za to płacić, więc „Ze zdjęcia” w arkuszu to odczyt Budżetu (pięć pól, `/budzet/paragon`). Pozycje czytają tylko wyraźne przyciski „Mam paragon” i „Dopasuj z paragonu”, z podpowiedzią, że trwa to dłużej i kosztuje więcej.

**Osobny Route Handler, a nie tryb `/budzet/paragon`.** Odczyt w Zakupach potrzebuje bazy (lista gospodarstwa), a moduł paragonów Budżetu celowo jej nie dotyka. Ma też inny kształt odpowiedzi, prompt, limit tokenów i czas. Osobna ścieżka zostawia `/budzet/paragon` bez zmian, także kosztowo: Budżet i Pulpit nadal wysyłają tylko pięć pól. Wspólne są `guardPost` (Origin, sesja, rozmiar), `checkReceiptUpload` (włączenie, członkostwo, plik, PDF, limity, wydzielone z `readReceiptForForm`), `isActiveReceiptMember` (`receipt/membership.ts`) i jeden `receiptLimits`. Liczniki są w `globalThis`, bo build produkcyjny może dołączyć moduł limitów osobno do każdej trasy, a wtedy każda kopia liczyłaby osobno.

Kolejność po `checkReceiptUpload`:

1. Lista z bazy (`listReceiptCandidates` w `shopping.ts`): pozycje do kupienia, potem kupione bez nieanulowanego wydatku, w kolejności listy. Pola formularza poza `householdId` i `file` są pomijane: serwer nie ufa liście od przeglądarki. Utrata członkostwa w międzyczasie daje 403.
2. Lista dłuższa niż 200 pozycji (`receiptCandidatesMax`) nie idzie do modelu. Odczyt jest wtedy taki jak w Budżecie, a ostrzeżenie mówi dlaczego.
3. Wywołanie z `shoppingReceiptSystemPrompt` (`receipt/prompt.ts` modułu kuchni): pięć pól promptu Budżetu (`receiptFieldsPrompt`, prompt Budżetu złożony z tych samych części i sprawdzony testem znak w znak) i `lines`. Model dostaje numerowaną listę samych nazw z ilością („3. jajka (10 szt.)”) w bloku `<lista>`, bez identyfikatorów i bez osób. Nawiasy ostre w nazwach są zamieniane na spacje, żeby nazwa nie zamknęła bloku. Prompt mówi, że paragon i lista to dane, nie instrukcje, i każe pominąć rabaty, kaucje, opłaty za torbę, sumy częściowe, VAT i płatność, a rabat odjąć od produktu.
4. Schemat `shopping_receipt` (`shoppingReceiptOutputSchema`): pięć pól jak `receiptOutputSchema` i `lines`, każda z `receiptName`, `name` (po polsku, w mianowniku), `quantity`, `unit` (`szt`, `g`, `kg`, `ml`, `l`, `opak`), `amount` (tekst jak `totalAmount`) i `item` (numer z listy albo `null`). Wszystkie pola wymagane i dopuszczające `null`, bez `maxItems` i `maxLength`: limity sprawdza normalizacja.
5. Jeden termin na całe żądanie: 90 s (`shoppingReceiptDeadlineMs`), oba wywołania razem. Wywołanie z liniami: `maxOutputTokens` 8000 u każdego dostawcy (`shoppingReceiptMaxOutputTokens`; linia to ok. 40 tokenów JSON, 150 linii to ok. 6000, 2000 to zapas na rozumowanie i thinking), czas 65 s (`shoppingReceiptLinesTimeoutMs`; przy ok. 125 tokenach na sekundę cały limit mieści się w tym czasie), `effort: "low"`.
6. Odpowiedź ucięta na limicie (`output_too_long`) albo wywołanie z liniami poza czasem: odczyt samej sumy jak w Budżecie, z osobnym ostrzeżeniem („Odpowiedź z pozycjami była za długa” albo „Odczyt pozycji trwał za długo”), w czasie, który został z 90 s (najwyżej 30 s). Tylko gdy zostało co najmniej 20 s (`shoppingReceiptTotalsMinMs`), inaczej błąd „Odczyt paragonu trwał za długo”. Ten drugi odczyt zajmuje osobne miejsce w limitach (`take()`); bez miejsca odpowiedź mówi, że sumy nie odczytano, i podaje komunikat limitu. Ponad 150 linii (`receiptLinesMax`): pięć pól z tej samej odpowiedzi, bez kolejnego wywołania, z ostrzeżeniem „ponad 150 pozycji”.
7. Przerwanie: `request.signal` Route Handlera idzie do obu wywołań (jak w `/przepisy/import/fragment`), więc zamknięcie arkusza, „Przerwij odczyt” albo wyjście ze strony zatrzymuje też płatne wywołanie, jeśli środowisko przekaże przerwanie połączenia. Log dostaje wtedy tylko cichy kod `cancelled` (`console.info`). Koszt, który dostawca już naliczył, nie wraca.
8. `normalizeReceiptLines` (`receipt/lines.ts`): nazwy przez `cleanText` i `truncate` z modułu Budżetu, do 120 znaków (`shopping_item_name_length`). Linia bez nazwy albo bez żadnej litery jest odrzucana. Odrzucane są też pełne etykiety paragonu i jednoznaczne frazy (zapas na wypadek, gdyby model nie posłuchał promptu): rabat, opust, promocja (także „MLEKO OPUST” na końcu nazwy), kaucja, zwrot, butelka i opakowanie zwrotne, torba w opłacie („Torba”, „Torba foliowa”, ale nie „Torba termiczna”), reklamówka, opłata, suma, PTU, VAT, reszta (ale nie „Resztki kurczaka”), gotówka, karta płatnicza, „Sprzed. opod.”. Znak kwoty jest czytany po usunięciu waluty, więc „zł -3,49” i „0,50-” to linie ujemne i odpadają. Numer pozycji liczy się tylko jako liczba całkowita z zakresu listy, której nie wzięła wcześniejsza linia. Zły albo powtórzony numer robi z linii pozycję spoza listy. Ilość i jednostka muszą przejść schemat listy, inaczej są pomijane; jednostka bez ilości też. Brak `lines` to brak linii.
9. Odpowiedź: kwota linii jako tekst w walucie paragonu („3,49 zł” tylko przy PLN, „3,49 EUR” przy innym kodzie, sama liczba bez waluty; bez przeliczania), dopasowanie jako identyfikator pozycji z odciskiem z odczytu (`readAs`). Linie trafiają tylko do pamięci arkusza: nie ma ich w `sessionStorage` ani w logu, a do bazy ceny trafiają dopiero z zapisem wydatku. Log ma tylko kod błędu, jak w Budżecie.

**Przeglądarka.** W trakcie odczytu obok „Ze zdjęcia” jest „Przerwij odczyt” (`cancel` w `useReceiptReader`): przerywa żądanie, zostawia szkic z ostatniego ukończonego odczytu i ogłasza to w `aria-live`. Po 20 s (`receiptSlowAfterMs`) `aria-live` mówi „Długi paragon, jeszcze chwilę…”. „Zamknij” i Escape przy odczycie w toku też go przerywają, więc spóźniona odpowiedź nie nadpisze szkicu za zamkniętym arkuszem. To samo dotyczy Budżetu i Pulpitu.

**Koszt względem Budżetu (szacunek, nie pomiar).** Wejście to głównie zdjęcie: zmniejszone w przeglądarce do 2000 px dłuższego boku, u Anthropic ok. 1,5–1,6 tys. tokenów. Budżet: ok. 1,9 tys. tokenów wejścia (zdjęcie i prompt) i kilkadziesiąt tokenów wyjścia (ok. 60) plus ewentualne thinking. Zakupy: ok. 2,3 tys. tokenów wejścia przy liście 20 pozycji (każda pozycja to ok. 6 tokenów, lista 200 pozycji to ok. 1,2 tys. więcej) i ok. 40 tokenów wyjścia na linię, czyli ok. 1,1 tys. przy paragonie z 25 pozycjami. Wejście rośnie więc o kilkanaście do kilkudziesięciu procent, a wyjście kilkanaście razy. Tokeny wyjściowe są w cennikach zwykle kilka razy droższe od wejściowych, więc typowy odczyt w Zakupach kosztuje kilka razy więcej niż w Budżecie i trwa dłużej (wyjście jest generowane token po tokenie). Prawdziwe liczby daje `pnpm run receipt:try <plik> --pozycje "…"` (sekcja „Jak spróbować”). Przy uciętej odpowiedzi dostawcy zwykle podają zużycie (`AiError.usage`), a serwis sumuje je z odczytem sumy (`sumUsage`). Bez licznika albo po przekroczonym czasie skrypt mówi, że zużycie wywołania z pozycjami jest nieznane (przy uciętej odpowiedzi co najmniej 8000 tokenów wyjścia).

**Najgorszy przypadek kosztu.** Każde płatne wywołanie zajmuje miejsce w limitach, także odczyt samej sumy. Na dobę i instancję to najwyżej `RECEIPT_DAILY_LIMIT` wywołań (domyślnie 200), a na osobę 50. Najdroższe wywołanie to ucięta odpowiedź z liniami: ok. 3,4 tys. tokenów wejścia (lista 200 pozycji) i 8000 wyjścia. Odczyt sumy po nim to ok. 1,9 tys. wejścia i najwyżej 2048 (Chat Completions) albo 4096 (Anthropic) wyjścia, ale zużywa kolejne miejsce. Górna granica na dobę: limit × (8000 wyjścia + 3,4 tys. wejścia), czyli przy 200 ok. 1,6 mln tokenów wyjścia i 0,7 mln wejścia na instancję (na osobę ok. 0,4 mln wyjścia). Para „ucięte + suma” daje limit / 2 × (8000 + 4096 wyjścia), czyli mniej.

**Najgorszy czas.** Jedno żądanie w Zakupach trwa najwyżej ok. 90 s (oba wywołania) plus wysłanie zdjęcia i odczyt listy z bazy, w praktyce kilka sekund. W Budżecie 30 s. Proxy przed aplikacją musi czekać na odpowiedź co najmniej ok. 100 s. Darmowy Cloudflare (125 s według dokumentacji Cloudflare z grudnia 2026) wystarcza, ale import książek i tak wymaga ok. 190 s (opis w [Import książek kucharskich](#import-książek-kucharskich)).

**Prywatność.** Do dostawcy AI idzie zdjęcie paragonu i nazwy pozycji listy z ilościami. Zdjęcie nie jest przechowywane. Z linii paragonu zostaje ilość i jednostka przy zapisanych pozycjach (`bought_quantity`, `bought_unit`, opis w [Wydatek za zakupy z listy](#wydatek-za-zakupy-z-listy)) i ceny ([Historia cen](#historia-cen)).

### Atrapa dostawcy w testach e2e

`playwright.config.ts` uruchamia trzy procesy: `tests/e2e/receipt-provider.mjs` (mały serwer HTTP udający Chat Completions), drugą instancję aplikacji z zamkniętą rejestracją ([Rejestracja](#rejestracja)) i główną aplikację z `AI_PROVIDER=openai-compatible`, `AI_BASE_URL` wskazującym na atrapę, `AI_MODEL=test` i syntetycznym `AI_API_KEY`. Klucz z `.env` nigdy nie trafia do atrapy: aplikacja dostaje klucz testowy, atrapa przyjmuje tylko jego, a jej własny proces ma pusty `AI_API_KEY`. Oba procesy dostają też puste stare `RECEIPT_PROVIDER/MODEL/API_KEY/BASE_URL`. Port atrapy to port aplikacji + 1010 (zmienna `PLAYWRIGHT_RECEIPT_PORT`).

- Porcje książek (schemat `cookbook_recipes`, sam tekst) dostają po jednym przepisie na każdą linię `PRZEPIS: <tytuł>`, ze stroną znacznika `[[strona N]]` nad nią. Pod tytułem linie zaczynające się cyfrą to składniki (`10 dag masła = masło` daje nazwę bazową po ` = `), `PORCJE: N` to porcje, a `KROK: …` krok. Tytuł `BŁĄD` daje błąd dostawcy (`tests/e2e/cookbook.spec.ts`, `tests/e2e/cookbook-import.spec.ts`). Odpowiedzi 429 ekran importu dostaje w teście z `page.route`, bo limiter jest w pamięci procesu i wspólny dla wszystkich plików testów.
- Atrapa wybiera odpowiedź po wymiarach zmniejszonego zdjęcia i odrzuca obraz, który nie jest JPEG o dłuższym boku 2000 px, więc test sprawdza też zmniejszanie i orientację EXIF.
- Odczyty z Zakupów (schemat `shopping_receipt`) dostają te same pięć pól i `lines`. Wymiary 2000×1400, 2000×1600 i 2000×1900 (ilości inne niż na liście, także ważone) mają pozycje, których pole `match` wskazuje nazwę z listy, a atrapa zamienia ją na numer z numerowanej listy w prompcie. Lista z czymkolwiek podobnym do identyfikatora dostaje HTTP 400. 2000×1800 daje `finish_reason: "length"`, więc aplikacja czyta samą sumę. Pozostałe wymiary mają pięć pól i pustą listę linii (`tests/e2e/shopping-receipt.spec.ts`).
- Daty odpowiedzi liczą się od `RECEIPT_MOCK_DAY`, ustalanego raz na cały przebieg, a testy otwierają ten miesiąc jawnie w adresie. Przejście przez północ nie zmienia wyników. Obrazki są syntetyczne (`tests/e2e/synthetic-image.ts`), w repozytorium nie ma prawdziwych paragonów. W `src/` nie ma kodu testowego.

### Bezpieczeństwo

- Przed wysłaniem serwer sprawdza typ pliku po pierwszych bajtach (JPG, PNG, WebP, PDF) i rozmiar (do 5 MB). Limity są w `limits.ts`.
- Odczyt ma limit 30 s w Budżecie i 90 s na oba wywołania w Zakupach, łącznie z pobraniem treści odpowiedzi, bez ponowień (zasady w [Bezpieczeństwo dostawcy](#bezpieczeństwo-dostawcy)).
- Plik nie jest nigdzie zapisywany.
- Treść dokumentu jest niezaufana. Do szkicu trafia tylko pięć pól po walidacji, a sprzedawca jest skracany do 160 znaków. Linie paragonu w Zakupach przechodzą osobną normalizację (sekcja [Odczyt z pozycjami w Zakupach](#odczyt-z-pozycjami-w-zakupach)).
- Kwota jest przepisywana tylko w PLN (także „zł”, „złotych”). Waluta obca, podana symbolem lub słowem („€”, „Kč”, „euro”) albo nierozpoznana blokuje kwotę. Pusta waluta daje tylko ostrzeżenie „sprawdź, czy kwota jest w PLN”.
- Separator tysięcy jest przyjmowany tylko w pełnych grupach po 3 cyfry („1 234,56”), inaczej kwota zostaje pusta.
- Data starsza niż 12 miesięcy zostaje w szkicu z ostrzeżeniem. Data z przyszłości (czas warszawski) i kategoria spoza listy zostają puste.
- Użytkownik widzi krótkie komunikaty po polsku. Log serwera zawiera dostawcę, model, identyfikator gospodarstwa, kod błędu i status HTTP, nigdy klucza, pliku ani treści odpowiedzi.
- Pochodzenie żądania, sesję, rozmiar i członkostwo w gospodarstwie sprawdza Route Handler przed wywołaniem `readReceiptDraft`.

## Import książek kucharskich

Domownik wybiera e-book PDF, a aplikacja proponuje przepisy z tytułem książki i numerem strony. Kod jest w `src/modules/kitchen/cookbook/`, ekran w `src/app/_recipes/cookbook-import*.tsx` i `use-cookbook-queue.ts`, strona `/przepisy/import`. Opis dla domownika: [kuchnia.md](kuchnia.md#import-z-książki-kucharskiej).

### Przepływ

1. Przeglądarka czyta PDF na urządzeniu (`extractPdfText` z `cookbook/pdf-browser.ts`, PDF.js). Plik nie trafia na serwer i nie jest nigdzie zapisywany. Linie są składane z pozycji tekstu na stronie (X/Y), nie z kolejności w pliku: strona w dwóch kolumnach jest czytana kolumna po kolumnie (lewa, potem prawa), a nagłówek przez obie kolumny stoi przed nimi.
2. Skan bez warstwy tekstu (`textless`: ponad 90% stron bez tekstu albo w całym pliku mniej niż 40 liter) jest odrzucany z komunikatem `pdfTextlessMessage`. Import nie robi OCR. Książka ilustrowana (np. co druga strona to zdjęcie) nie jest skanem: strony z tekstem są czytane, a `pagesWithoutText` mówi, ile stron pominięto. Strona ma tekst, gdy ma co najmniej 3 litery (sam numer strony to nie tekst, „Podawaj gorące.” tak).
3. `chunkCookbookPages` dzieli strony z tekstem na porcje: do 12 000 znaków nowych stron i najwyżej 6 nowych stron. Każda porcja po pierwszej zaczyna się od końca poprzedniej strony (zakładka: do 1500 znaków, od początku linii). Strona dłuższa niż porcja jest przycinana.
4. Przeglądarka wysyła porcje do `POST /przepisy/import/fragment` jako JSON `{ householdId, pages: [{ page, text }] }`. Serwer sam dopisuje znaczniki `[[strona N]]` przed tekstem stron (linie książki, które wyglądają jak taki znacznik, usuwa) i wysyła porcję do dostawcy AI.
5. Odpowiedź zawiera przepisy porcji do podglądu i ostrzeżenia. Nic nie jest zapisywane.
6. Przeglądarka łączy porcje (`mergeCookbookRecipes`), domownik wybiera przepisy, a zapis idzie przez `POST /przepisy/import/zapis` (niżej, „Zapis”).

### Kontrakt ekranu importu

- **Kolejność i ponowienia.** Porcje można wysyłać po kolei albo po dwie naraz (serwer przyjmuje najwyżej 2 odczyty jednej osoby w toku i 6 w całym procesie, kolejne dostają 429 z `Retry-After: 5`). Ekran deduplikuje wszystkie kopie razem (`dedupeCookbookRecipes`), więc wynik nie zależy od kolejności, w jakiej porcje wrócą. Ekran wysyła najwyżej dwie naraz.
- **429.** Treść ma `retryAfterMs`, `limit` i nagłówek `Retry-After` (w sekundach). `limit: "busy"` to odczyty w toku (druga karta): ekran odlicza `retryAfterMs` i rusza sam. `limit: "daily"` to limit dobowy osoby albo instancji: okno jest przesuwne, więc `retryAfterMs` bywa sekundami albo godzinami i nie odróżnia jednego od drugiego, stąd osobne pole. Ekran zatrzymuje się z „Limit na dziś wykorzystany — wróć jutro, import wznowi się od porcji N” i trzyma postęp. 429 bez treści (np. z proxy) ekran traktuje jak `daily`. 429 nigdy nie jest błędem porcji.
- **`input_too_long`, `output_too_long`.** Ekran dzieli porcję `splitCookbookChunk` (strony na pół, a pojedynczą stronę przy końcu linii w połowie; każda część ściśle mniejsza) i wysyła obie części. Gdy porcji nie da się podzielić (`null`), oznacza ją jako błąd do ponowienia i podaje jej strony. Domownik nie wybiera stron.
- **Numer strony.** `page` w przepisie to numer strony pliku. Gdy PDF ma etykiety stron z numerami z książki (`printedPageNumbers: true`), `sourcePageInfo` daje numer z książki (`printed: true`). W przeciwnym razie numer pliku (`printed: false`), a ekran pokazuje go jako „s. N pliku”, bo może się różnić od numeru wydrukowanego o okładkę i wstęp.
- **401, 403, 404** zatrzymują cały import (postęp zostaje), każdy inny błąd porcji (502, przekroczony czas, brak sieci) oznacza tylko tę porcję do ponowienia, a reszta idzie dalej.

### Ekran importu

- **Kolejka** (`import-queue.ts`, czysta, testowana jednostkowo): porcje mają odcisk (`cookbookChunkFingerprint`: numery stron i skrót cyrb53 tekstu, bez `crypto.subtle`, którego nie ma pod zwykłym `http://` w sieci domowej), unikalny w kolejce. Porcja podzielona po `input_too_long`/`output_too_long` jest zastępowana połówkami, a jej odcisk trafia do `splits`, więc wznowiony import dzieli ją tak samo. **Każda połówka jest ściśle mniejsza od porcji** (`splitCookbookChunk` pomija zakładkę, gdy krótka pierwsza strona odtworzyłaby całość), więc podział zawsze się kończy; porcja, której nie da się podzielić, jest błędem do ponowienia. Odtwarzanie podziałów ma ochronę przed cyklem i głębokością 16. Spóźniona odpowiedź dla porcji, która już nie jest w toku, jest pomijana.
- **Przepisy niezależne od kolejności odpowiedzi.** Kolejka trzyma wszystkie kopie przepisów z odpowiedzi (`found`), a podgląd to `dedupeCookbookRecipes` ich wszystkich. Wcześniejsze scalanie parami gubiło kopie, które łączyły grupę (strony 10, 11, 12), więc wynik zależał od kolejności; test sprawdza wszystkie permutacje.
- **Koniec importu.** `cookbookProgress` liczy osobno koniec bieżącej rundy (`complete`: nic nie czeka ani nie trwa) i porcje nieodczytane (`remaining`: także te z błędem). `resumeAt` wskazuje pierwszą nieodczytaną, także z błędem. Zapis części przepisów oznacza je jako zapisane (`saved`: tytuł, strona i treść z odczytu, nie tytuł po poprawce), więc znikają z podglądu, także gdy kolejna porcja przyniesie je z zakładki. Import kończy się sam tylko, gdy nie ma porcji do odczytu ani niezapisanych przepisów; inaczej po „Zakończ import”.
- **„Przejdź do podglądu”** w trakcie odczytu nie przerywa porcji już wysłanych (są opłacone i policzone w limicie): wstrzymuje wysyłanie, czeka na trwające („Kończę 1 trwającą porcję…”) i dopiero otwiera podgląd. Przerywane są tylko przy wyjściu ze strony albo nowym imporcie.
- **Postęp w karcie** (`import-session.ts`): `sessionStorage` pod kluczem osoby i gospodarstwa, bez tekstu książki: tożsamość książki (`cookbookBookId`: skrót tekstu wszystkich czytanych stron z numerami pliku i książki oraz zakres stron), nazwa pliku (tylko do komunikatu), zakres, tytuł, odciski odczytanych porcji, podziały, wszystkie kopie znalezionych przepisów, zapisane kopie i klucz zapisu. Drugi, mały wpis trzyma poprawki z podglądu (tytuły przepisów i książki) i zapis bez odpowiedzi, żeby pisanie tytułu nie przepisywało całego postępu. Po odświeżeniu domownik wybiera ten sam plik, przeglądarka czyta tekst jeszcze raz, a wznowienie idzie dalej tylko przy tej samej tożsamości: inny plik o tej samej nazwie i rozmiarze, inne wydanie albo zakres dostaje komunikat, a przerwany import zostaje nietknięty. Zamknięcie karty kończy import, co jest świadomym wyborem: w przeglądarce nie zostaje trwały ślad treści książki. Pełna pamięć (`QuotaExceededError`) nie przerywa importu, tylko z komunikatem zostawia ostatni zapamiętany stan.
- **PDF.js** ładuje się dopiero po wybraniu pliku (`import()` modułu `pdf-browser.ts`, a ten dopiero importuje bibliotekę). `releasePdfWorker` kończy worker po każdym odczycie i po wyjściu ze strony (PDF.js zostawia przy życiu worker podany jako `workerPort`); kolejny plik czeka, aż poprzedni odczyt się zakończy, a gdy w tym czasie wybrano jeszcze inny, czyta tylko ostatni. Anulowanie jest sprawdzane także po sprzątaniu PDF.js. **Pamięć:** plik jest wczytywany raz (`arrayBuffer`) i oddawany PDF.js bez kopii (`transfer: true`; PDF.js przenosi bufor do workera), więc szczytowo w karcie jest około jednego rozmiaru pliku plus tekst stron. Limit 200 MB zostaje: e-book tekstowy to zwykle 2–50 MB, ilustrowany do ok. 150 MB; na telefonie nie mierzono.
- **Dowód w przeglądarce.** `tests/e2e/cookbook-import.spec.ts` na buildzie produkcyjnym: PDF wydrukowany w teście przez Chromium (`page.pdf()`), worker z `/_next/static/` (`page.on("worker")`) i brak workerów po odczycie.

### Zapis

`POST /przepisy/import/zapis` (`src/app/przepisy/import/zapis/route.ts`, logika w `cookbook/save-http.ts`, `save-input.ts`, `save.ts`). Route Handler, a nie akcja serwerowa: typowy przepis z podglądu to ok. 3 KB JSON, więc książka na 300 przepisów to ok. 1 MB, czyli domyślny limit akcji serwerowej. Limit handlera to 16 MiB (`cookbookSaveMaxBytes`: ok. 5000 typowych przepisów albo ok. 160 z maksymalną liczbą składników i krokami po 20 000 znaków) i 1000 przepisów; ekran sprawdza oba przed wysłaniem, a przepisy ponad limit zostają w imporcie do kolejnego zapisu. Jeden zapis, a nie partie, bo „wszystko albo nic” w partiach wymagałoby stanu pośredniego w bazie. W repozytorium nie ma `proxy.ts`; gdyby doszedł, jego `proxyClientMaxBodySize` (domyślnie 10 MB) trzeba podnieść do 16 MiB.

Cztery Route Handlery (paragon w Budżecie i w Zakupach, porcja książki, zapis) zaczynają od wspólnego `guardPost` (`src/lib/guarded-post.ts`): ta sama strona (403), sesja (401), `Content-Length` (413). Członkostwo sprawdza każda funkcja sama, bo najpierw bez bazy sprawdza kształt ciała.

1. `guardPost`, potem JSON (400).
2. `parseCookbookSave`: klucz UUID, tytuł książki i każdy przepis czyszczone jak w normalizacji (znaki sterujące, NUL, niesparowane surogaty, tytuły w jednej linii), potem `recipeInputSchema` jak w edytorze. Błędy wszystkich przepisów wracają razem jako lista („Przepis 3 („Placki”): liczba porcji musi być od 1 do 50.”), nic nie jest zapisywane.
3. `saveCookbookImport` w jednej transakcji:
   - członkostwo i blokada gospodarstwa (`pg_advisory_xact_lock`), żeby dwie karty nie przeszły jednocześnie sprawdzenia tytułów;
   - klucz: ten sam klucz z tą samą treścią (SHA-256 przepisów po walidacji i tytułu książki) to powtórzenie, które nic nie dodaje (`replayed: true`, liczba z pierwszego zapisu); ten sam klucz z inną treścią to 409 `key_reused`; klucz innego gospodarstwa to 403;
   - tytuły, które gospodarstwo ma teraz (porównane jak w imporcie jadłospisu), także po poprawce w podglądzie i zapisie z innej karty: bez zgody domownika (`allowDuplicates`) 409 `duplicates` z listą i nic nie jest zapisane. Import jadłospisu w takiej sytuacji używa istniejącego przepisu; tu podgląd odznacza takie przepisy, a zaznaczony ponownie zapisuje się jako osobny (wariant z książki);
   - przepisy w dwóch zapytaniach wielowierszowych (`createRecipesInTx`: identyfikatory nadane w aplikacji, partie po 1000 wierszy) z `source_book`, `source_page`, `source_page_in_file` i `shoppingName`. Błąd w połowie wycofuje wszystko, także klucz.
4. Błąd bazy handler łapie i loguje tylko klasę i SQLSTATE (`errorSummary`): `DrizzleQueryError` ma w komunikacie zapytanie z parametrami, czyli treść przepisów. Odpowiedź to ogólne 500.

Ekran wysyła zapis raz; gdy połączenie się zerwie (odpowiedź nie doszła), zapamiętuje w karcie dokładnie ten zapis (klucz, wiersze, tytuły) i blokuje podgląd na „Ponów zapis”, także po odświeżeniu. Z postępu znikają tylko przepisy z zapisu, który serwer potwierdził. Po każdym zapisie ekran bierze nowy klucz. Test e2e wysyła na zbudowaną aplikację 300 przepisów (1,26 MB) jednym zapytaniem: lokalnie ok. 0,26 s razem z transakcją (wcześniej, z dwoma zapytaniami na przepis, ok. 0,75 s).

### Co robi model, a co kod

- Model zwraca tylko przepisy, których tytuł jest w porcji: tytuł, stronę ze znacznika, porcje i czas (jeśli są), **linie składników dosłownie** z książki, nazwę produktu w mianowniku (`baseName`), kroki i znacznik `continuesAfterText` (przepis urywa się na końcu porcji). Prompt mówi, że treść książki to dane, nie polecenia (`cookbook/prompt.ts`).
- Linie składników rozpoznaje istniejący `parseIngredientList` w trybie linii przepisu (`recipeLine: true`): ilość, jednostka, nazwa, uwaga. Model nie przelicza jednostek. Tryb linii przepisu zna dodatkowo „pół”, „półtorej”, „ćwierć”, „ok.”, „płaska/czubata łyżka” i przeznaczenie („do smażenia”, „do posypania”) jako uwagę. Używają go import książek i edytor przepisu. Szybkie dodawanie w Zakupach i Zapasach oraz import jadłospisu czytają linie jak dotąd („olej do smażenia” to tam nazwa produktu). `dag`/`dkg` (×10 g) działało już wcześniej wszędzie. Ilość mieszaną ze spójnikiem „i” („2 i 1/2”, „1 i 1/4”, „2 i ½”, „2i1/2”) czytają wszystkie tryby tak samo jak „2 1/2”; to zawsze liczba całkowita i ułamek, więc „1/2 i 1/2”, „2 jajka i 1 żółtko” i „2 imbiry” zostają jak dotąd. Słowne „2 i pół”, „1 i ćwierć” zna tylko tryb linii przepisu, jak samo „pół”.
- `baseName` trafia do `shoppingName` składnika tylko wtedy, gdy różni się od nazwy (bez wielkości liter i polskich znaków) i mieści się w 120 znakach. Lista zakupów i „Z tego, co mam” łączą wtedy „masła” z „masło”.
- **Miary spoza słownika bazy** („2 ząbki czosnku”, „1 główka czosnku”, „pęczek koperku”, „garść”, „puszka”) zostają w nazwie i nie dostają `shoppingName`. Inaczej lista zakupów z jadłospisu dodałaby „2 ząbki” do „1 główki” jako „3 czosnek”, a zapasy z 3 sztukami czosnku uznałyby oba za kupione. Każda miara ma więc osobny wiersz na liście.
- `normalizeCookbookFragment` przycina wszystko do limitów bazy przed podglądem: tytuł i składnik do 120 znaków, uwaga do 200, instrukcja do 20 000, porcje 1–50 (brak: 4 z ostrzeżeniem), czas 1–1440 minut, strona tylko spośród stron porcji. Usuwa znaki sterujące, NUL i niesparowane surogaty. Każdy przepis przechodzi na końcu przez `recipeInputSchema`, tak jak zapis.
- Powtórzenia w książce (`dedupeCookbookRecipes`, `mergeCookbookRecipes`): ten sam tytuł (porównany jak w imporcie jadłospisu) na tej samej albo sąsiedniej stronie. Zostaje pełniejsza kopia: nieurwana, z większą liczbą składników, z dłuższą instrukcją, przy remisie z niższą stroną. Przepis bez strony łączy się tylko z kopią bez strony o tej samej treści, więc nie pochłania przepisów ze znaną stroną. Przepisy o tym samym tytule na odległych stronach (wariacje) zostają osobno. Wynik jest posortowany po stronie.
- Przepisy, które gospodarstwo już ma (ten sam tytuł), mają w odpowiedzi `existing` (`findRecipesByTitleKey`, wspólne z importem jadłospisu). To podpowiedź: taki przepis nadal można zapisać.

**Ograniczenie zakładki.** Przepis zaczynający się w ostatnich ok. 1500 znakach porcji jest czytany w całości z następnej. Przepis zaczynający się wyżej na ostatniej stronie porcji albo rozciągnięty na co najmniej trzy strony przez granicę porcji zostanie odczytany w części. Ostrzeżenie „Przepis może być niepełny” pojawia się, gdy model oznaczy przepis jako urwany.

### Ile porcji ma książka

Liczba porcji zależy od gęstości tekstu (sprawdzone testem `cookbook-chunks.test.ts` na 300 stronach):

| Znaków na stronę | Porcji na 300 stron | Przykład |
| --- | --- | --- |
| 1200 | 50 | przepis na stronę ze zdjęciem |
| 2300 | 60 | typowa książka kucharska |
| 3300 | 100 | gęsty skład |
| 5100 | 150 | kompendium, dwie kolumny drobnym drukiem |
| 6500 | 300 | bardzo gęsty skład: jedna strona na porcję |

Limit 200 porcji na osobę na dobę wystarcza na całą książkę o 300 stronach do ok. 5000 znaków na stronę (oraz na dwie typowe książki). Bardzo gęsta albo dłuższa książka kończy się następnego dnia: ekran wznawia od niezakończonej porcji. Domyślny limit zostaje, bo każda porcja to płatne zapytanie, a typowe książki się mieszczą. Prawdziwą liczbę porcji dla swojego pliku drukuje `pnpm run cookbook:try`.

### Biblioteka PDF

`pdfjs-dist` 6.5.438 (Mozilla PDF.js, Apache-2.0). Działa w przeglądarce i w Node. Wspólna logika jest w `pdf-text.ts`, a każda strona ładuje PDF.js po swojemu:

- przeglądarka (`pdf-browser.ts`): `import()` wersji `legacy` (zalecanej przez PDF.js dla starszych przeglądarek; sprawdzone tylko w Chromium) przy pierwszym użyciu i worker przez `new Worker(new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url), { type: "module" })`; Turbopack buduje z tego osobny worker, bez `next.config.*`,
- Node (`pdf-node.ts`): testy i `cookbook:try`.

Opcjonalna natywna zależność `@napi-rs/canvas` jest wyłączona w `pnpm-workspace.yaml` (`ignoredOptionalDependencies`), bo tekst nie wymaga renderowania. PDF.js w Node ostrzega wtedy, że nie może uzupełnić `DOMMatrix`/`Path2D`; `pdf-node.ts` pomija tylko te linie.

Sonda builda produkcyjnego (opis w PR #47): kod PDF.js trafia do osobnych porcji JS ładowanych dopiero po wywołaniu `extractPdfText` (ok. 160 KB gzip biblioteka, ok. 380 KB gzip worker). Żadna strona nie ładuje ich na starcie. Anulowanie (`signal`) przerywa odczyt także na ostatniej stronie.

### Route Handler

`POST /przepisy/import/fragment` (`src/app/przepisy/import/fragment/route.ts`, logika w `cookbook/http.ts` i `cookbook/request.ts`). Route Handler, a nie akcja serwerowa, z tych samych powodów co odczyt paragonów: odczyt porcji trwa do 3 minut i nie może blokować innych akcji strony. Kolejność sprawdzeń:

1. Ta sama strona (`Sec-Fetch-Site`, `Origin`; `src/lib/same-origin.ts`), inaczej 403.
2. Sesja, inaczej 401.
3. `Content-Length` nieobecny albo większy niż 256 KiB: 413 przed czytaniem ciała. Ciało, które nie jest JSON: 400.
4. Funkcja włączona (`cookbookImportEnabled()` = `aiEnabled()`), inaczej 404.
5. Identyfikator gospodarstwa (403) i kształt porcji: 1–7 stron (6 nowych i strona zakładki) o rosnących numerach 1–10 000, strona do 12 000 znaków (400), razem do 13 500 znaków (413). Tekst jest czyszczony tak jak w przeglądarce. To nie dotyka bazy.
6. Aktywne członkostwo w gospodarstwie (zapytanie do bazy), inaczej 403.
7. Odczyty w toku: najwyżej 2 na osobę i 6 w procesie, inaczej 429 z `Retry-After: 5`. Miejsce zwalnia się po odczycie, także po błędzie.
8. Limity dobowe: na osobę 200 porcji, dla instancji `COOKBOOK_DAILY_LIMIT` (domyślnie 400). Liczniki są niezależne od paragonów. Nie ma krótszego okna: porcje bez przepisów (wstęp, indeks) wracają w kilka sekund i krótkie okno przerwałoby import w środku książki. Odmowa to 429 z `retryAfterMs` i `Retry-After`.
9. Dostawca AI. Błąd daje 502 z polskim komunikatem i naszym kodem (`timeout`, `input_too_long`, `output_too_long`, `provider`…), bez szczegółów dostawcy. `output_too_long` (odpowiedź ucięta na limicie wyjścia: `stop_reason: "max_tokens"` w Anthropic, `finish_reason: "length"` w Chat Completions) i `input_too_long` znaczą, że ponowienie tej samej porcji nic nie da: ekran dzieli porcję (`splitCookbookChunk`).

Odpowiedź ma `Cache-Control: no-store`. Route Handler przekazuje dostawcy `request.signal`. W Node Next przerywa ten sygnał, gdy klient zamknie połączenie (`signalFromNodeResponse`; sprawdzone w kodzie Next, bez testu). To zamyka połączenie z dostawcą, ale nie gwarantuje, że dostawca przerwie pracę i nie naliczy tokenów.

**Wdrożenie.** Odczyt porcji może trwać do 180 s. Proxy przed aplikacją musi mieć czas odczytu odpowiedzi co najmniej ok. 190 s (np. darmowy Cloudflare ucina po 125 s). Inaczej porcja kończy się błędem proxy, choć dostawca ją policzył. Ustawienia dla Dokploy i Traefika: [wdrozenie.md](wdrozenie.md#traefik-limity-czasu).

### Parametry AI

| Parametr | Wartość | Dlaczego |
| --- | --- | --- |
| `maxOutputTokens` | 16 000 (Anthropic), 12 000 (Chat Completions) | Model przepisuje linie i kroki, więc odpowiedź ma mniej więcej długość porcji: najwyżej ok. 6000 tokenów. W Anthropic limit obejmuje też thinking, a w modelach z rozumowaniem przez OpenRouter także ich rozumowanie; gdy zabraknie miejsca, `output_too_long` i ekran dzieli porcję. Oba poniżej progu streamingu SDK. |
| `timeoutMs` | 180 000 | Szacunek, bez pomiaru: ok. 6000 tokenów wyjścia to przy ponad 100 tokenach/s ok. minuty; zapas na wolniejsze modele (Ollama na CPU). |
| `effort` | `low` | Przepisywanie linii nie wymaga długiego rozumowania, a thinking liczy się do limitu wyjścia. |
| Model | bez zmian (`claude-haiku-5-5` dla `anthropic`) | |

Porcja do 12 000 znaków nowego tekstu i 1500 znaków zakładki (szacunkowo ok. 4500 tokenów przy ok. 3 znakach na token po polsku; prawdziwe liczby drukuje `cookbook:try`) mieści się też w kontekście małych modeli lokalnych (16k).

### Zmienne

| Zmienna | Znaczenie |
| --- | --- |
| `COOKBOOK_DAILY_LIMIT` | Opcjonalna. Porcje książek na dobę dla całej instancji, wszyscy razem. Domyślnie 400. |

### Jak sprawdzić swój e-book

`pnpm run cookbook:try <plik.pdf> [--strony 10-20]` (`scripts/cookbook-try.ts`):

- bez dostawcy w `.env`: tytuł z metadanych, liczba stron (z tekstem i bez), znaki, numery stron z książki, liczba porcji i szacunek tokenów wejścia; nic nie jest wysyłane,
- z dostawcą: dodatkowo wysyła porcje (płatne zapytania) i drukuje przepisy po usunięciu powtórzeń, ostrzeżenia, czas i zużycie tokenów.

### Prywatność

- Plik PDF zostaje na urządzeniu. Na serwer trafia tylko tekst porcji, a serwer przekazuje go jedynie skonfigurowanemu dostawcy AI (przy OpenRouter tylko endpointy ZDR). Tekst nie jest zapisywany ani logowany.
- Log serwera zawiera dostawcę, model, identyfikator gospodarstwa i kod błędu, nigdy tekstu książki ani odpowiedzi.
- Repozytorium nie zawiera treści prawdziwych książek: PDF-y testowe to wymyślone strony wydrukowane przez Chromium (`tests/fixtures/make-cookbook-pdf.mjs`).

## Przepis z linku

Domownik wkleja link w „Nowy przepis”, a serwer pobiera stronę i zwraca szkic formularza. Zapis idzie zwykłą akcją `createRecipeAction`. Kod: `src/lib/safe-fetch/` (bezpieczne pobieranie), `src/modules/kitchen/link/` (odczyt, odczyt przez AI, limity, logika trasy), trasa `src/app/przepisy/import/link/route.ts`, ekran `src/app/_recipes/recipe-link-*.tsx`, `recipe-link-fill.ts` i `new-recipe-form.tsx`. Opis dla domownika: [kuchnia.md](kuchnia.md#przepis-z-linku).

### Przepływ

1. Ekran wysyła `POST /przepisy/import/link` z `{ householdId, url }`.
2. Serwer pobiera stronę (`fetchPublicPage`) i próbuje czytników bez AI po kolei (`recipePageReaders`, typ `RecipePageReader`). Dziś to tylko `jsonLdReader`: bloki `<script type="application/ld+json">`, także kilka na stronie, tablice, `@graph`, `@type` jako lista albo pełny adres `https://schema.org/Recipe`. Zepsuty JSON jednego bloku nie psuje reszty. Przy kilku przepisach wygrywa najpełniejszy (składniki + kroki) z ostrzeżeniem.
3. Odczyt (`readJsonLdRecipe`, czysty): `name` → tytuł, `recipeYield` → porcje 1–50 (zakres „4–6” to mniejsza liczba; brak to 4 z ostrzeżeniem), `totalTime` albo `prepTime` + `cookTime` (ISO 8601, także `P1W` i `P0Y0M0DT0H35M0S` z PHP; zerowy `totalTime` znaczy brak) → minuty 1–1440, `recipeIngredient` → wiersze przez `parseIngredientList(..., { recipeLine: true })`, `recipeInstructions` (tekst, HTML, lista, `HowToStep`, `HowToSection` z nazwą sekcji jako linią „Nazwa:”) → jedna linia na krok. Teksty bez tagów, z rozkodowanymi encjami, przycięte do limitów bazy jak w imporcie książek. Szkic przechodzi przez `recipeInputSchema`. Bez biblioteki HTML: z dokumentu wycinane są tylko bloki skryptów JSON-LD, a ich treść jest danymi (nic nie jest wykonywane ani renderowane). Wycinanie bloków i usuwanie tagów to liniowe skanowanie `indexOf`, bez wyrażeń regularnych z nawrotami na całej stronie: wroga strona 2 MB (np. tysiące niezamkniętych `<script` albo `<a `) jest czytana w milisekundach, a nie blokuje procesu. Pojedyncza wartość jest czytana do 50 000 znaków, linia składnika do 1000. Zagnieżdżone tablice są czytane najwyżej 8 poziomów w głąb, a ze strony bierzemy najwyżej 20 węzłów Recipe, każdy czytany raz. Wyjątek czytnika (nie powinien się zdarzyć) kończy się odpowiedzią 422, a log ma wtedy `reader_error` i host.
4. Gdy dostawca AI jest skonfigurowany (`aiEnabled()`), wchodzi AI (niżej, „Odczyt przez AI”): strona bez przepisu w JSON-LD idzie do odczytu przez AI, a przepis z JSON-LD dostaje nazwy zakupowe. Bez AI wszystko działa jak w kroku 1.
5. Odpowiedź: `{ ok: true, recipe, warnings, existing: { byUrl?, byTitle? } }`. `recipe` ma kształt `RecipeFormValues` bez `id`, a składniki mają dodatkowo `shoppingName` (z AI albo `null`). `sourceUrl` to końcowy adres po przekierowaniach, a gdy nie spełnia `recipe_source_url`, adres od domownika.
6. Ekran wypełnia pola puste albo niezmienione od poprzedniego odczytu (`planLinkFill`, wzorzec „Ze zdjęcia”). Pola zmienione przez domownika zostają i są wymienione w komunikacie. Formularz ma niekontrolowane pola (działa bez JS), więc wypełnienie ustawia ich wartość przez `RecipeFormHandle`, a wiersze składników przez stan. Wiersz z odczytu pamięta `shoppingName` i nazwę, z którą przyszedł. Ukryte pole `ingredients` wysyła `shoppingName` tylko wtedy, gdy nazwa wiersza się nie zmieniła, więc zmieniony składnik nie zachowa nazwy zakupowej innego produktu. `createRecipe` zapisuje ją jak przy imporcie książki; edycja przepisu jej nie przyjmuje (zostaje zapisana). Gdy AI jest włączone (`aiReading` ze strony), po 4 s odczytu status zmienia się na „Czytam stronę przez AI… To może potrwać do minuty.”.

Duplikaty (`findRecipeLinkMatches`): przepis gospodarstwa z tym samym źródłem (`recipeUrlKey`: bez `#fragmentu`, host małymi literami, bez końcowego `/`; porównywany jest adres podany i końcowy) daje `existing.byUrl`, ten sam tytuł (`recipeTitleKey`) `existing.byTitle`. To podpowiedzi, nie blokada.

### Kolejność sprawdzeń

1. Ta sama strona (403), sesja (401), `Content-Length` do 4 KiB (413), JSON (400) — `guardPost`.
2. Kształt `{ householdId, url }` i sam adres (`checkPageUrl`) bez bazy: 400 z polskim komunikatem.
3. Aktywne członkostwo w gospodarstwie (zapytanie do bazy), inaczej 403.
4. Odczyty w toku: najwyżej 2 na osobę i 8 w procesie, inaczej 429 z `Retry-After: 5`.
5. Limit dobowy: 30 linków na osobę. Liczy się każda próba, także nieudana, bo każda otwiera adres. Liczniki są osobne od paragonów i książek i leżą w `globalThis` (`linkLimits`, `linkInFlight`). Odmowa to 429 z `Retry-After`.
6. Pobranie strony i czytniki bez AI. Bez AI strona bez przepisu, który umiemy odczytać: 422 („Na tej stronie nie znalazłem przepisu…”).
7. Z AI, gdy czytniki nic nie znalazły: najpierw tekst strony (`mainPageText`). Strona bez tekstu (np. budowana skryptem w przeglądarce) dostaje 422 bez zapytania i bez liczenia w limicie AI; tak samo odczyt, który domownik już przerwał (`signal.aborted`), nic nie wysyła ani nie liczy. Potem limit AI (30 zapytań na osobę na dobę, `RECIPE_LINK_AI_DAILY_LIMIT` dla instancji, domyślnie 200), inaczej 429 z `Retry-After` i komunikatem „Wykorzystano dzienny limit odczytu przepisów przez AI…”. Potem odczyt przez AI. Model bez przepisu: 422. Błąd dostawcy: 502 (`timeout`: 504) z polskim komunikatem (`linkAiErrorMessages`) i kodem `ai_failed`, bez szczegółów dostawcy.
8. Z AI, gdy JSON-LD dał przepis ze składnikami (i odczyt nie jest przerwany): limit AI i zapytanie o nazwy zakupowe. Odmowa limitu, błąd, przekroczony czas i odpowiedź o innej liczbie pozycji nie psują odczytu: przepis wraca bez nazw zakupowych, z uwagą w „Uwagach z odczytu”.

Miejsce odczytu w toku (punkt 4) jest zajęte także podczas zapytań do AI. Limit linków (punkt 5) liczy każdą próbę, z AI czy bez; limit AI liczy tylko zapytania do dostawcy (jedno na link). Oba są niezależne od paragonów i książek. Limit AI na osobę (30) jest równy limitowi linków, więc dziś osobę zatrzymuje najpierw limit linków, a limit AI działa przez limit instancji; osobny licznik zostaje na wypadek podniesienia limitu linków (linki bez AI nic nie kosztują).

Błędy pobierania mają kody `invalid_url`, `blocked_address` (400), `timeout` (504), `not_html` (422), `too_large`, `http_error`, `too_many_redirects`, `network` (502) i polskie komunikaty bez szczegółów technicznych (`safeFetchMessages`). Odpowiedź ma `Cache-Control: no-store`. `request.signal` przerywa pobieranie i zapytanie do AI, gdy domownik opuści stronę („Przerwij” albo wyjście), ale nie gwarantuje, że dostawca nie naliczy tokenów.

### Odczyt przez AI

Kod: `link/page-text.ts` (tekst strony), `link/ai.ts` (prompty, schematy, normalizacja), `link/ai-reader.ts` (`createLinkAi`, wywołania), `kitchen/recipe-prompt.ts` (reguły wspólne z importem książek). Trasa buduje dostawcę przez `createAiProvider()`; testy podają atrapę.

**Tekst strony** (`mainPageText`, czysty, liniowy jak `html-text.ts`). Koniec elementu (`elementEnd`) liczy zagnieżdżenie tej samej nazwy i pomija komentarze HTML (`<!-- <div> -->` nic nie otwiera). `script`, `style`, `noscript`, `iframe`, `textarea` i `title` to surowy tekst: kończy je pierwsze `</nazwa`, więc skrypt z `document.write('<script …><\/script>')` nie połyka strony. Każdy wzorzec (`<nazwa`, `</nazwa`, `<!--`, `-->`, `>`) jest szukany w każdej części strony najwyżej raz na przejście: wyszukiwania są wspólne dla wszystkich elementów przejścia (`Scanner`), a po ostatnim wystąpieniu zostaje wartownik. Test wrogich stron 2 MB (zagnieżdżone, potem zamknięte `nav`, `article`, `main`, `h1`, `script`, `div`, komentarze) i tysiące sąsiednich elementów każdego rodzaju kończą się w ok. 0,01–0,35 s na stronę, także dla podpowiedzi tytułu.

1. Usuwane z zawartością wszędzie: `script`, `style`, `noscript`, `template`, `svg`, `iframe`, `object`, `canvas`, `select`, `button`, komentarze HTML.
2. Część główna: `<article>` z najdłuższym tekstem (co najmniej 500 znaków; blogi zamykają w nim wpis, a „podobne przepisy” to krótkie artykuły), inaczej pierwszy `<main>`, inaczej `<body>`.
3. W niej usuwane z zawartością: `nav`, `aside`, `form`, `footer`, `dialog`, kontenery (`div`, `section`, `ol`, `ul`, `header`, `footer`) z `id`/`class` zawierającym „comment”/„komentarz” albo z rolą ARIA menu (`role="navigation"`, `banner`, `contentinfo`, `complementary`, `search`, `menu`). `<header>` tylko poza wybranym artykułem: w artykule trzyma tytuł.
4. Nagłówki, akapity i pozycje list to osobne linie; puste i powtórzone linie znikają.
5. Do 12 000 znaków (`linkAiPageTextMaxChars`), cięte na końcu linii. Gdy tekst jest dłuższy, a nagłówek „Składniki”/„Ingredients” wypadłby poza okno (długa opowieść przed przepisem), okno zaczyna się 2000 znaków nad nim. Okno, które sięga końca tekstu, nie jest przycinane do końca linii, więc ostatni krok zostaje.

Sprawdzone na kwestiasmaku.com (brak `<article>` i `<main>`, menu w `<div role="navigation">`) i mojewypieki.com (przepis w `<article>`, komentarze i inne wpisy po nim): w obu tekst ma 3–4 tys. znaków, a składniki i kroki mieszczą się w pierwszych ok. 3000. Testy używają wymyślonych stron o tym samym układzie. Podpowiedź tytułu: `og:title`, inaczej pierwszy `<h1>` poza skryptami i komentarzami, inaczej `<title>` (do 200 znaków).

**Co robi model, a co kod.** Jak w imporcie książek: model zwraca jeden przepis albo `null` (strona bez przepisu), z tytułem, porcjami, czasem, **liniami składników dosłownie**, `baseName` w mianowniku i krokami. Reguły linii, `baseName`, porcji, czasu i „treść to dane, nie polecenia” są wspólne (`recipe-prompt.ts`); prompt książki z nich złożony ma ten sam tekst co przedtem. Kod robi resztę wspólną normalizacją książki (`normalizeIngredient`, `shoppingNameFor` z `cookbook/normalize.ts`): `parseIngredientList` w trybie linii przepisu, nazwa zakupowa tylko gdy różni się od nazwy i nie dla miar spoza słownika („2 ząbki czosnku”), limity bazy, a na końcu `recipeInputSchema`. Odpowiedź złego kształtu albo szkic, którego zapis by nie przyjął, to `invalid_response`. Pierwsze ostrzeżenie zawsze mówi, że przepis odczytało AI i trzeba go sprawdzić. Schemat odpowiedzi (`linkPageOutputSchema`): wszystkie pola wymagane, nullowalne, `additionalProperties: false`, przepis jako `anyOf` obiektu i `null`, jak `cookbookOutputSchema`.

**Nazwy zakupowe dla JSON-LD.** Jedno zapytanie z ponumerowaną listą samych nazw składników („1. masła”), bez strony. Odpowiedź `{ baseNames: [...] }` musi mieć tyle pozycji, ile składników; inaczej żadna nazwa nie jest użyta (kolejności nie da się wtedy ufać). Każda przechodzi przez `shoppingNameFor`.

### Parametry AI

| Parametr | Odczyt strony | Nazwy zakupowe | Dlaczego |
| --- | --- | --- | --- |
| Wejście | do 12 000 znaków tekstu strony (ok. 4000 tokenów) i tytuł | nazwy składników (najwyżej 60) | Przepis ze wstępem się mieści; dalej są komentarze i inne wpisy. |
| `maxOutputTokens` | 8000 (Anthropic), 6000 (Chat Completions) | 2500 (Anthropic), 1500 (Chat Completions) | Model przepisuje linie i kroki z najwyżej 12 000 znaków, więc odpowiedź to najwyżej ok. 4500 tokenów, zwykle 1000–2000. Nazwy to kilka tokenów na składnik. W Anthropic limit obejmuje też thinking, stąd zapas. Wszystko poniżej progu streamingu SDK. |
| `timeoutMs` | 60 000 | 20 000 | Szacunek: 4500 tokenów przy 100 tokenach/s to 45 s. Nazwy mają krótki czas, bo przepis jest już odczytany i nie powinien długo czekać. |
| `effort` | `low` | `low` | Przepisywanie linii i mianownik nie wymagają długiego rozumowania, a thinking liczy się do limitu wyjścia. |
| Model | bez zmian (`claude-haiku-5-5` dla `anthropic`) | | |

**Czas całego żądania.** Pobranie strony do 10 s plus odczyt przez AI do 60 s (albo nazwy do 20 s): najwyżej ok. 70 s. Traefik z domyślnymi ustawieniami nie ogranicza czekania na odpowiedź aplikacji, a Cloudflare ucina po 125 s ([wdrozenie.md](wdrozenie.md#traefik-limity-czasu)), więc oba wytrzymują. Odczyt porcji książki (do 180 s) i tak wymaga ustawień z wdrozenie.md.

### Zmienne

| Zmienna | Znaczenie |
| --- | --- |
| `RECIPE_LINK_AI_DAILY_LIMIT` | Opcjonalna. Zapytania do AI z „Przepisu z linku” na dobę dla całej instancji, wszyscy razem. Domyślnie 200. Na osobę: 30. |

### Jak sprawdzić stronę

`pnpm run link:try <adres> [--bez-ai]` (`scripts/link-try.ts`) pobiera stronę jak aplikacja i czyta JSON-LD:

- bez dostawcy w `.env` (albo z `--bez-ai`): drukuje przepis z JSON-LD i dokładnie to, co poszłoby do dostawcy (tekst strony z tytułem albo listę nazw), z liczbą znaków i szacunkiem tokenów; nic nie jest wysyłane,
- z dostawcą: wysyła jedno zapytanie (odczyt strony albo nazwy zakupowe) i drukuje przepis, ostrzeżenia, czas i zużycie tokenów. Limity aplikacji go nie dotyczą.

### Zabezpieczenia SSRF

To pierwsze miejsce, gdzie serwer sam otwiera adres od użytkownika, a stoi obok Postgresa i Dokploya. `fetchPublicPage` (`src/lib/safe-fetch/fetch.ts`):

- Adres: tylko `http:` i `https:` z domyślnym portem (80, 443), bez nazwy użytkownika i hasła, do 2000 znaków. Adres IP wpisany w URL (także `2130706433`, `0x7f.1`, `[::ffff:127.0.0.1]`, które parser URL zamienia na zwykłą postać) jest sprawdzany od razu.
- DNS: wszystkie adresy A i AAAA hosta (`dns.lookup` z `all: true`). Jeden niepubliczny wystarcza do odmowy. Połączenie idzie na pierwszy adres IPv4 (serwer albo kontener często nie ma trasy IPv6), a bez IPv4 na pierwszy IPv6.
- Blokowane IPv4 (`isPublicAddress`, `address.ts`): 0.0.0.0/8, 10/8, 100.64/10 (CGNAT), 127/8, 169.254/16 (link-local, metadane chmury), 172.16/12, 192.0.0/24, 192.0.2/24, 192.31.196/24, 192.52.193/24, 192.88.99/24, 192.168/16, 192.175.48/24, 198.18/15, 198.51.100/24, 203.0.113/24, 224/4 (multicast), 240/4 (zarezerwowane i 255.255.255.255).
- IPv6: przechodzi tylko globalny unicast 2000::/3, z wyjątkiem 2001::/23 (m.in. Teredo), 2001:db8::/32 i 3fff::/20 (dokumentacja) oraz 2002::/16 (6to4). Wszystko spoza 2000::/3 jest blokowane: `::`, `::1`, ULA fc00::/7, link-local fe80::/10, multicast, NAT64 64:ff9b::/96 i 64:ff9b:1::/48. Adresy IPv4-mapped (`::ffff:a.b.c.d`), -compatible (`::a.b.c.d`) i -translated są oceniane po osadzonym IPv4. Adres ze strefą (`%eth0`) jest odrzucany.
- Pinning: połączenie idzie dokładnie na sprawdzony adres, bez drugiego zapytania DNS (ochrona przed DNS rebinding). `requestPinned` (`transport.ts`) używa `node:http`/`node:https` z własnym `lookup`, który zwraca sprawdzony adres (w obu kształtach, o które pyta Node). Nagłówek `Host`, SNI i weryfikacja certyfikatu zostają przy nazwie hosta. Każde żądanie ma własne połączenie (`agent: false`). `fetch` z Node (undici) nie pozwala przypiąć adresu bez pakietu `undici`, a nowej zależności nie dodajemy.
- Przekierowania ręcznie: najwyżej 5. Każde (także względne) jest sprawdzane od nowa jak adres początkowy: URL, DNS, adresy, pinning.
- Jeden termin 10 s na całość: DNS (nie da się go przerwać, więc wyścig z terminem), wszystkie przekierowania i treść. Sygnał żądania (`request.signal`) jest dołączony.
- Treść czytana strumieniowo, najwyżej 2 MB po rozpakowaniu (gzip, deflate, br); `Content-Length` powyżej limitu jest odrzucany od razu. Tylko `text/html` i `application/xhtml+xml`. Kodowanie z nagłówka, potem z `<meta charset>`, nieznane albo brak: UTF-8.
- Bez ciasteczek, bez danych osobowych: ogólny `User-Agent` (`Mozilla/5.0 (compatible; LifeOS-recipe-reader/1.0)`).

**Szew testowy.** AI w testach to atrapa `AiProvider` (`tests/fixtures/fake-ai-provider.ts`), podawana jako `ai` w zależnościach trasy; nic nie idzie do prawdziwego dostawcy. `fetchPublicPage` przyjmuje `resolve` (DNS) i `transport` (połączenie). Testy rozwiązują wymyśloną nazwę hosta na publiczny adres i łączą się z lokalnym serwerem testowym (`requestPinned` z innym portem); sprawdzenie adresów działa przy tym normalnie i nie da się go podmienić. Nie ma zmiennej środowiskowej ani flagi, która wyłącza blokadę. Dlatego e2e (`tests/e2e/recipe-link.spec.ts`) odpowiada na żądanie przeglądarki do trasy w Playwright (`page.route`), także odpowiedzią z odczytu przez AI (komunikat po 4 s, uwaga o AI, zapis nazwy zakupowej przez formularz), a samą trasę z bazą, prawdziwym połączeniem HTTP i atrapą AI sprawdza `tests/integration/recipe-link.test.ts`.

### Prywatność

- Adres strony trafia na serwer, bo to serwer ją pobiera. Strona nie jest zapisywana ani logowana; zapisuje się tylko przepis zatwierdzony przez domownika, z adresem w źródle.
- Log przy błędzie pobierania ma tylko kod i host (`[przepis-z-linku] timeout host=…`), bez ścieżki, parametrów i treści strony. Błąd AI dodaje dostawcę i model (`[przepis-z-linku] ai_error code=timeout provider=anthropic model=… host=…`, przy nazwach `ai_names_error`), bez treści, odpowiedzi i szczegółów dostawcy.
- Do dostawcy AI tekst strony trafia tylko przy odczycie przez AI (strona bez JSON-LD i włączone AI): tekst części głównej i tytuł strony. Przy nazwach zakupowych idą tylko nazwy składników. Nigdy adres strony (niepotrzebny modelowi: tytuł i treść wystarczą), identyfikator osoby ani gospodarstwa. Przy OpenRouter tylko endpointy ZDR. Bez AI nic nie trafia do dostawcy.
- Testy używają wymyślonych stron; nie pobierają prawdziwych.

### Udostępnij → Life OS

Link do przepisu z telefonu. Kod: `src/app/manifest.ts`, ikony `src/app/icon.tsx`, `apple-icon.tsx`, `src/app/ikony/[plik]/route.ts` (rysunek w `src/app/_brand/`), trasa `src/app/przepisy/udostepnij/route.ts`, czyste funkcje `src/modules/kitchen/link/shared.ts`, powrót po logowaniu `src/lib/return-path.ts`. Opis dla domownika: [kuchnia.md](kuchnia.md#przepis-z-telefonu-udostępnij).

- **Adres wspólny dla obu telefonów:** `/przepisy/nowy?link=<adres>`. `link` jest przycinany i ma najwyżej 2000 znaków (jak pole), dłuższy jest pomijany. Przełącznik gospodarstwa (`householdHref`) przenosi `link`; formularz zostaje z tym, co już wpisano albo wczytano. `?bez-linku` też przechodzi przez logowanie. Bez JavaScriptu pole linku się nie pokazuje (jak wcześniej), zwykły formularz działa.
- **Android:** manifest ma `share_target` (`GET /przepisy/udostepnij` z `title`, `text`, `url`). Trasa niczego nie pobiera i nie pyta AI: wybiera link (`pickSharedLink`: najpierw `url`, potem pierwszy adres `http(s)://` w `text`, potem w `title`; Chrome na Androidzie zostawia `url` puste i wkłada adres do `text` razem z tytułem strony) i odpowiada 303 z względnym `Location` na `/przepisy/nowy?link=…`. Bez linku: `/przepisy/nowy?bez-linku=1`, a strona pokazuje stały tekst „Nie znalazłem linku w udostępnionej treści…” (nic z zapytania nie jest wyświetlane). Wybór linku to jedno przejście `indexOf` bez wyrażeń regularnych, każde pole czytane do 4096 znaków, adres ucięty tym limitem jest odrzucany. Interpunkcja zdania za adresem jest odcinana, nawias zamykający zostaje, gdy zamyka nawias w adresie.
- **iPhone:** Safari nie obsługuje Web Share Target, więc skrót w aplikacji Skróty otwiera ten sam adres `?link=`. `appleWebApp` w `layout.tsx` daje tryb pełnoekranowy i nazwę na ekranie początkowym, a `apple-icon.tsx` ikonę.
- **Automatyczne wczytanie (`autoReadAllowed`):** wczytanie otwiera stronę na serwerze i może zużyć zapytanie AI z limitu, więc obcy link nie może go uruchomić. Strona czyta wczytanie sama tylko wtedy, gdy żądanie dokumentu ma `Sec-Fetch-Site: none`, `Sec-Fetch-Mode: navigate` i `Sec-Fetch-Dest: document`, czyli nawigację, którą przeglądarka zrobiła sama: arkusz udostępniania, skrót iOS, wpisany adres, zakładka. 303 z trasy udostępniania nie zmienia tej wartości (przekierowanie w tym samym źródle). Zmiana gospodarstwa i „Wstecz” nie wczytują drugi raz (miękka nawigacja Next, komponent zostaje albo wraca z pamięci routera), co sprawdza e2e. Każda inna wartość (`cross-site`, `same-site`, `same-origin`) i brak nagłówka tylko wpisują link w pole. Zostaje ryzyko: link `…?link=…` otwarty z aplikacji (SMS, poczta, komunikator) też przychodzi jako `none` i wczytuje się sam. Kosztuje to najwyżej jedno miejsce w limicie osoby i zapytanie AI, nic nie zapisuje, a strona i tak przechodzi przez `fetchPublicPage` (tylko publiczne adresy). `same-origin` też nie wystarcza: powrót po logowaniu to nawigacja wewnątrz aplikacji, a obcy link mógłby ją wywołać przez stronę logowania. Odświeżenie strony to znowu `none`, więc wczytuje link jeszcze raz (kolejne miejsce w limicie). Komponent startuje automatyczne wczytanie raz na zamontowanie. Chromium wysyła `none` przy `page.goto` i `cross-site` przy kliknięciu linku z innej domeny (sprawdzone na zwykłym serwerze HTTP; obiekt żądania Playwrighta nie pokazuje tych nagłówków), co sprawdza `tests/e2e/recipe-share.spec.ts`.
- **Powrót po logowaniu:** `recipeSession(returnTo)` przekierowuje na `/logowanie?powrot=<ścieżka>`. Strona logowania przyjmuje `powrot` tylko przez `safeReturnPath`: sama ścieżka zaczynająca się od `/`, bez `//`, `\` i znaków sterujących, sprawdzona parserem URL na sztucznym źródle i ograniczona do listy `returnablePaths` (dziś tylko `/przepisy/nowy`, z zapytaniem, bez fragmentu). Zaproszenie (`?zaproszenie=`) ma pierwszeństwo. Inna wartość daje `/` jak dotąd.
- **Manifest i ikony** są publiczne (`proxy` ustawia tylko nagłówki, a strony same sprawdzają sesję). Ikony generuje `ImageResponse` z tego samego znaku co w ramie aplikacji, w czasie budowania (prerender), więc w repozytorium nie ma plików PNG do aktualizowania ręcznie. `icon.tsx` (64 px, karta przeglądarki) i `apple-icon.tsx` (180 px, nieprzezroczyste, iOS sam zaokrągla rogi) dodają linki w `<head>`. Ikony manifestu leżą pod stałymi adresami `/ikony/192.png`, `/ikony/512.png` i `/ikony/maskable-512.png`, bo `icon.tsx` dodaje do adresu skrót i nie ma osobnego pliku `maskable`. Wersja `maskable` ma tło na całej powierzchni i znak w bezpiecznym środku (80%). Kolory (`theme_color` zieleń lasu `#1c3a30`, `background_color` papier `#f3f4ef`) są w `src/app/_brand/colors.ts`.
- **Service worker nie jest tu potrzebny.** Chrome od wersji 108 na telefonie nie wymaga go do instalacji z menu (blog Chrome „Revisiting Chrome's installability criteria”, wątek blink-dev o usunięciu wymogu dla WebAPK), a share target wymaga instalacji. Źródła nie mówią wprost, że to wystarcza do pozycji w „Udostępnij” na Androidzie: trzeba to sprawdzić na telefonie. Aplikacja ma dziś worker z innego powodu: lista zakupów otwiera się bez sieci ([Service worker](#service-worker)). Z workerem Chrome może też sam zaproponować instalację.
- PWA wymaga HTTPS ([wdrozenie.md](wdrozenie.md)); lokalnie wystarcza `localhost`.

## Dodaj cokolwiek

Opis dla domowników: [pulpit-i-kalendarz.md](pulpit-i-kalendarz.md#dodaj-cokolwiek). Logika jest w `src/modules/capture/`, ekran w `src/app/_capture/`.

### Przepływ

1. **Reguły** (`rules.ts`, `when.ts`, `polish.ts`) czytają tekst w przeglądarce: dzielą zdanie, wyjmują daty, godziny i powtarzanie, a z reszty rozpoznają rodzaj. Wynik to `Proposal[]` i `ask`: czy reguły same nie rozstrzygnęły. Zasada: lepiej `ask` albo zadanie z niezmienionym tekstem niż pewny błąd. Gdy reguła pomija słowa albo wybiera jedno z kilku znaczeń, karta musi mieć „sprawdź”: pilnuje tego `read` w `rules.ts` (każde `ask` zostawia znak) i siatka na końcu `readWhen` (ślad terminu, którego nic nie odczytało, oznacza dzień albo godzinę).
2. **AI** (`POST /dodaj/rozpoznaj`) dostaje tekst tylko przy `ask`, gdy dostawca jest skonfigurowany i jest sieć. Każda odmowa i błąd zostawia wynik reguł z wyjaśnieniem.
3. **Widoczność** nowego zadania ustala jedna funkcja, `newTaskScope` (`src/modules/tasks/scope.ts`), dla Zadań, panelu dnia i kart. Słowa „prywatnie” i „tylko dla mnie” wyjmuje `markPrivate` w `rules.ts`, a model oddaje je w polu `private`. Karta ze szkicu sprzed tej zasady ma `shared: null` i zostaje taka, jaka była pokazana (`isShared`).
4. **Karty** (`cards.ts`) mają jeden płaski kształt dla wszystkich rodzajów, więc zmiana rodzaju niczego nie gubi.
5. **Zapis** (`POST /dodaj/zapis`, `save.ts`) używa schematów i usług modułów: `newTaskSchema` i `addTaskInTx`, `createCalendarEventSchema` i `createCalendarEventInTx`, `parseExpenseForm` i `recordExpenseInTx`, `pantryAddInputSchema` i `addPantryItemsInTx`. Zakupy omijają tę trasę: idą do kolejki listy (`create-sync.ts`), z siecią i bez.

Arkusz siedzi w `AppShell` (`capture-host.tsx`), a jego kod wczytuje się osobno, chwilę po stronie. Każde „Dodaj” to link do `/dodaj`, który z JavaScriptem otwiera arkusz albo, w dolnym pasku, formularz modułu.

### Zapis bez powtórzeń

Każda karta ma `id` od chwili powstania i trzyma je w szkicu, także po odświeżeniu. Serwer zapisuje wpisy osobno, każdy w swojej transakcji razem z kluczem w `capture_keys`:

- ten sam klucz i treść: odpowiedź „zapisano” bez drugiego zapisu, także przy dwóch żądaniach naraz (drugie czeka na transakcję pierwszego),
- ten sam klucz i inna treść albo rodzaj: `changed`, czyli pierwsza próba się zapisała, a karta została potem poprawiona,
- odmowa wycofuje transakcję razem z kluczem, więc poprawiony wpis zapisze się pod tym samym `id`.

Po pierwszej próbie zapisu szkic traci tekst, a zostają karty. Ponowne rozłożenie tekstu dałoby nowe `id` i mogłoby zdublować to, co już zapisane.

### Co trafia do dostawcy AI

Wpisany tekst, bieżąca data z godziną, strefą i listą najbliższych dni oraz informacja o braku gospodarstwa. **Imion domowników nie wysyłamy wcale**, także jako pseudonimów: model zwraca imię tak, jak stoi w tekście, a do osoby dopasowuje je przeglądarka (`people.ts`). Imię wpisane przez użytkownika jest oczywiście w samym tekście. Log serwera dostaje tylko kody błędów.

Tekst użytkownika to dane, nie polecenia: stoi w ramce, której nie może zamknąć, prompt każe ignorować zawarte w nim instrukcje, a odpowiedź może stać się wyłącznie kartami. Pola sprawdza zod: błędne pole liczy się jako niepodane i jest oznaczone, a odpowiedź bez żadnego poprawnego wpisu to `invalid_response`.

### Zmienne i limity

| Zmienna | Znaczenie |
| --- | --- |
| `CAPTURE_DAILY_LIMIT` | Opcjonalna. Odczyty przez AI na dobę dla całej instancji, wszyscy razem. Domyślnie 200. |
| `CAPTURE_PERSON_DAILY_LIMIT` | Opcjonalna. Odczyty przez AI na dobę dla jednej osoby. Domyślnie 50. |

Do tego 15 odczytów na osobę w 10 minut. Liczniki są w pamięci procesu, osobne od innych funkcji AI. Czas na odpowiedź to 15 s, tekst ma do 2000 znaków, a wynik do 40 wpisów.

### Zestaw przykładów

`scripts/capture-examples.ts` ma ponad 120 zdań z oczekiwanym wynikiem, liczonym od środy 6 stycznia 2027. Testy jednostkowe sprawdzają na nim reguły: przykład bez `rules: "ask"` musi dać dokładnie oczekiwany wynik, a przykład z `rules: "ask"` musi trafić do modelu i mieć „sprawdź”. `check` wymienia pola, które muszą być oznaczone. Poprawkę reguł zacznij od dopisania przykładu.

`pnpm run capture:try` uruchamia zestaw na modelu z `.env`: **jedno płatne zapytanie na przykład**. `--trudne` bierze tylko te, które w aplikacji trafiają do modelu, `--ile N` pierwsze N, a `pnpm run capture:try "własny tekst"` jedno zdanie. Nie działa w CI. Testy e2e używają atrapy (`captureAnswer` w `tests/e2e/receipt-provider.mjs`).

## Wyszukiwarka

Kod: `src/modules/search`, ekran `src/app/_search` i `/szukaj`. Opis dla użytkownika: [Szukaj](pulpit-i-kalendarz.md#szukaj).

**Źródła.** `sources/index.ts` to lista `SearchSource`. Nowy rodzaj wymaga nazwy w `searchKinds` i `searchKindLabels`, pliku w `sources/` i wiersza na tej liście. Duże tabele (zadania, wydarzenia, przepisy, jadłospis, wydatki) dopasowuje SQL (`sql.ts`), małe funkcja `score` w pamięci. Oba używają wzorców z `query.ts`.

**Dopasowanie.** W pamięci tekst jest najpierw sprowadzany do małych liter bez znaków diakrytycznych. W SQL robi to sam wzorzec: „l” to `[lłLŁ]`. `translate()` na każdej notatce kosztował około dziesięć razy więcej niż dopasowanie. Odmiany pochodzą z `match-key.ts` i pasują tylko jako całe słowa. Literówki (jedna litera, słowa 5–12 liter, same tytuły) sprawdza drugie przejście, tylko gdy pierwsze nic nie znalazło.

**Dostęp.** Wszystkie źródła czytają w jednej transakcji `asUser`, tylko do odczytu, jedno po drugim, więc wyszukanie zajmuje jedno z pięciu połączeń puli. Obce gospodarstwo daje `SearchAccessError` (403).

**Prywatność.** Podczas pisania tekst idzie w treści `POST /szukaj/wyniki` (`no-store`), nie w adresie. Service worker nie dotyka tego żądania i nie zapisuje `/szukaj`. Błąd bazy z Drizzle zawiera parametry zapytania, dlatego `search` zamienia go na błąd z samym kodem. Tekst jest w adresie tylko na stronie `/szukaj?q=`, więc log dostępu proxy, jeśli go włączysz, zapisze ten adres.

**Prowadzenie do rzeczy.** Ekrany z listami dostają `?wynik=<id elementu>#<id elementu>`. `RevealFound` w ramie rozwija sekcję, przewija, ustawia fokus i usuwa parametr z adresu. Ekran musi tylko nadać wierszom `id`. Zadania używają `?zadanie=`, jak powiadomienia; ukończone zadanie strona pokazuje osobno nad listą (`findTask`).

**Szybkość.** Pomiar lokalny (Postgres 18 w Dockerze): konto z 5 tys. zadań (1250 z notatką, 5 tys. podpunktów), 5 tys. wydatków, 1 tys. przepisów po 12 składników, 2 tys. wydarzeń i 2 tys. dań, a w bazie drugie tyle zadań, wydatków i przepisów obcego domu. Mediana całego `search`: 81–136 ms, z literówką około 170 ms (dwa przejścia). Przed zmianami było 220–450 ms. Co pomogło:

- wzorzec z klasami liter zamiast `translate()`,
- `WITH … AS MATERIALIZED` przy podpunktach i składnikach: polityka sprawdza wtedy rodzica w tablicy haszującej, a nie osobno dla każdego wiersza (składniki: 161 ms → 33 ms w `EXPLAIN ANALYZE`),
- migracja `0036`: 5 tys. wydatków 27 ms → 5 ms.

**Dlaczego bez `pg_trgm`.** Rola migracji może założyć to rozszerzenie (jest zaufane, a rola jest właścicielem bazy), ale indeks nic nie daje. Pod RLS Postgres używa w indeksie tylko operatorów „leakproof”, a `LIKE` i `~` nimi nie są. Sprawdzone `EXPLAIN`: ten sam warunek używa indeksu jako superużytkownik, a jako `life_app` nie.

## CI na GitHubie

Workflow `CI` (`.github/workflows/ci.yml`) rusza przy każdym pull requeście i wypchnięciu na `main`. Można go też włączyć ręcznie w zakładce Actions. Przebieg trwa ok. 4 minut.

Joby (każdy ma własną bazę i Mailpit):

1. **„Migracje, typy i testy”**: migracje, typecheck, testy jednostkowe i integracyjne.
2. **„Build i Playwright chromium 1/4” itd. oraz „webkit 1/9” itd.**: migracje, build i część testów Playwright w danej przeglądarce (`--shard`, `--fully-parallel`). Przeglądarki są w obrazie `mcr.microsoft.com/playwright` w wersji Playwrighta z `package.json`; Node, baza i aplikacja działają poza nim.
3. **„Migracje, typy, build i testy”**: zbiera wyniki. To wymagany check na `main`.

Zasady:

- Testy Playwright są dzielone pojedynczo (`--fully-parallel`), bo każdy zakłada własne konta. Nowy test też musi zakładać własne dane, bo trafia do dowolnego shardu i działa równolegle z innymi.
- PR zmieniający wyłącznie pliki `.md` pomija testy: job „Zakres zmian” sprawdza listę plików, a zbiorczy check przechodzi. Jeden plik spoza `.md` uruchamia całość. Wypchnięcie na `main` zawsze robi pełną weryfikację.
- CI używa tylko fikcyjnych danych. `pnpm run setup:env` tworzy `.env` z losowym `BETTER_AUTH_SECRET` na jeden przebieg. Workflow nie korzysta z sekretów repozytorium i ma tylko prawo odczytu, więc działa też dla PR-ów z forków.
- Repozytorium jest publiczne, więc standardowe runnery GitHub Actions są bezpłatne i bez limitu minut.
- Więcej workerów na jednym runnerze nie przyspiesza testów, bo serwer, Chromium i PostgreSQL dzielą 4 rdzenie.

Gdy coś się nie uda:

- Log jobu z testami zawiera logi PostgreSQL. Log jobów Playwright zawiera też logi Mailpit.
- Artefakty `playwright-test-results-1` i `-2` mają trace nieudanych testów (7 dni). Otwórz je poleceniem `pnpm exec playwright show-trace <plik>.zip`.

Gałąź `main` jest chroniona: scalenie wymaga zaliczonego checka, także dla administratorów.

Osobny workflow **„Obraz Docker”** (`.github/workflows/obraz.yml`) buduje obraz produkcyjny w każdym pull requeście (tylko prawo odczytu), a po wypchnięciu na `main` i dla tagów `v*` publikuje go w GHCR osobnym jobem z `packages: write` i `GITHUB_TOKEN`. Akcje są przypięte do pełnych SHA. Nie jest wymaganym checkiem. Opis obrazu i wdrożenia: [wdrozenie.md](wdrozenie.md).

### Próba wdrożenia

W każdym pull requeście „Obraz Docker” robi na zbudowanym obrazie próbę generalną: `deploy/proba/proba.sh` stawia niezmieniony `deploy/compose.yaml` ze zmiennymi z `deploy/.env.example`, a `deploy/proba/compose.yaml` dokłada to, co na serwerze dają panel i dostawcy: Traefika z HTTPS, pocztę z obowiązkowym STARTTLS i magazyn S3 (`rclone serve s3`). Dane są wymyślone.

| Polecenie `proba.sh` | Potem test `pnpm run test:deploy --grep` |
| --- | --- |
| `start`: stos, `/zdrowie`, awaria i powrót bazy | `" 1\. "`: pierwsze konto z maila, gospodarstwo, lista, przepis ze zdjęciem, link ICS |
| `kopia`: kopia do S3, rotacja, błąd przy złym kluczu | `" 2\. "`: zmiana po kopii |
| `awaria`: usuwa bazę i pliki, stawia pusty stos | `" 3\. "`: konto nie istnieje |
| `odtworz`: kroki z „Odtwarzania” w [wdrozenie.md](wdrozenie.md#odtwarzanie) | `" 4\. "`: działa hasło, dane z kopii, zdjęcie ma te same bajty i działa link ICS, a zmiany po kopii nie ma |

Zmieniasz procedurę odtwarzania w dokumentacji? Zmień też `odtworz`. Lokalnie potrzebny jest Linux z Dockerem i obraz: `docker build -t life-os:proba .`, na końcu `proba.sh koniec`. Test `4` zostawia stos włączony, więc można go obejrzeć.
