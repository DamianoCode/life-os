# Wdrożenie na własnym VPS

[← README](../README.md)

Life OS na jednym tanim serwerze: panel **Dokploy** (z Traefikiem), PostgreSQL 18 w tym samym stosie i codzienna kopia bazy do S3. Wszystko robisz w panelu albo przez SSH, bez Dockera na własnym komputerze. Na końcu są różnice dla Coolify i wariant z bazą w Neon.

Pliki wdrożenia:

| Plik | Co robi |
| --- | --- |
| `Dockerfile` | obraz aplikacji: Next.js `standalone`, Node 24, użytkownik bez roota, healthcheck `/zdrowie` |
| `.github/workflows/obraz.yml` | buduje obraz i publikuje go w GHCR po scaleniu do `main` i dla tagów `v*` |
| `deploy/compose.yaml` | stos dla Dokploy: `db`, `migrate`, `app` i etykiety Traefika |
| `deploy/.env.example` | lista zmiennych do wklejenia w panelu |
| `deploy/backup.sh` | zapasowa kopia `pg_dump` do S3, gdy kopie panelu nie wystarczają |

## 1. Wybór serwera

Wymagania:

- 8 GB RAM, 2 lub więcej vCPU, ok. 50 GB dysku (SSD albo NVMe).
- Ubuntu 24.04 LTS.
- Publiczny adres IPv4.

Uwagi:

