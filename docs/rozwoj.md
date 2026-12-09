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
