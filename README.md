# Life OS 0.1.0

Pierwsza działająca wersja lokalna. Załóż konto i dodaj prywatne zadanie. Po utworzeniu gospodarstwa możesz dodawać też zadania wspólne. Zaplanuj dzień, ukończ zadanie lub przywróć je do zrobienia. PostgreSQL zachowuje zmiany po odświeżeniu i ponownym zalogowaniu.

## Uruchomienie na Windowsie

Potrzebujesz Node.js 24, pnpm 11.25.0 i uruchomionego Docker Desktop z kontenerami Linux. Polecenia wykonaj w PowerShellu, w folderze projektu.

```powershell
pnpm install --frozen-lockfile
pnpm run setup:env
docker compose up -d --wait db
pnpm run db:migrate
pnpm dev
```

Otwórz [http://localhost:3000](http://localhost:3000). Wybierz „Utwórz konto” i użyj danych testowych. Do zatrzymania aplikacji użyj Ctrl+C, a do zatrzymania bazy `docker compose stop db`. Dane pozostają w wolumenie Compose.

## Co obejmuje wersja 0.1.0

- Next.js App Router, TypeScript, PostgreSQL, Drizzle i Better Auth z Organization Plugin. Aplikacja używa osobnych połączeń do logowania i zapisu zadań. Migracje mają własną rolę.
- Konto daje dostęp do przestrzeni prywatnej od razu. Organizacja jest gospodarstwem. Dostęp do gospodarstwa ustala aktualne członkostwo Better Auth.
- Zadanie dziedziczy widoczność z listy. Na start przypada jedna lista na konto i jedna na gospodarstwo. Aplikacja weryfikuje zakres na serwerze, a PostgreSQL dodatkowo stosuje Row-Level Security. Zmiana statusu nie zmienia właściciela ani listy.
- Ekran nawiązuje do Rytmu II. Szczegóły wyglądu całej aplikacji pozostają do ustalenia.

Wersja służy do pracy lokalnej. Zaproszenie drugiej osoby i cofnięcie dostępu są pokryte testem Better Auth, a interfejs zaproszeń, wysyłka poczty, weryfikacja adresu i reset hasła należą do kolejnego etapu. Plan tygodnia, budżet i wykresy pozostają w projekcie UI. Przed pilotażem z danymi osobistymi potrzebna jest weryfikacja konfiguracji hostingu, poczty i dostępu do bazy.

## Weryfikacja

```powershell
pnpm run typecheck
pnpm test
pnpm run test:integration
pnpm run build
pnpm exec playwright install chromium
pnpm run test:e2e
```

Testy integracyjne i przeglądarkowe wymagają zmigrowanej bazy i tworzą fikcyjne konta oraz zadania. Użyj bazy przeznaczonej na testy. Do testu Playwright zwolnij port 3000, ponieważ runner uruchamia zbudowaną aplikację.

Test integracyjny weryfikuje prywatność zadań, dostęp współdomownika i izolację od obcego gospodarstwa, także w zapytaniach wykonywanych bezpośrednio przez rolę aplikacji. Sprawdza też odebranie członkostwa przy ważnej sesji i czyszczenie kontekstu użytkownika po transakcji.

## Następny etap

1. Zaproszenie drugiej osoby, zarządzanie członkostwem i weryfikacja e-maila.
2. Wspólny miesięczny plan budżetu z osobnymi wpłatami każdej osoby i limitami kategorii. Zakres ewidencji rzeczywistej puli i korekt wymaga decyzji opisanych w projekcie finansów.
3. Rejestrowanie kosztów, historia i porównanie wydatków z planem na rzeczywistych danych gospodarstwa.

[Technical Foundation v1.0](https://docs.google.com/document/d/14OiAR1G6j43y2NEpuTSEJg9v-VGCwgcxsY8jlg06eK4/edit) · [Database Design v1.2](https://docs.google.com/document/d/1-HoP4QaanKI9KvacDNmVJ73Kn5ycl2y_aAhqIlmGOpo/edit) · [Prototyp Rytm II z historią budżetu](https://chatgpt.com/library?file_id=libfile_efcc1ae5fd4c8191a7710a699a114472&account_id=personal)