- Wystarczy najtańszy VPS z 8 GB, np. Contabo Cloud VPS 10 albo OVH VPS-1. Ceny często się zmieniają, więc porównaj aktualne oferty. Tanie oferty bywają z dłuższym okresem rozliczenia i opłatą za konfigurację.
- Panel z bazą i Traefikiem zajmuje szacunkowo ok. 1 GB RAM. Aplikacja w spoczynku ok. 100 MB (zmierzone lokalnie), Postgres ma limity ustawione w compose (sekcja [Baza](#baza)). Reszta zostaje na cache systemu i ewentualne budowanie obrazu.
- Wybierz serwerownię blisko domowników (np. w Niemczech albo we Francji).

## 2. Pierwsze kroki na serwerze

Wszystko przez SSH jako `root` albo z `sudo`. Na komputerze z Windows `ssh` jest w PowerShellu.

1. Przy zamawianiu dodaj swój klucz publiczny SSH (najczęściej w formularzu). Jeśli nie było takiej opcji, po pierwszym logowaniu wpisz klucz do `~/.ssh/authorized_keys`.
2. Załóż użytkownika z `sudo`: `adduser admin`, `usermod -aG sudo admin`, a potem skopiuj klucz: `mkdir -p /home/admin/.ssh && cp ~/.ssh/authorized_keys /home/admin/.ssh/ && chown -R admin:admin /home/admin/.ssh`.
3. Zaloguj się jako nowy użytkownik w drugim oknie. Dopiero gdy to działa, w `/etc/ssh/sshd_config` ustaw `PasswordAuthentication no` i `PermitRootLogin no`, potem `sudo systemctl restart ssh`.
4. Zapora: `sudo ufw allow OpenSSH`, `sudo ufw allow 80/tcp`, `sudo ufw allow 443/tcp`, `sudo ufw enable`.
5. Aktualizacje bezpieczeństwa: `sudo apt update && sudo apt install -y unattended-upgrades`, potem `sudo dpkg-reconfigure -plow unattended-upgrades` i wybierz „Tak”.

**Docker omija `ufw`.** Porty publikowane przez kontenery są otwarte mimo reguł zapory. Dotyczy to panelu Dokploy na porcie 3000: wyłącz go po ustawieniu domeny panelu (krok 3.4). Stos Life OS nie publikuje żadnego portu, baza jest tylko w sieci Dockera.

## 3. Dokploy i domena

1. Zainstaluj panel: `curl -sSL https://dokploy.com/install.sh | sudo sh`. Instalator stawia Dockera, Traefika i panel na porcie 3000.
2. Otwórz `http://<ip-serwera>:3000` i od razu załóż konto administratora.
3. U rejestratora domeny dodaj rekord **A** z adresem serwera dla aplikacji (np. `life.<twoja-domena>`) i dla panelu (np. `panel.<twoja-domena>`).
4. W panelu: **Settings → Web Server**, ustaw domenę panelu z HTTPS. Gdy panel działa pod tą domeną, wyłącz port 3000 (opcja „Disable Port 3000” w tych samych ustawieniach).
5. Ustaw timeouty Traefika, zanim wdrożysz aplikację ([Traefik: limity czasu](#traefik-limity-czasu)).

**Rekord AAAA (IPv6).** Dodaj go dopiero po sprawdzeniu, że aplikacja widzi prawdziwe adresy klientów IPv6 ([Limit kanału ICS](#limit-kanału-ics-i-trust_proxy)). Inaczej wszyscy klienci IPv6 mogą dzielić jeden limit kanału ICS.

**Cloudflare przed serwerem.** Przy pomarańczowej chmurce (proxy) Cloudflare kończy żądanie, gdy serwer nie odpowie w ciągu 125 s (darmowy plan, dokumentacja Cloudflare z grudnia 2026; podnieść to może tylko plan Enterprise). Import książki czeka na porcję do ok. 190 s, więc rekord aplikacji ustaw na **DNS only** (szara chmurka). Cloudflare może dalej obsługiwać DNS. Jeśli mimo to chcesz proxy, przenieś długie żądania na osobną subdomenę „DNS only”.

## 4. Pierwsze wdrożenie

### Obraz w GHCR

1. Po scaleniu tego PR workflow „Obraz Docker” publikuje `ghcr.io/<konto>/life-os:latest` i `:sha-<7 znaków>`. Sprawdź w zakładce Actions, że przeszedł.
2. Nowy pakiet w GHCR jest domyślnie prywatny. Na GitHubie: profil → **Packages → life-os → Package settings → Change visibility → Public**. Obraz nie zawiera sekretów, a kod i tak jest publiczny.
3. Jeśli wolisz pakiet prywatny, zaloguj serwer do rejestru: utwórz token GitHub z uprawnieniem `read:packages` i na serwerze uruchom `docker login ghcr.io -u <konto>` (hasło: token).

### Zmienne

Wygeneruj wartości na serwerze (SSH):

- hasła bazy: `openssl rand -hex 32`, osobno dla `POSTGRES_PASSWORD`, `LIFE_MIGRATION_PASSWORD`, `LIFE_AUTH_PASSWORD`, `LIFE_APP_PASSWORD`. Tylko cyfry i litery a–f, bo hasła trafiają do adresów połączeń.
- `BETTER_AUTH_SECRET`: `openssl rand -base64 32`.

Zapisz je w menedżerze haseł. Pełna lista: [Zmienne produkcyjne](#zmienne-produkcyjne).

### Stos w Dokploy

Nazwy w panelu pochodzą z dokumentacji Dokploy z grudnia 2026. Ścieżka tworzenia usługi i pole Compose Path nie są tam dokładnie opisane, więc w Twojej wersji mogą wyglądać trochę inaczej.

1. **Projects → Create Project**, potem w projekcie **Create Service → Compose**.
2. Źródło: **Git** z adresem publicznego repozytorium (`https://github.com/<konto>/life-os.git`), gałąź `main`, **Compose Path** `./deploy/compose.yaml`.
3. Zakładka **Environment**: wklej zawartość `deploy/.env.example` i uzupełnij wartości. Panel zapisze je w `.env` obok pliku compose.
4. Nie dodawaj domeny w zakładce Domains: etykiety Traefika są w `deploy/compose.yaml` i biorą domenę z `APP_DOMAIN`.
5. **Deploy**. Kolejność robi Compose: `db` (przy pustym wolumenie tworzy role z haseł), `migrate` (migracje i koniec), `app` dopiero po udanych migracjach.

Sprawdzenie, czy wszystko działa:

1. `https://<APP_DOMAIN>/zdrowie` odpowiada `ok`. Status usług widać w panelu: `migrate` zakończony z kodem 0, `app` i `db` „healthy”.
2. Na `https://<APP_DOMAIN>` załóż pierwsze konto („Utwórz konto”) i gospodarstwo. Rejestracja jest otwarta dla każdego, kto zna adres, a dane rozdzielają gospodarstwa.
3. **Poczta:** wyślij zaproszenie na swój drugi adres albo użyj „Nie pamiętam hasła”. Wiadomość ma link `https://<APP_DOMAIN>/…`.
4. **AI (jeśli skonfigurowane):** w Budżecie „Ze zdjęcia” z paragonem albo import kilku stron książki w Przepisach.
5. **Kanał ICS:** w Kalendarzu utwórz link subskrypcji i pobierz go: `curl -sI https://<APP_DOMAIN>/kalendarz/ics/<token>.ics` daje `200` i `text/calendar`. Dodaj go w telefonie.

Gdy coś nie działa: logi usługi w panelu (zakładka **Logs** albo `docker logs <kontener>` przez SSH). `migrate` z błędem połączenia zwykle oznacza złe hasło roli albo bazę zainicjowaną wcześniej innymi hasłami ([Baza](#baza)).

## 5. Aktualizacja i wycofanie

**Aktualizacja:**

1. Scal zmiany do `main` i poczekaj, aż workflow „Obraz Docker” skończy (ok. 3–5 minut).
2. W Dokploy kliknij **Deploy** (albo **Redeploy**). `pull_policy: always` pobiera nowy `latest`, potem rusza `migrate`, a nowa `app` startuje dopiero po udanych migracjach.
3. Sprawdź `/zdrowie` i zaloguj się.

Automatyczne wdrożenie z panelu przy każdym wypchnięciu ruszyłoby przed zbudowaniem obrazu i wdrożyło poprzedni `latest`, więc zostaw wdrażanie ręczne.

**Wycofanie:**

1. W zakładce Actions albo w GHCR znajdź tag poprzedniej wersji (`sha-<7 znaków>`).
2. W **Environment** ustaw `LIFE_OS_IMAGE=ghcr.io/<konto>/life-os:sha-<7 znaków>` i kliknij **Deploy**.
3. Po naprawie wróć do `:latest`.

Migracje działają tylko naprzód. Starsza wersja aplikacji na nowszej bazie zwykle działa, bo migracje dodają kolumny i tabele, ale nie jest to gwarantowane. Gdy migracja coś zepsuła, ustaw starszy obraz i odtwórz kopię sprzed aktualizacji ([Odtwarzanie](#odtwarzanie)).

## 6. Kopie zapasowe i odtwarzanie

Kopie trafiają do zewnętrznego S3, np. Cloudflare R2 (darmowe 10 GB, bez opłat za pobieranie; stan z grudnia 2026). Dzienna kopia małej bazy domowej to zwykle kilka MB.

### Kubełek S3 (Cloudflare R2)

1. W Cloudflare: **R2 → Create bucket**, np. `life-os-kopie`.
2. **R2 → Manage API tokens → Create API token** (nazwy według panelu Cloudflare, mogą się zmienić) z uprawnieniem „Object Read & Write” tylko dla tego kubełka. Zapisz Access Key ID, Secret Access Key i endpoint `https://<id-konta>.r2.cloudflarestorage.com`.

### Kopie w Dokploy (główna ścieżka)

1. **Settings → Destinations (S3)**: dodaj kubełek z danymi z R2. R2 jako region przyjmuje `auto`. Formularza celu nie sprawdzaliśmy.
2. W usłudze Compose zakładka **Backups → Create Backup**: typ bazy PostgreSQL, **Service Name** `db`, baza `life_os`, cel z kroku 1.
3. Harmonogram np. `0 3 * * *` (codziennie o 3:00 UTC) i **Keep the latest**, np. 30.
4. Kliknij ręczne uruchomienie kopii i sprawdź plik w kubełku.
5. Raz odtwórz tę kopię według [Odtwarzania](#odtwarzanie). Zrzut musi robić superużytkownik `postgres`: tabele mają wymuszone RLS, więc zrzut jako inna rola byłby niepełny albo skończyłby się błędem. Która rola robi zrzut w panelu, nie jest opisane w dokumentacji Dokploy, więc to sprawdzenie jest obowiązkowe.

### Skrypt `deploy/backup.sh` (zapasowa ścieżka)

Gdy panel nie robi poprawnej kopii albo chcesz drugą, niezależną. Skrypt robi `pg_dump --format=custom` jako `postgres`, wysyła plik przez `rclone` (z obrazu Dockera) i usuwa w S3 kopie starsze niż `KEEP_DAYS` (domyślnie 30 dni). Lokalnie trzyma 3 dni w `/var/backups/life-os`.

1. Skopiuj skrypt na serwer: `sudo curl -fsSL -o /usr/local/bin/life-os-backup https://raw.githubusercontent.com/<konto>/life-os/main/deploy/backup.sh`.
2. Utwórz `/etc/life-os-backup.env` (`sudo chmod 600`), zmienne opisane w nagłówku skryptu. `COMPOSE_PROJECT` to nazwa aplikacji Compose w Dokploy: znajdziesz ją w `docker ps --format '{{.Names}}'` (część przed `-db-1`).
3. Sprawdź ręcznie: `sudo sh /usr/local/bin/life-os-backup /etc/life-os-backup.env`.
4. Cron: `sudo crontab -e` i linia `30 3 * * * sh /usr/local/bin/life-os-backup /etc/life-os-backup.env >> /var/log/life-os-backup.log 2>&1`.

### Odtwarzanie

Odtwarzanie zawsze zaczyna od pustej bazy, więc działa też wtedy, gdy baza jest nowsza od kopii. Sprawdzone lokalnie: kopia → pusta baza → `pg_restore` → migracje → logowanie istniejącym kontem.

1. Wybierz wersję aplikacji **przed** wdrożeniem: przy wycofaniu ustaw w Environment `LIFE_OS_IMAGE` z tagiem z dnia kopii albo starszym, bo inaczej `migrate` od razu doda nowsze migracje. Na nowym serwerze najpierw wdroż stos z tymi samymi zmiennymi.
2. Zatrzymaj aplikację: `docker stop <projekt>-app-1`.
3. Pobierz kopię na serwer, np. do `/var/backups/life-os`:
   ```sh
   docker run --rm -v /var/backups/life-os:/data \
     -e RCLONE_CONFIG_S3_TYPE=s3 -e RCLONE_CONFIG_S3_PROVIDER=Cloudflare \
     -e RCLONE_CONFIG_S3_ENDPOINT=https://<id-konta>.r2.cloudflarestorage.com \
     -e RCLONE_CONFIG_S3_ACCESS_KEY_ID=<klucz> -e RCLONE_CONFIG_S3_SECRET_ACCESS_KEY=<sekret> \
     rclone/rclone:1.76.1 copy s3:<kubełek>/life-os/<plik>.dump /data
   ```
4. Pusta baza, role i odtworzenie (jako `postgres`; jedna transakcja, więc błąd niczego nie zostawia w połowie):
   ```sh
   docker exec <projekt>-db-1 psql -U postgres -d postgres -v ON_ERROR_STOP=1 \
     -c 'DROP DATABASE life_os WITH (FORCE)' -c 'CREATE DATABASE life_os'
   docker exec <projekt>-db-1 sh /docker-entrypoint-initdb.d/10-life-os.sh
   docker exec -i <projekt>-db-1 pg_restore --username=postgres --dbname=life_os \
     --exit-on-error --single-transaction < /var/backups/life-os/<plik>.dump
   ```
5. **Deploy** w panelu: `migrate` dociąga migracje nowsze niż kopia (tylko te, które zna wybrany obraz), potem startuje `app`. Zaloguj się istniejącym kontem i sprawdź dane. Linki ICS działają dalej, bo baza ma skróty tokenów.

Role (`life_migration`, `life_auth`, `life_app`) i uprawnienia do bazy są obiektami całego serwera, więc nie ma ich w zrzucie. Zakłada je skrypt ról z haseł w Environment, a zrzut przywraca właścicieli tabel i uprawnienia w bazie. `pg_restore --clean` na istniejącej bazie zawodzi, gdy nowsza migracja dodała tabelę z kluczem obcym (sprawdzone), dlatego krok 4 usuwa bazę.

## 7. Monitorowanie minimum

- **Healthcheck:** obraz sprawdza `/zdrowie` co 30 s, a panel pokazuje stan „healthy”/„unhealthy”. Do powiadomień dodaj zewnętrzny monitor dostępności z darmowym planem, który odpytuje `https://<APP_DOMAIN>/zdrowie` co kilka minut. `/zdrowie` odpowiada `200` albo `503` i nie zdradza szczegółów.
- **Logi bez tokenów:**
  - Aplikacja nie loguje adresów żądań, a token kanału ICS jest w adresie.
  - Access log Traefika jest w Dokploy domyślnie wyłączony. Strona **Requests** w panelu go włącza: wtedy ukryj ścieżki ([Access log Traefika](#access-log-traefika)) albo zostaw ją wyłączoną.
  - Logi Postgresa nie zawierają tokenów.
- **Miejsce na dysku:** `df -h` i `docker system df` raz w miesiącu. Usuwaj stare obrazy: `docker image prune -a` (usuwa tylko nieużywane).
- **Logi Dockera rosną bez limitu**, jeśli nikt go nie ustawił. Sprawdź `/etc/docker/daemon.json`: jeśli nie ma `log-opts`, dodaj `{"log-driver": "json-file", "log-opts": {"max-size": "10m", "max-file": "3"}}` i zrestartuj Dockera (`sudo systemctl restart docker`, chwilowa przerwa).
- **Kopie:** raz na kwartał odtwórz kopię na próbę ([Odtwarzanie](#odtwarzanie)), np. na lokalnym albo tymczasowym serwerze.

## 8. Coolify zamiast Dokploy

Ten sam obraz i prawie ten sam `deploy/compose.yaml`. Różnice:

1. Instalacja: `curl -fsSL https://cdn.coollabs.io/coolify/install.sh | sudo bash`, panel na porcie 8000.
2. Domena: Coolify sam dodaje etykiety Traefika. Usuń z `app` sekcję `labels` i sieć `dokploy-network` (także z `networks` na dole), a w panelu ustaw domenę usługi `app` jako `https://<APP_DOMAIN>:3000` (port kontenera). Własne etykiety zostają tylko w trybie „Raw”, ale wtedy wejścia Traefika nazywają się `http` i `https`, a nie `web` i `websecure`.
3. Timeouty: **Servers → serwer → Proxy → Configuration** to compose Traefika. Dopisz do `command` `--entrypoints.http.transport.respondingTimeouts.readTimeout=600s` i to samo dla `https`, potem restart proxy.
4. Kopie: Coolify robi kopie baz w usługach do S3, ale dokumentacja nie mówi tego o aplikacji Compose z repozytorium. Użyj `deploy/backup.sh` (`COMPOSE_PROJECT` z `docker ps`).
5. Reszta (zmienne, migracje, `TRUST_PROXY=x-real-ip`, odtwarzanie) bez zmian.

## 9. Wariant z bazą w Neon

Bez zmian w kodzie: usuwasz usługę `db`, a adresy połączeń wskazują Neon. Neon obsługuje Postgres 18 (domyślny dla nowych projektów). Zanim wybierzesz ten wariant, sprawdź (stan dokumentacji Neon z grudnia 2026):

- **Role i właściciel bazy:** role trzeba założyć SQL-em (`CREATE ROLE … LOGIN PASSWORD …`), bo role z konsoli dostają `neon_superuser`. Właściciela bazy zmienia się przez API Neon, nie przez `ALTER DATABASE … OWNER`, więc `life_migration` najlepiej od razu tworzy bazę albo dostaje ją przez API. Skrypt ról z `deploy/compose.yaml` trzeba wykonać ręcznie i dostosować.
- **Usypianie:** w darmowym planie baza zasypia po 5 minutach bezczynności i nie da się tego wyłączyć. Pierwsze żądanie po przerwie czeka na wybudzenie (zwykle ułamek sekundy, czasem dłużej), a healthcheck co 30 s utrzymuje bazę obudzoną i zużywa godziny obliczeń.
- **Limity darmowego planu:** 100 CU-godzin na projekt miesięcznie i 1 GB miejsca na projekt. Po przekroczeniu godzin baza jest wstrzymana do końca okresu, także dla `pg_dump`.
- **Połączenia:** aplikacja trzyma dwie pule po 5 połączeń, więc wystarczy bezpośredni adres (bez poolera) z `sslmode=require`.
- **Kopie:** `deploy/backup.sh` zakłada bazę w Dockerze. Przy Neon kopię robi `pg_dump` z adresem Neon jako rola z konsoli (członek `neon_superuser`, który omija RLS). Darmowy plan ma też 6 godzin historii i jedną ręczną migawkę.

Nie sprawdzaliśmy tego wariantu na żywym projekcie Neon.

## Zmienne produkcyjne

W panelu wklejasz zmienne z `deploy/.env.example`. Compose składa z nich zmienne aplikacji.

| Zmienna w panelu | Co robi |
| --- | --- |
| `LIFE_OS_IMAGE` | obraz, np. `ghcr.io/<konto>/life-os:latest` albo `:sha-…` przy wycofaniu |
| `APP_DOMAIN` | domena bez `https://`. Z niej powstaje `BETTER_AUTH_URL=https://<APP_DOMAIN>` (linki w mailach, adres kanału ICS) i reguła Traefika |
| `BETTER_AUTH_SECRET` | losowy sekret sesji. Zmiana wylogowuje wszystkich |
| `POSTGRES_PASSWORD` | superużytkownik `postgres`: kopie i administracja. Aplikacja go nie używa |
| `LIFE_MIGRATION_PASSWORD`, `LIFE_AUTH_PASSWORD`, `LIFE_APP_PASSWORD` | hasła trzech ról. Z nich powstają `MIGRATION_DATABASE_URL` (tylko `migrate`), `AUTH_DATABASE_URL` i `APP_DATABASE_URL` (tylko `app`) |
| `SMTP_URL` | serwer poczty, np. `smtp://<login>:<hasło>@<serwer>:587` (STARTTLS) albo `smtps://…:465`. Popularni dostawcy poczty transakcyjnej mają darmowe plany na kilkadziesiąt–kilkaset maili dziennie. Wymagają potwierdzenia domeny nadawcy (rekordy SPF i DKIM) |
| `MAIL_FROM` | nadawca z potwierdzonej domeny, np. `Life OS <life-os@<twoja-domena>>` |
| `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL`, `AI_BASE_URL` | dostawca AI ([rozwoj.md](rozwoj.md#dostawca-ai)). Puste `AI_PROVIDER` wyłącza funkcje AI |
| `RECEIPT_DAILY_LIMIT`, `COOKBOOK_DAILY_LIMIT` | dobowe limity instancji. Puste: 200 i 400 |
| `TRUST_PROXY` | nagłówek z adresem klienta dla limitu kanału ICS. Puste: `x-real-ip` |

Hasło roli zmienia się tylko w bazie, nie samą zmienną: skrypt ról działa przy pierwszym starcie z pustym wolumenem. Po zmianie hasła w Environment uruchom go ręcznie w terminalu usługi `db` (`sh /docker-entrypoint-initdb.d/10-life-os.sh`), potem **Deploy**.

## Jak to działa

### Obraz

- Etap budowania ma atrapy zmiennych, bo moduły serwera czytają je przy imporcie, a `next build` je importuje. Atrapy nie trafiają do obrazu (sprawdzone wyszukaniem w gotowym obrazie). Wszystkie strony są dynamiczne, więc prawdziwe wartości przychodzą przy starcie kontenera.
- `output: "standalone"` włącza tylko obraz (`NEXT_OUTPUT=standalone`). Lokalnie, w CI i w Playwright zostaje `next start`, który nie obsługuje `standalone`.
- `server.js` nasłuchuje na `HOSTNAME=0.0.0.0` i `PORT=3000`. Lokalne `pnpm start` zostaje na `localhost`.
- PDF.js działa w przeglądarce, `ical.js` tylko w testach, `drizzle/` jest potrzebny tylko migracjom. Obraz ma `public`, `.next/static`, `drizzle` i `migrate.cjs`.
- Zmierzone lokalnie (grudzień 2026): obraz ok. 410 MB po rozpakowaniu, ok. 97 MB do pobrania. Aplikacja w spoczynku 90–110 MB RAM.

### Migracje

Osobna usługa `migrate` z tego samego obrazu (`node migrate.cjs`: `scripts/migrate.ts` spakowany przez esbuild, bez `node_modules`). `app` ma `depends_on: migrate: condition: service_completed_successfully`, więc Compose nie uruchomi nowej wersji, gdy migracje się nie udały. Dlaczego nie migracje przy starcie aplikacji: aplikacja nie dostaje hasła roli migracji, a jedna nieudana migracja nie zapętla restartów aplikacji. Compose uruchamia `migrate` przy każdym `up`, a migracje już wykonane są pomijane. Każda migracja to jedna transakcja.

### Baza

- Postgres 18 bez publicznego portu, w sieci stosu pod nazwą `life-os-db` (unikalna, bo `app` jest też we wspólnej sieci panelu).
- Pamięć dla 8 GB RAM: `shared_buffers=512MB`, `effective_cache_size=2GB`, `work_mem=8MB`, `maintenance_work_mem=128MB`, `max_connections=50`.
- Role z haseł w zmiennych: skrypt w `configs` w `deploy/compose.yaml`, bez osobnego pliku na serwerze. Można go uruchamiać wielokrotnie: zakłada brakujące role i ustawia hasła na nowo.

### Traefik: limity czasu

Domyślne wartości Traefika v3 (Dokploy instaluje v3.8 i ich nie zmienia):

| Ustawienie | Domyślnie | Znaczenie dla Life OS |
| --- | --- | --- |
| wejście `readTimeout` | 60 s | czas na odczyt całego żądania z treścią. **Ucina wolny upload**: 15 MiB przy ok. 1 Mbit/s skończył się po 60 s |
| wejście `writeTimeout` | 0 (bez limitu) | długie odpowiedzi przechodzą |
| wejście `idleTimeout` | 180 s | bezczynne połączenie keep-alive |
| transport `responseHeaderTimeout` | 0 (bez limitu) | czekanie na odpowiedź aplikacji |
| transport `idleConnTimeout` | 90 s | stąd `KEEP_ALIVE_TIMEOUT=95000` w compose |

Sprawdzone lokalnie z Traefikiem v3.8 i podstawionym wolnym dostawcą AI: odczyt porcji trwający 170 s przechodzi z domyślnymi ustawieniami (HTTP/1.1 i HTTP/2 z przeglądarki). Upload 15 MiB trwający 128 s przechodzi dopiero po podniesieniu `readTimeout`.

Co ustawić w Dokploy (przez SSH):

1. Otwórz `/etc/dokploy/traefik/traefik.yml`.
2. W `entryPoints` dopisz do `web` i `websecure`:
   ```yaml
       transport:
         respondingTimeouts:
           readTimeout: 600s
   ```
3. **Settings → Web Server → Traefik → Reload** (albo `docker restart dokploy-traefik`).
4. Po aktualizacji Dokploy sprawdź, czy wpis został.

Limit treści żądania: Traefik domyślnie go nie ma, a 16 MiB zapisu książki mieści się też w darmowym Cloudflare (100 MB).

### Limit kanału ICS i `TRUST_PROXY`

Wybrany jest limit w aplikacji (`TRUST_PROXY=x-real-ip`), bez middleware `ratelimit` Traefika: aplikacja już ma limity na adres, na link i bezpiecznik instancji ([rozwoj.md](rozwoj.md#kanał-ics-kalendarza)), a middleware wymagałoby osobnego routera dla ścieżki.

- Traefik usuwa `X-Real-Ip` i `X-Forwarded-*` od klientów spoza `forwardedHeaders.trustedIPs` (Dokploy go nie ustawia) i wpisuje `X-Real-Ip` z adresu połączenia. Ostatni wpis `X-Forwarded-For` to ten sam adres. Oba są wiarygodne. Sprawdzone lokalnie: 60 pobrań na minutę przechodzi, potem 429, także z podrobionym `X-Real-Ip` i `X-Forwarded-For`.
- **Do sprawdzenia na serwerze:** Dokploy publikuje porty Traefika przez most Dockera. Dla IPv4 adres klienta zwykle zostaje, ale IPv6 bez IPv6 w Dockerze przechodzi przez `docker-proxy` i Traefik widzi adres bramy Dockera (wspólny limit dla wszystkich). Sprawdź: włącz na chwilę access log ([niżej](#access-log-traefika)), wejdź na stronę z telefonu w sieci komórkowej i zobacz `ClientHost`. Lokalny Docker Desktop zawsze pokazuje bramę, więc tego nie sprawdziliśmy.
- **Za proxy Cloudflare** adres połączenia to Cloudflare, więc wszyscy dzielą jeden limit. Wtedy `TRUST_PROXY=cf-connecting-ip`, ale tylko gdy serwer przyjmuje 80/443 wyłącznie z adresów Cloudflare, bo inaczej nagłówek można podrobić. Prościej zostać przy „DNS only” (potrzebne i tak dla importu książek).

### Access log Traefika

W `traefik.yml` od Dokploy nie ma sekcji `accessLog`, więc log dostępu jest wyłączony, a adresy z tokenem nigdzie nie trafiają. Gdy go włączasz (sam albo przez stronę **Requests** w panelu), usuń z niego ścieżki:

```yaml
accessLog:
  fields:
    names:
      RequestPath: drop
```

Sprawdzone lokalnie dla formatu domyślnego i `json`: zamiast ścieżki jest `-`. Traefik nie umie ukryć jednej ścieżki, więc znikają wszystkie. Jak sprawdzić na serwerze: `curl -s https://<APP_DOMAIN>/kalendarz/ics/SPRAWDZENIEtokenuSPRAWDZENIEtokenu123456789.ics`, potem `docker logs dokploy-traefik 2>&1 | grep -c SPRAWDZENIE` (oraz plik access logu, jeśli panel ustawił `filePath`) daje `0`.

### Build na serwerze zamiast w CI

Dokploy może sam budować obraz z repozytorium (w compose `build: { context: .., dockerfile: Dockerfile }` zamiast `image`). Koszt: `next build` z TypeScriptem zajmuje szacunkowo 1,5–2 GB RAM (nie mierzone na serwerze) i kilka minut CPU na każdym wdrożeniu, obok działającej aplikacji, a cache `pnpm` i Next zajmuje kolejne GB dysku. Obraz z GHCR jest prostszy i powtarzalny: ten sam obraz można wdrożyć ponownie albo wycofać.

### Co jest sprawdzone, a co nie

Lokalnie (Docker Desktop, Traefik v3.8 w konfiguracji jak w Dokploy, bez certyfikatu Let's Encrypt): migracje na pustej bazie, healthcheck (200, 503 bez bazy), przekierowanie HTTP → HTTPS, rejestracja i logowanie, zaproszenie i potwierdzenie adresu przez Mailpit, kanał ICS z limitem i `TRUST_PROXY`, import PDF w przeglądarce (worker PDF.js z obrazu, podgląd przepisów), fonty z `public`, odczyt porcji trwający 170 s, upload 15 MiB, access log bez ścieżek, kopia skryptem do lokalnego S3 i odtworzenie (także na bazie nowszej od kopii) z logowaniem.

Tylko na prawdziwym serwerze: certyfikat Let's Encrypt, interfejs Dokploy (kroki w panelu są według dokumentacji Dokploy z grudnia 2026), kopie z zakładki Backups i rola, której używają, adresy klientów IPv4/IPv6 widziane przez Traefika, wysyłka przez prawdziwy SMTP.
