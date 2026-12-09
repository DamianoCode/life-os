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

## Dostawca AI

Funkcje AI (dziś odczyt paragonów, później import przepisów) używają jednego dostawcy skonfigurowanego przez właściciela instancji. Kod jest w `src/modules/ai/`, a każda funkcja ma własny moduł z promptem, schematem odpowiedzi i walidacją (np. `src/modules/budget/receipt/`).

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
- Duży `maxOutputTokens` w Anthropic bez streamingu działa tylko dzięki jawnemu `timeoutMs` (SDK bez timeoutu odmawia od ok. 21 tys. tokenów). Streaming zostaje na import przepisów, jeśli okaże się potrzebny.
- Adaptery: `openai-compatible.ts` (fetch, Chat Completions, `json_schema` strict, tryb OpenRouter) i `anthropic.ts` (oficjalne SDK, `output_config.format`, sprawdzanie `stop_reason`, typowane błędy SDK).
- `AiError` (`errors.ts`): kody `empty_input`, `file_unsupported`, `input_too_long` (tekst za długi dla modelu: `stop_reason: "model_context_window_exceeded"` w Anthropic, HTTP 400 `context_length_exceeded` w Chat Completions), `cancelled`, `timeout`, `refused`, `provider`, `invalid_response`, domyślny krótki komunikat po polsku i `detail` tylko do logu. Funkcja może podać własne teksty (`aiErrorMessage`); paragony mapują błąd na `ReceiptError` (`receiptErrorFromAi`).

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

