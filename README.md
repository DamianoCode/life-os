# Life OS 0.1.0

Pierwsza działająca wersja lokalna. Załóż konto i dodaj prywatne zadanie. Po utworzeniu gospodarstwa możesz dodawać też zadania wspólne. Zaplanuj dzień, ukończ zadanie lub przywróć je do zrobienia. PostgreSQL zachowuje zmiany po odświeżeniu i ponownym zalogowaniu.

## Uruchomienie na Windowsie

Potrzebujesz Node.js 24, pnpm 11.25.0 i uruchomionego Docker Desktop z kontenerami Linux. Polecenia wykonaj w PowerShellu, w folderze projektu.

```powershell
pnpm install --frozen-lockfile
pnpm run setup:env
docker compose up -d --wait db mailpit
pnpm run db:migrate
pnpm dev
```

Otwórz [http://localhost:3000](http://localhost:3000). Wybierz „Utwórz konto” i użyj danych testowych. Jeśli masz już plik `.env`, skopiuj do niego `SMTP_URL` i `MAIL_FROM` z `.env.example`. Do zatrzymania aplikacji użyj Ctrl+C, a do zatrzymania bazy i skrzynki `docker compose stop db mailpit`. Dane bazy pozostają w wolumenie Compose.

## Zaproszenie do gospodarstwa

1. Utwórz gospodarstwo, rozwiń „Domownicy i zaproszenia” i podaj testowy adres e-mail drugiej osoby.
2. Otwórz wiadomość w lokalnej [skrzynce Mailpit](http://localhost:8025). Otwórz link w osobnym profilu przeglądarki lub oknie prywatnym. Zaloguj się lub utwórz konto na zaproszony adres.
3. Wyślij link potwierdzający adres, odbierz go w Mailpit i otwórz w tej samej sesji. Wybierz „Dołącz do gospodarstwa”.
4. Właściciel może anulować oczekujące zaproszenie lub usunąć domownika. Odebranie członkostwa działa przy następnym żądaniu. Prywatne zadania i sesja pozostają dostępne.

Zaproszenie wygasa po 48 godzinach, a link potwierdzający adres po godzinie. Ponowne wysłanie na ten sam adres odświeża oczekujące zaproszenie. Mailpit przechwytuje pocztę lokalnie i nie dostarcza jej na zewnętrzne adresy.

## Miesięczny plan budżetu

Z widoku gospodarstwa otwórz „Plan budżetu”, wybierz miesiąc i zapisz planowane wpłaty domowników oraz limity kategorii. Zapisany plan pokazuje sumę wpłat, sumę limitów i różnicę między nimi. Kwoty przyjmują przecinek lub kropkę i są zapisywane w groszach. Domyślny miesiąc jest liczony w strefie Europe/Warsaw.

Oboje domownicy mogą edytować plan. Jeśli ktoś zapisał nowszą wersję lub zmienił się skład gospodarstwa, odśwież plan przed kolejnym zapisem. Zapisane kwoty byłych domowników nadal widać w odpowiednich miesiącach i pozostają częścią sumy planu. Na tym etapie kategorie są predefiniowane.

## Wydatki gospodarstwa

W wybranym miesiącu można dodać zakup na potrzeby domu. Wpisz opis, kwotę, kategorię i datę zakupu. Wybierz płatność ze wspólnej puli albo płatność prywatną i wskaż płatnika. Zapis jest widoczny dla aktywnych domowników także wtedy, gdy miesiąc nie ma jeszcze planu.

Tabela „Wydatki a plan” pokazuje limit, wydatki netto i różnicę w każdej kategorii oraz łącznie. Dodatnia różnica oznacza przekroczenie limitu. Lista poniżej pokazuje zakupy wybranego miesiąca. Kwoty pozostają zapisane w groszach, a ponowienie tej samej operacji nie nalicza zakupu drugi raz.

## Zwroty i anulowanie zakupów

- Przy zakupie wybierz „Zarejestruj zwrot” i podaj kwotę oraz dzień otrzymania zwrotu od sprzedawcy. Możesz zapisać kilka zwrotów do łącznej kwoty zakupu. Koszt spada w miesiącu otrzymania zwrotu. Zapis wpływu do puli zwiększa jej saldo, a zwrot do prywatnego płatnika pozostawia saldo bez zmian. Miesiąc bez zakupów może pokazać ujemne wydatki netto.
- Przy omyłkowym zakupie bez zwrotów wybierz „Anuluj błędny wpis” i podaj powód. Anulowanie odwraca koszt w miesiącu zakupu i przywraca środki, jeżeli zakup obciążył pulę. Oryginał pozostaje w historii z powodem anulowania. Poprawny zakup możesz zapisać jako nowy wpis.

## Wspólna pula

W sekcji „Wspólna pula” wybierz „Dodaj wpłatę” i zapisz kwotę, datę oraz osobę, która wpłaciła pieniądze. Zobaczysz sumę wpłat w wybranym miesiącu oraz bieżące saldo gospodarstwa obejmujące wszystkie miesiące. Budżet miesięczny przechowuje planowane wpłaty osobno.

Zakup ze wspólnej puli zmniejsza saldo i wlicza się do wydatków miesiąca. Przy niewystarczającym saldzie zapis jest odrzucany. Zakup opłacony prywatnie wlicza się do wydatków i pozostawia saldo puli bez zmian.

## Co obejmuje wersja 0.1.0

- Next.js App Router, TypeScript, PostgreSQL, Drizzle i Better Auth z Organization Plugin. Aplikacja używa osobnych połączeń do logowania i zapisu zadań. Migracje mają własną rolę.
- Konto daje dostęp do przestrzeni prywatnej od razu. Organizacja jest gospodarstwem. Dostęp do gospodarstwa ustala aktualne członkostwo Better Auth.
- Zadanie dziedziczy widoczność z listy. Na start przypada jedna lista na konto i jedna na gospodarstwo. Aplikacja weryfikuje zakres na serwerze, a PostgreSQL dodatkowo stosuje Row-Level Security. Zmiana statusu nie zmienia właściciela ani listy.
- Ekran nawiązuje do Rytmu II. Szczegóły wyglądu całej aplikacji pozostają do ustalenia.

Wersja służy do pracy lokalnej. Plan tygodnia i wykresy trendu pozostają w projekcie UI. Przed pilotażem z danymi osobistymi potrzebne są reset hasła i weryfikacja konfiguracji hostingu, poczty i dostępu do bazy.

## Weryfikacja

```powershell
pnpm run typecheck
pnpm test
pnpm run test:integration
pnpm run build
pnpm exec playwright install chromium
pnpm run test:e2e
```

Testy integracyjne i przeglądarkowe wymagają zmigrowanej bazy i tworzą fikcyjne konta oraz zadania. Użyj bazy przeznaczonej na testy. Test zaproszeń w Playwright wymaga też działającego Mailpit. Domyślne API skrzynki to `http://127.0.0.1:8025`; przy innym porcie ustaw `MAILPIT_API_URL` w środowisku testów. Zwolnij port 3000, ponieważ Playwright uruchamia zbudowaną aplikację.

Test integracyjny weryfikuje prywatność zadań, dostęp współdomownika i izolację od obcego gospodarstwa, także w zapytaniach wykonywanych bezpośrednio przez rolę aplikacji. Sprawdza też odebranie członkostwa przy ważnej sesji i czyszczenie kontekstu użytkownika po transakcji.

## Następny etap

### Trend wydatków netto z sześciu miesięcy

W budżecie gospodarstwa, pod „Wydatki a plan”, pojawi się wykres słupkowy z widokiem „Razem” i filtrem kategorii. Pod wykresem będą dokładne kwoty i linki do szczegółów miesięcy.

- Trend obejmie sześć miesięcy kalendarzowych do wybranego miesiąca włącznie. Przy oglądaniu planu na przyszłość okres zakończy się na bieżącym miesiącu, oznaczonym jako „W trakcie”.
- Wykres i podsumowanie miesięczne będą liczyć wydatki netto według tych samych zasad. Zakup liczy się w miesiącu zakupu, zwrot w miesiącu otrzymania, a anulowanie odwraca koszt w miesiącu zakupu. Zakup za 120 zł w listopadzie i zwrot 40 zł w grudniu dają 120 zł w listopadzie i −40 zł w grudniu.
- Miesiąc bez operacji ma etykietę „Brak zapisów”. Zakup w całości anulowany daje 0 zł. Miesiąc z samymi zwrotami ma słupek poniżej zera.
- Jedno zapytanie pobierze sumy miesięczne dla wybranego gospodarstwa z kontrolą aktywnego członkostwa. Obliczenia pozostaną w groszach. Porównanie z limitami pozostanie w tabeli miesięcznej. Prognozy i eksport są poza zakresem tego PR-a.

#### Warunki odbioru

- [ ] Kwota dla każdego miesiąca i kategorii zgadza się z widokiem miesiąca.
- [ ] Testy obejmują zwrot między miesiącami, anulowanie, kwotę ujemną, brak zapisów i przejście z grudnia na styczeń.
- [ ] Test przeglądarkowy obejmuje filtr kategorii, przejście do szczegółów miesiąca oraz dostęp na dwóch kontach przed i po odebraniu członkostwa.

[Technical Foundation v1.0](https://docs.google.com/document/d/14OiAR1G6j43y2NEpuTSEJg9v-VGCwgcxsY8jlg06eK4/edit) · [Database Design v1.2](https://docs.google.com/document/d/1-HoP4QaanKI9KvacDNmVJ73Kn5ycl2y_aAhqIlmGOpo/edit) · [Prototyp Rytm II z historią budżetu](https://chatgpt.com/library?file_id=libfile_efcc1ae5fd4c8191a7710a699a114472&account_id=personal)
