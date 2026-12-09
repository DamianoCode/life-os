# Rozwój Life OS

[← README](../README.md)

Uruchomienie aplikacji opisuje [Szybki start w README](../README.md#szybki-start).

## Sprawdzenie zmian przed pull requestem

Uruchom w tej kolejności:

1. `pnpm run typecheck`
2. `pnpm test` (testy jednostkowe)
3. `pnpm run test:integration` (wymaga zmigrowanej bazy)
4. `pnpm run build`
5. `pnpm exec playwright install chromium` (tylko za pierwszym razem), potem `pnpm run test:e2e`

Przed testami:

- Testy integracyjne i Playwright tworzą fikcyjne konta i dane. Używaj bazy przeznaczonej na testy.
- Testy zaproszeń i odzyskiwania konta potrzebują działającego Mailpit. Domyślne API to `http://127.0.0.1:8025`. Przy innym porcie ustaw `MAILPIT_API_URL`.
- Zwolnij port 3000, bo Playwright sam uruchamia zbudowaną aplikację.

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

Testy integracyjne (`tests/integration`) sprawdzają te zakresy, także w zapytaniach wykonywanych bezpośrednio przez rolę aplikacji, oraz odebranie członkostwa przy ważnej sesji.

Nową migrację generuje `pnpm run db:generate`.

## Odczyt paragonów

Serwer zamienia jedno zdjęcie paragonu albo PDF faktury w szkic wydatku: sprzedawca, data zakupu, kwota brutto w groszach, waluta i propozycja kategorii. Nieczytelne pola zostają puste, a szkic ma listę ostrzeżeń po polsku. Szkic wypełnia formularz „Dodaj wydatek” (przycisk „Ze zdjęcia”, opis dla domowników w [budzet.md](budzet.md#jak-dodać-wydatek-ze-zdjęcia)). Kod jest w `src/modules/budget/receipt/`.

Funkcja jest domyślnie wyłączona. Aplikacja i CI działają bez tych zmiennych.

### Zmienne

| Zmienna | Znaczenie |
| --- | --- |
| `RECEIPT_PROVIDER` | `openrouter`, `openai-compatible` albo `anthropic`. Puste wyłącza funkcję. |
| `RECEIPT_API_KEY` | Klucz dostawcy. Wymagany dla `openrouter` i `anthropic`. |
| `RECEIPT_MODEL` | Model z obsługą obrazu. Wymagany dla `openrouter` i `openai-compatible`. Dla `anthropic` domyślnie `claude-haiku-5-5`. |
| `RECEIPT_BASE_URL` | Tylko `openai-compatible`, np. `http://localhost:11434/v1` (Ollama). Adres http(s) bez parametrów, fragmentu i danych logowania. |

Niepełna konfiguracja wyłącza funkcję i zostawia w logu serwera jeden wpis z powodem (bez klucza).

### Jak spróbować

1. Dopisz zmienne `RECEIPT_*` do `.env` (wzór w `.env.example`).
2. Uruchom `pnpm run receipt:try <plik>` ze zdjęciem (JPG, PNG, WebP) albo PDF.
3. Skrypt drukuje szkic, ostrzeżenia, czas i zużycie tokenów. Każde uruchomienie to płatne zapytanie do dostawcy (poza Ollamą).

### Akcja serwerowa

`readReceiptAction` (`src/modules/budget/receipt-action.ts`) obsługuje przycisk „Ze zdjęcia”. Niczego nie zapisuje: wydatek zapisuje dopiero `addExpenseAction` po potwierdzeniu.

1. Sesja. Bez niej przekierowanie do `/logowanie`, jak w innych akcjach.
2. Funkcja włączona (`receiptExtractionEnabled()`). Wyłączona: komunikat, bez zapytania do dostawcy.
3. Aktywne członkostwo w gospodarstwie (`is_household_member`).
4. `File.size`: plik niepusty i nie większy niż `receiptMaxBytes`, zanim serwer przeczyta bajty.
5. Typ po pierwszych bajtach. Zły plik nie zużywa limitu.
6. Limit na użytkownika (`receiptRateLimits` w `limits.ts`: 10 na 10 minut, 50 na dobę).
7. `readReceiptDraft`. Do przeglądarki wraca tylko tekst pól formularza (kwota przez `inputAmount`) i ostrzeżenia, nigdy szczegóły błędu dostawcy.

Logika kroków 2–7 jest w `receipt/request.ts` z wstrzykiwanymi zależnościami, więc testy jednostkowe nie potrzebują bazy ani dostawcy.

**Limiter w pamięci.** `receipt/rate-limit.ts` liczy próby w przesuwnym oknie w pamięci procesu. Wystarcza, bo aplikacja działa w jednym procesie. Ograniczenia: restart serwera zeruje liczniki, a kilka procesów lub instancji liczyłoby każda osobno. Przy skalowaniu trzeba przenieść licznik do bazy albo Redis.

**Rozmiar żądania.** Next przyjmuje domyślnie najwyżej 1 MB w ciele akcji serwerowej. `next.config.ts` ustawia `experimental.serverActions.bodySizeLimit` na `receiptMaxBytes` + 64 KiB (narzut multipart i pozostałe pola). Limit dotyczy wszystkich akcji. Inne akcje wysyłają dużo mniejsze dane i działają jak wcześniej. Import jadłospisu ma własny limit 256 KB.

**Przeglądarka.** Przycisk pojawia się tylko po uruchomieniu JavaScriptu i tylko gdy serwer ma dostawcę. Nazwa dostawcy i modelu nie trafia do HTML. Zdjęcie jest zmniejszane przed wysłaniem (`src/app/budzet/receipt-image.ts`): dłuższy bok do 2000 px, JPEG 0,85, orientacja z EXIF. PDF idzie bez zmian. Gdy zmniejszanie się nie uda, idzie oryginał, jeśli mieści się w limicie. Stan odczytu (zaznaczone pola, ostrzeżenia) siedzi w szkicu formularza w `sessionStorage`, jak reszta pól.

**Inny miesiąc.** Ukryte pole `month` formularza idzie za datą z paragonu (`expenseTargetMonth` w `src/app/budzet/receipt-fill.ts`). `addExpenseAction` nadal wymaga, żeby data należała do przesłanego miesiąca.

### Atrapa dostawcy w testach e2e

`playwright.config.ts` uruchamia dwa serwery: `tests/e2e/receipt-provider.mjs` (mały serwer HTTP udający Chat Completions) i aplikację z `RECEIPT_PROVIDER=openai-compatible`, `RECEIPT_BASE_URL` wskazującym na atrapę i `RECEIPT_MODEL=test`. Port atrapy to port aplikacji + 1010 (zmienna `PLAYWRIGHT_RECEIPT_PORT`). Atrapa wybiera odpowiedź po wysokości zmniejszonego zdjęcia i odrzuca obraz, który nie jest JPEG o szerokości 2000 px, więc test sprawdza też zmniejszanie. Obrazki są syntetyczne (`tests/e2e/synthetic-image.ts`), w repozytorium nie ma prawdziwych paragonów. W `src/` nie ma kodu testowego.

### Porównanie dostawców

| Dostawca | Koszt | Prywatność | PDF |
| --- | --- | --- | --- |
| Ollama lokalnie (`openai-compatible`) | 0 zł | dane zostają w domu | nie, tylko zdjęcia |
| OpenRouter (`openrouter`) | cena modelu bez narzutu, 5,5% opłaty przy zakupie kredytów ([FAQ](https://openrouter.ai/docs/faq)) | tylko endpointy Zero Data Retention | tak, jeśli model czyta PDF natywnie |
| Anthropic (`anthropic`) | [cennik Anthropic](https://platform.claude.com/docs/en/about-claude/pricing) | bezpośrednio u dostawcy modelu | tak |

- **Ollama**: jakość odczytu zależy od modelu i sprzętu. Potrzebny model z obsługą obrazu i structured outputs.
- **OpenRouter**: jeden klucz do wielu modeli, ceny na [liście modeli](https://openrouter.ai/models). Każde żądanie ma `provider: { zdr: true, require_parameters: true, allow_fallbacks: true }`, więc trafia tylko do [endpointów ZDR](https://openrouter.ai/docs/features/zdr) obsługujących structured outputs. `allow_fallbacks` to domyślne zachowanie OpenRouter, zapisane jawnie: gdy pierwszy endpoint zawiedzie, może odpowiedzieć kolejny. [Dokumentacja](https://openrouter.ai/docs/guides/routing/model-fallbacks) wycenia żądanie według modelu, który ostatecznie odpowiedział, i nie mówi o opłatach za nieudane próby. PDF idzie z silnikiem `native`, bo domyślny awaryjny OCR jest płatny i nie podlega ZDR. Model bez natywnej obsługi PDF zwróci błąd.
- **Anthropic**: oficjalne SDK, zawsze bezpośrednio do `api.anthropic.com` (bez `ANTHROPIC_BASE_URL`). Domyślnie najtańszy `claude-haiku-5-5` z `effort: "low"`. `RECEIPT_MODEL` pozwala wybrać `claude-sonnet-5-5` albo `claude-opus-5-5`, jeśli odczyt okaże się za słaby. Ceny w [cenniku Anthropic](https://platform.claude.com/docs/en/about-claude/pricing).

### Bezpieczeństwo

- Przed wysłaniem serwer sprawdza typ pliku po pierwszych bajtach (JPG, PNG, WebP, PDF) i rozmiar (do 5 MB). Limity są w `limits.ts`.
- Odczyt ma limit 30 s, łącznie z pobraniem treści odpowiedzi. Żaden adapter nie ponawia żądań, bo każde ponowienie to płatne wysłanie całego dokumentu.
- Plik nie jest nigdzie zapisywany.
- Treść dokumentu jest niezaufana. Do szkicu trafia tylko pięć pól po walidacji, a sprzedawca jest skracany do 160 znaków.
- Kwota jest przepisywana tylko w PLN (także „zł”, „złotych”). Waluta obca, podana symbolem lub słowem („€”, „Kč”, „euro”) albo nierozpoznana blokuje kwotę. Pusta waluta daje tylko ostrzeżenie „sprawdź, czy kwota jest w PLN”.
- Separator tysięcy jest przyjmowany tylko w pełnych grupach po 3 cyfry („1 234,56”), inaczej kwota zostaje pusta.
- Data starsza niż 12 miesięcy zostaje w szkicu z ostrzeżeniem. Data z przyszłości (czas warszawski) i kategoria spoza listy zostają puste.
- Użytkownik widzi krótkie komunikaty po polsku. Log serwera zawiera dostawcę, model, identyfikator gospodarstwa, kod błędu i status HTTP, nigdy klucza, pliku ani treści odpowiedzi. Logowanie SDK Anthropic jest wyłączone na stałe, także przy `ANTHROPIC_LOG=debug`.
- Sesję i członkostwo w gospodarstwie sprawdzi akcja serwerowa ekranu przed wywołaniem `readReceiptDraft`.
- Odpowiedź modelu jest ograniczona: `max_tokens` 2048 w Chat Completions (szkic to kilkadziesiąt tokenów, zapas na rozumowanie), 4096 w Anthropic (obejmuje thinking).

### Do zrobienia w kroku 2 (ekran)

- Next.js domyślnie przyjmuje w akcji serwerowej najwyżej 1 MB. Ustaw `serverActions.bodySizeLimit` na co najmniej 5 MiB plus narzut multipart i sprawdź `File.size` przed `arrayBuffer()`.
- Limit odczytów na użytkownika przed płatnym zapytaniem.
- Data ze szkicu spoza miesiąca formularza: formularz zapisuje tylko dni wybranego miesiąca.
- Decyzja o `allow_fallbacks` w OpenRouter (dziś router może spróbować kolejnego endpointu ZDR).

## CI na GitHubie

Workflow `CI` (`.github/workflows/ci.yml`) rusza przy każdym pull requeście i wypchnięciu na `main`. Można go też włączyć ręcznie w zakładce Actions. Przebieg trwa ok. 2,5 minuty.

Joby (każdy ma własną bazę i Mailpit):

1. **„Migracje, typy i testy”**: migracje, typecheck, testy jednostkowe i integracyjne.
2. **„Build i Playwright 1/2” i „2/2”**: migracje, build i połowa testów Playwright w Chromium (`--shard`, `--fully-parallel`).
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