Serwer zamienia jedno zdjęcie paragonu albo PDF faktury w szkic wydatku: sprzedawca, data zakupu, kwota brutto w groszach, waluta i propozycja kategorii. Nieczytelne pola zostają puste, a szkic ma listę ostrzeżeń po polsku. Szkic wypełnia formularz „Dodaj wydatek” w Budżecie, na Pulpicie i w propozycji wydatku po zakupach (przycisk „Ze zdjęcia”, opis dla domowników w [budzet.md](budzet.md#jak-dodać-wydatek-ze-zdjęcia)). Kod jest w `src/modules/budget/receipt/`.

Funkcja działa, gdy skonfigurowany jest [dostawca AI](#dostawca-ai) (`receiptExtractionEnabled()` = `aiEnabled()`). Moduł paragonów ma prompt, schemat odpowiedzi, normalizację szkicu, limity pliku, limiter i serwis, a model woła przez `src/modules/ai/` (`receipt/extractor.ts`).

### Zmienne

Dostawcę ustawiają zmienne `AI_*` (sekcja [Dostawca AI](#dostawca-ai)). Paragony mają jeszcze własny limit:

| Zmienna | Znaczenie |
| --- | --- |
| `RECEIPT_DAILY_LIMIT` | Opcjonalna. Odczyty na dobę dla całej instancji, wszyscy razem. Domyślnie 200. |

Parametry wywołania: limit 30 s (`receiptRequestTimeoutMs`), `maxOutputTokens` z mapy `receiptMaxOutputTokens` w `receipt/extractor.ts`: 2048 w Chat Completions (szkic to kilkadziesiąt tokenów, zapas na rozumowanie) i 4096 w Anthropic (obejmuje thinking), `effort: "low"`.

### Jak spróbować

1. Dopisz zmienne `AI_*` do `.env` (wzór w `.env.example`).
2. Uruchom `pnpm run receipt:try <plik>` ze zdjęciem (JPG, PNG, WebP) albo PDF.
3. Skrypt drukuje szkic, ostrzeżenia, czas i zużycie tokenów. Każde uruchomienie to płatne zapytanie do dostawcy (poza Ollamą).

### Route Handler odczytu

Przycisk „Ze zdjęcia” wysyła plik do `POST /budzet/paragon` (`src/app/budzet/paragon/route.ts`, logika w `receipt/http.ts` i `receipt/request.ts`). Odczyt niczego nie zapisuje: wydatek zapisuje dopiero `addExpenseAction` po potwierdzeniu.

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
8. Limity: na osobę (10 na 10 minut, 50 na dobę) i dla całej instancji (`RECEIPT_DAILY_LIMIT`, domyślnie 200 na dobę), bo każdy może założyć konto i gospodarstwo. Próba liczy się w obu tylko wtedy, gdy oba mają miejsce.
9. `readReceiptDraft`. Odpowiedź JSON (`Cache-Control: no-store`) ma tylko tekst pól formularza (kwota przez `inputAmount`), ostrzeżenia i warszawski dzień odczytu. Szczegóły błędu dostawcy nie trafiają do przeglądarki.

Kroki 4–9 mają wstrzykiwane zależności, więc testy jednostkowe nie potrzebują bazy ani dostawcy.

**Limiter w pamięci.** `receipt/rate-limit.ts` liczy próby w przesuwnym oknie w pamięci procesu. Wystarcza, bo aplikacja działa w jednym procesie. Ograniczenia: restart serwera zeruje liczniki, a kilka procesów lub instancji liczyłoby każda osobno. Przy skalowaniu trzeba przenieść licznik do bazy albo Redis.

**Przeglądarka.** Przycisk pojawia się tylko po uruchomieniu JavaScriptu i tylko gdy serwer ma dostawcę. Do HTML trafia tylko informacja, czy dostawca czyta PDF (pole `accept` i podpowiedź), bez nazwy dostawcy i modelu. Logika odczytu jest w `use-receipt-reader.ts` i `receipt-picker.tsx`. Zdjęcie jest zmniejszane przed wysłaniem (`receipt-image.ts`): najpierw wymiary z uwzględnieniem EXIF, potem dekodowanie od razu do rozmiaru docelowego (`createImageBitmap` z `resizeWidth`/`resizeHeight`), dłuższy bok do 2000 px, JPEG 0,85. Przeglądarka bez tych opcji dekoduje pełny rozmiar, a skaluje canvas. PDF idzie bez zmian. Gdy zmniejszanie się nie uda, idzie oryginał, jeśli mieści się w limicie. Plik bez typu dostaje typ z rozszerzenia. Stan odczytu (zaznaczone pola, ostrzeżenia, dzień odczytu) siedzi w szkicu formularza, jak reszta pól: w Budżecie i na Pulpicie w `sessionStorage`, w propozycji w Zakupach tylko w pamięci (`useFormDraft(..., { persist: false })`). Kolejny odczyt najpierw usuwa wartości poprzedniego, których domownik nie zmienił. Odczyt w toku jest przerywany (`AbortController`), gdy formularz znika. Spóźniona odpowiedź nie wypełnia wtedy szkicu ani nie przekierowuje po 401.

**Propozycja po zakupach.** `ShoppingList` przekazuje do `ExpenseForm` funkcję `shoppingReceipt` (`src/app/_shopping/receipt-suggestion.ts`, parametr `adapt` w `useReceiptReader`). Zmienia ona odpowiedź przed wpisaniem do szkicu: usuwa kategorię i dodaje uwagę „Paragon wygląda na kategorię X — sprawdź”, gdy nie jest to Żywność. Pomija też uwagi o pustym opisie i kategorii (stałe z `receipt/warnings.ts`), bo propozycja ma je wypełnione. Bez sprzedawcy opis wraca do „Zakupy spożywcze”. Sekcja propozycji ma `key` z licznikiem udanych „Wyczyść kupione”, więc każda propozycja montuje formularz od nowa: bez szkicu, odczytu i komunikatu poprzedniej. „Odrzuć szkic”/„Nie teraz” odmontowuje formularz, a szkic znika razem z nim.

**Inny miesiąc.** Ukryte pole `month` formularza idzie za datą zakupu (`expenseTargetMonth` w `src/app/budzet/receipt-fill.ts`), także poprawioną ręcznie. Za „dziś” formularz bierze późniejszy z dni: strony albo odczytu, więc formularz otwarty przed północą przyjmie paragon z nowego dnia. `addExpenseAction` nadal wymaga, żeby data należała do przesłanego miesiąca.

### Atrapa dostawcy w testach e2e

`playwright.config.ts` uruchamia dwa serwery: `tests/e2e/receipt-provider.mjs` (mały serwer HTTP udający Chat Completions) i aplikację z `AI_PROVIDER=openai-compatible`, `AI_BASE_URL` wskazującym na atrapę, `AI_MODEL=test` i syntetycznym `AI_API_KEY`. Klucz z `.env` nigdy nie trafia do atrapy: aplikacja dostaje klucz testowy, atrapa przyjmuje tylko jego, a jej własny proces ma pusty `AI_API_KEY`. Oba procesy dostają też puste stare `RECEIPT_PROVIDER/MODEL/API_KEY/BASE_URL`. Port atrapy to port aplikacji + 1010 (zmienna `PLAYWRIGHT_RECEIPT_PORT`).

- Atrapa wybiera odpowiedź po wymiarach zmniejszonego zdjęcia i odrzuca obraz, który nie jest JPEG o dłuższym boku 2000 px, więc test sprawdza też zmniejszanie i orientację EXIF.
- Daty odpowiedzi liczą się od `RECEIPT_MOCK_DAY`, ustalanego raz na cały przebieg, a testy otwierają ten miesiąc jawnie w adresie. Przejście przez północ nie zmienia wyników. Obrazki są syntetyczne (`tests/e2e/synthetic-image.ts`), w repozytorium nie ma prawdziwych paragonów. W `src/` nie ma kodu testowego.

### Bezpieczeństwo

- Przed wysłaniem serwer sprawdza typ pliku po pierwszych bajtach (JPG, PNG, WebP, PDF) i rozmiar (do 5 MB). Limity są w `limits.ts`.
- Odczyt ma limit 30 s, łącznie z pobraniem treści odpowiedzi, bez ponowień (zasady w [Bezpieczeństwo dostawcy](#bezpieczeństwo-dostawcy)).
- Plik nie jest nigdzie zapisywany.
- Treść dokumentu jest niezaufana. Do szkicu trafia tylko pięć pól po walidacji, a sprzedawca jest skracany do 160 znaków.
- Kwota jest przepisywana tylko w PLN (także „zł”, „złotych”). Waluta obca, podana symbolem lub słowem („€”, „Kč”, „euro”) albo nierozpoznana blokuje kwotę. Pusta waluta daje tylko ostrzeżenie „sprawdź, czy kwota jest w PLN”.
- Separator tysięcy jest przyjmowany tylko w pełnych grupach po 3 cyfry („1 234,56”), inaczej kwota zostaje pusta.
- Data starsza niż 12 miesięcy zostaje w szkicu z ostrzeżeniem. Data z przyszłości (czas warszawski) i kategoria spoza listy zostają puste.
- Użytkownik widzi krótkie komunikaty po polsku. Log serwera zawiera dostawcę, model, identyfikator gospodarstwa, kod błędu i status HTTP, nigdy klucza, pliku ani treści odpowiedzi.
- Pochodzenie żądania, sesję, rozmiar i członkostwo w gospodarstwie sprawdza Route Handler przed wywołaniem `readReceiptDraft`.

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
