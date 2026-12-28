# Life OS

Aplikacja webowa do prowadzenia domu: zadania, budżet, przepisy, jadłospis, zakupy, zapasy i kalendarz w jednym miejscu. Każda osoba ma przestrzeń prywatną, a domownicy dzielą przestrzeń gospodarstwa.

Interfejs jest po polsku i projektowany przede wszystkim pod telefon.

> **Status: wersja 0.1.0, jeszcze nigdzie nie wdrożona.** Konfiguracja wdrożenia na własnym serwerze jest gotowa ([docs/wdrozenie.md](docs/wdrozenie.md)), ale sprawdzona tylko lokalnie. Zanim wpiszesz prawdziwe dane osobiste na serwerze dostępnym z internetu, sprawdź na nim HTTPS, pocztę, dostęp do bazy i odtwarzanie kopii.

## Szybki start

Potrzebujesz: Node.js 24, pnpm 11.25.0 i Docker (na Windowsie Docker Desktop z kontenerami Linux). Te same polecenia działają w PowerShellu i w bashu.

1. Zainstaluj zależności: `pnpm install --frozen-lockfile`
2. Utwórz plik `.env` z losowym sekretem: `pnpm run setup:env`
3. Uruchom bazę i skrzynkę testową: `docker compose up -d --wait db mailpit`
4. Utwórz tabele: `pnpm run db:migrate`
5. Uruchom aplikację: `pnpm dev` i otwórz <http://localhost:3000>

Na koniec wybierz „Utwórz konto”. Lokalnie rejestracja jest otwarta (`REGISTRATION_OPEN=true` w `.env`); na publicznej instancji konto zakłada się tylko z linku z maila ([docs/wdrozenie.md](docs/wdrozenie.md#pierwsze-konto)). Maile (zaproszenia, reset hasła) trafiają do lokalnej skrzynki Mailpit pod <http://localhost:8025>. Nic nie wychodzi na zewnątrz.

Zatrzymanie: `Ctrl+C` w terminalu z aplikacją, potem `docker compose stop db mailpit`. Dane bazy zostają w wolumenie Dockera.

Masz już starszy plik `.env`? `setup:env` go nie nadpisze. Porównaj go z [`.env.example`](.env.example) i dopisz brakujące klucze, bo aplikacja nie wystartuje bez któregokolwiek z nich. Bez `REGISTRATION_OPEN=true` rejestracja jest zamknięta, a testy integracyjne nie założą kont.

## Co jest w aplikacji

**Na co dzień**

| Moduł | Adres | W skrócie | Opis |
| --- | --- | --- | --- |
| Pulpit | `/` | Dzień na jednym ekranie: zadania na dziś, karty do wyboru i „Dodaj cokolwiek”, czyli jedno zdanie zamienione na wpisy | [docs/pulpit-i-kalendarz.md](docs/pulpit-i-kalendarz.md#pulpit) |
| Szukaj | `/szukaj` | Jedno pole, które znajduje wszystko: zadania, wydarzenia, przepisy, zakupy, wydatki i ustawienia | [docs/pulpit-i-kalendarz.md](docs/pulpit-i-kalendarz.md#szukaj) |
| Kalendarz | `/kalendarz` | Zadania, dania, terminy z zapasów, wydatki i własne wydarzenia, także cykliczne, z subskrypcją w innym kalendarzu (ICS) | [docs/pulpit-i-kalendarz.md](docs/pulpit-i-kalendarz.md#kalendarz) |
| Przegląd tygodnia | `/przeglad` | Zadania, obiady i zakupy ułożone na cały tydzień w jednym przejściu | [docs/przeglad-tygodnia.md](docs/przeglad-tygodnia.md) |
| Zadania | `/zadania` | Prywatne i wspólne zadania pogrupowane według terminu, także powtarzane | [docs/zadania.md](docs/zadania.md) |

**Kuchnia i dom**

| Moduł | Adres | W skrócie | Opis |
| --- | --- | --- | --- |
| Przepisy | `/przepisy` | Wspólna książka kucharska z przeliczaniem porcji i importem przepisów z e-booków PDF | [docs/kuchnia.md](docs/kuchnia.md#przepisy) |
| Jadłospis | `/jadlospis` | Plan posiłków na tydzień, import z pliku JSON | [docs/kuchnia.md](docs/kuchnia.md#jadłospis) |
| Zakupy | `/zakupy` | Jedna wspólna lista w kolejności działów sklepu | [docs/zakupy-i-zapasy.md](docs/zakupy-i-zapasy.md#zakupy) |
| Zapasy | `/zapasy` | Co jest w domu i czemu kończy się termin | [docs/zakupy-i-zapasy.md](docs/zakupy-i-zapasy.md#zapasy) |

**Pieniądze i gospodarstwo**

| Moduł | Adres | W skrócie | Opis |
| --- | --- | --- | --- |
| Budżet | `/budzet` | Plan miesiąca, wydatki, zwroty, stałe opłaty, wspólna pula i cele | [docs/budzet.md](docs/budzet.md) |
| Gospodarstwo i konto | `/gospodarstwo` | Zaproszenia, domownicy, odzyskiwanie hasła | [docs/gospodarstwo-i-konto.md](docs/gospodarstwo-i-konto.md) |

Dwie zasady obowiązują wszędzie:

- **Dostęp.** Dane prywatne widzi tylko właściciel konta. Dane gospodarstwa widzą jego aktywni członkowie. Pilnuje tego serwer i dodatkowo PostgreSQL (Row-Level Security).
- **Data.** „Dziś” liczy się w strefie `Europe/Warsaw`, a tydzień zaczyna w poniedziałek.

## Czego jeszcze nie ma

- Działającej instancji. `Dockerfile`, stos w `deploy/` i skrypt kopii bazy są gotowe, ale nie działały jeszcze na prawdziwym serwerze, z prawdziwą pocztą i kopiami poza nim.
- Synchronizacji z Google Calendar w obie strony. Jest subskrypcja tylko do odczytu (kanał ICS).
- PDF jadłospisu przechowywanego przy zaimportowanym tygodniu.
- Układania jadłospisu pod produkty z bliskim terminem.

Szczegóły tych pomysłów: [docs/pomysly.md](docs/pomysly.md).

## Dla programistów

- [docs/rozwoj.md](docs/rozwoj.md): stos technologiczny, struktura bazy, testy i CI.
- [docs/wdrozenie.md](docs/wdrozenie.md): wdrożenie na własnym VPS (Dokploy, Postgres, kopie zapasowe).
- [docs/jadlospis-format.md](docs/jadlospis-format.md): format pliku importu jadłospisu.
- [PRODUCT.md](PRODUCT.md): cel produktu i zasady dostępu.
- [DESIGN.md](DESIGN.md): system projektowy (kolory, typografia, komponenty).

Zmiany trafiają na `main` tylko przez pull request z zaliczonym CI.

## Licencja

[GNU AGPL-3.0](LICENSE) (`AGPL-3.0-only`). Kod możesz używać, zmieniać i udostępniać, także komercyjnie. Jeśli udostępniasz zmienioną wersję innym, również jako serwis w sieci, musisz udostępnić jej kod na tej samej licencji.

Commit `ad118e6` był wydany na licencji MIT. Kolejne zmiany są na AGPL-3.0.
