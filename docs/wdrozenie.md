# Wdrożenie na własnym VPS

[← README](../README.md)

Life OS na jednym tanim serwerze: panel **Dokploy** (z Traefikiem), PostgreSQL 18 w tym samym stosie i codzienna kopia bazy do S3. Wszystko robisz w panelu albo przez SSH, bez Dockera na własnym komputerze. Na końcu są krótkie warianty dla Coolify i bazy w Neon.

Pliki wdrożenia:

| Plik | Co robi |
| --- | --- |
| `Dockerfile` | obraz aplikacji: Next.js `standalone`, Node 24, użytkownik bez roota, healthcheck procesu |
| `.github/workflows/obraz.yml` | buduje obraz w każdym PR, publikuje go w GHCR po scaleniu do `main` i dla tagów `v*` |
| `deploy/compose.yaml` | stos: `db`, `migrate`, `app`, limity pamięci i rotacja logów |
| `deploy/.env.example` | lista zmiennych do wklejenia w panelu |
| `deploy/proba/` | próba generalna wdrożenia dla CI i komputera programisty, na serwerze niepotrzebna ([opis](rozwoj.md#próba-wdrożenia)) |
| `deploy/backup.sh` | kopia `pg_dump` do S3 z rotacją, lista kopii i pobieranie do odtworzenia |

## 1. Wybór serwera

Wymagania:

- 8 GB RAM, 2 lub więcej vCPU, ok. 50 GB dysku (SSD albo NVMe).
- Procesor **x86-64**: obraz jest budowany tylko dla `linux/amd64`, więc VPS z ARM się nie nadaje.
- Ubuntu 24.04 LTS i publiczny adres IPv4.

Uwagi:

- Wystarczy najtańszy VPS z 8 GB, np. Contabo Cloud VPS 10 albo OVH VPS-1. Ceny często się zmieniają, więc porównaj aktualne oferty. Tanie oferty bywają z dłuższym okresem rozliczenia i opłatą za konfigurację.
- Budżet pamięci: panel z bazą i Traefikiem szacunkowo ok. 1 GB, `app` do 1 GB (limit w compose, w spoczynku ok. 100 MB), `db` do 1,5 GB. Reszta zostaje na cache systemu.
- Wybierz serwerownię blisko domowników (np. w Niemczech albo we Francji).

## 2. Pierwsze kroki na serwerze

Wszystko przez SSH jako `root` albo z `sudo`. Na komputerze z Windows `ssh` jest w PowerShellu.

1. Przy zamawianiu dodaj swój klucz publiczny SSH. Jeśli dostawca ma firewall w swoim panelu, zezwól tam tylko na 22, 80 i 443 (TCP, oraz UDP 443 dla HTTP/3). Ta blokada obowiązuje też porty publikowane przez Dockera.
2. Załóż użytkownika z `sudo`: `adduser admin`, `usermod -aG sudo admin`, a potem skopiuj klucz: `mkdir -p /home/admin/.ssh && cp ~/.ssh/authorized_keys /home/admin/.ssh/ && chown -R admin:admin /home/admin/.ssh`.
3. Zaloguj się jako `admin` w drugim oknie. Dopiero gdy to działa, wyłącz hasła i logowanie roota. W Ubuntu 24.04 wygrywa pierwsza wartość, a pliki z `/etc/ssh/sshd_config.d/` (np. `50-cloud-init.conf` z `PasswordAuthentication yes`) są czytane przed `sshd_config`, więc utwórz plik o wcześniejszej nazwie:
   ```sh
   printf 'PasswordAuthentication no\nPermitRootLogin no\n' | sudo tee /etc/ssh/sshd_config.d/00-life-os.conf
   sudo systemctl restart ssh
   sudo sshd -T | grep -E 'passwordauthentication|permitrootlogin'
   ```
   Ostatnie polecenie ma pokazać `no` dla obu.
4. Zapora: `sudo ufw allow OpenSSH`, `sudo ufw allow 80/tcp`, `sudo ufw allow 443`, `sudo ufw enable`.
5. Aktualizacje bezpieczeństwa: `sudo apt update && sudo apt install -y unattended-upgrades`, potem `sudo dpkg-reconfigure -plow unattended-upgrades` i wybierz „Tak”.

**Docker omija `ufw`.** Porty publikowane przez kontenery są otwarte mimo reguł zapory. Dotyczy to panelu Dokploy na porcie 3000, stąd firewall dostawcy z kroku 1 i tunel SSH w kroku 3. Stos Life OS nie publikuje żadnego portu.

## 3. Dokploy i domena

1. Zainstaluj panel: `curl -sSL https://dokploy.com/install.sh | sudo sh`. Instalator stawia Dockera, Traefika i panel na porcie 3000.
2. Połącz się z panelem tunelem SSH, nie przez internet: na swoim komputerze `ssh -L 3000:localhost:3000 admin@<ip-serwera>`, potem w przeglądarce `http://localhost:3000`. Od razu załóż konto administratora.
3. U rejestratora domeny dodaj rekord **A** z adresem serwera dla aplikacji (np. `life.<twoja-domena>`) i dla panelu (np. `panel.<twoja-domena>`).
4. W panelu ustaw domenę panelu z HTTPS (**Settings → Web Server**). Gdy panel działa pod tą domeną, **Settings → Web Server → Server → Disable Port 3000**. Blokadę 3000 na firewallu dostawcy zostaw.
5. Ustaw limity czasu Traefika, zanim wdrożysz aplikację ([Traefik: limity czasu](#traefik-limity-czasu)).

**Rekord AAAA (IPv6).** Dodaj go dopiero po sprawdzeniu, że aplikacja widzi prawdziwe adresy klientów IPv6 ([Limit kanału ICS](#limit-kanału-ics-i-trust_proxy)). Inaczej wszyscy klienci IPv6 mogą dzielić jeden limit kanału ICS i logowania, więc jedna osoba mogłaby blokować logowanie pozostałym.

**Cloudflare przed serwerem.** Przy pomarańczowej chmurce (proxy) Cloudflare kończy żądanie, gdy serwer nie odpowie w ciągu 125 s (dokumentacja Cloudflare z grudnia 2026; podnieść to może tylko plan Enterprise). Import książki czeka na porcję do ok. 190 s (przepis z linku przez AI mieści się: do ok. 70 s), więc rekord aplikacji ustaw na **DNS only** (szara chmurka). Cloudflare może dalej obsługiwać DNS.

## 4. Pierwsze wdrożenie

### Obraz w GHCR

Domyślnie **pakiet publiczny**: obraz nie zawiera sekretów, kod i tak jest publiczny, a serwer nie potrzebuje wtedy żadnego tokenu GitHuba.

1. Po scaleniu do `main` workflow „Obraz Docker” publikuje `ghcr.io/<konto>/life-os:latest` i `:sha-<7 znaków>`. Sprawdź w zakładce Actions, że przeszedł.
2. Nowy pakiet w GHCR jest prywatny. Na GitHubie: profil → **Packages → life-os → Package settings → Change visibility → Public**.
3. Jeśli wolisz pakiet prywatny: w Dokploy **Settings → Registry** dodaj `ghcr.io` z loginem GitHub i tokenem classic z uprawnieniem `read:packages`. Samo `docker login` przez SSH nie działa, bo Dokploy uruchamia Compose z własną konfiguracją Dockera. Tego wariantu nie sprawdzaliśmy.

### Zmienne

Wygeneruj wartości na serwerze (SSH):

- hasła bazy: `openssl rand -hex 32`, osobno dla `POSTGRES_PASSWORD`, `LIFE_MIGRATION_PASSWORD`, `LIFE_AUTH_PASSWORD`, `LIFE_APP_PASSWORD`. Tylko cyfry i litery a–f, bo hasła trafiają do adresów połączeń.
- `BETTER_AUTH_SECRET`: `openssl rand -base64 32`.
- `VAPID_PRIVATE_KEY`: klucz powiadomień na telefonach i komputerach. Polecenie jest w sekcji [Powiadomienia](#powiadomienia). Możesz go dodać później, ale bez niego powiadomienia są wyłączone. Po włączeniu powiadomień nie zmieniaj go, bo każdy musiałby włączyć je od nowa.

Zapisz je w menedżerze haseł. Pełna lista: [Zmienne produkcyjne](#zmienne-produkcyjne).

### Stos w Dokploy

Nazwy w panelu pochodzą z dokumentacji i kodu Dokploy z grudnia 2026 (v0.31). W innej wersji mogą wyglądać trochę inaczej.

1. **Projects → Create Project**, potem w projekcie **Create Service → Compose**. Źródło: **Git** z adresem repozytorium (`https://github.com/<konto>/life-os.git`), gałąź `main`, **Compose Path** `./deploy/compose.yaml`.
2. W ustawieniach usługi włącz **Isolated Deployments**. Panel tworzy wtedy osobną sieć dla tego stosu i podłącza do niej tylko Traefika, więc inne aplikacje na serwerze nie mają połączenia z Life OS.
3. Zakładka **Environment**: wklej zawartość `deploy/.env.example` i uzupełnij wartości.
4. Zakładka **Domains → Add Domain**: host z `APP_DOMAIN`, usługa `app`, port `3000`, HTTPS włączone, certyfikat Let's Encrypt. Panel sam dopisze etykiety Traefika i przekierowanie z HTTP.
5. **Deploy**. Kolejność robi Compose: `db` (przy pustym wolumenie tworzy role z haseł), `migrate` (migracje i koniec), `app` dopiero po udanych migracjach.

Sprawdzenie, czy wszystko działa:

1. `https://<APP_DOMAIN>/zdrowie` odpowiada `ok`. Status usług widać w panelu: `migrate` zakończony z kodem 0, `app` i `db` „healthy”.
2. Załóż pierwsze konto ([Pierwsze konto](#pierwsze-konto)) i gospodarstwo.
3. **Poczta:** wyślij zaproszenie na swój drugi adres albo użyj „Nie pamiętam hasła”. Wiadomość ma link `https://<APP_DOMAIN>/…`.
4. **AI (jeśli skonfigurowane):** w Budżecie „Ze zdjęcia” z paragonem albo import kilku stron książki w Przepisach.
5. **Kanał ICS:** w Kalendarzu utwórz link subskrypcji i pobierz go: `curl -sI https://<APP_DOMAIN>/kalendarz/ics/<token>.ics` daje `200` i `text/calendar`. Dodaj go w telefonie.

### Pierwsze konto

Rejestracja jest zamknięta. Konto zakłada się tylko z linku, który przyszedł mailem, więc sama znajomość czyjegoś adresu nie wystarcza. Są trzy takie linki:

- link z maila zaproszenia do gospodarstwa (oczekującego, nieprzeterminowanego). Oprócz id zaproszenia niesie jednorazowy sekret, którego nie widzi nawet zapraszający. Konto dostaje zaproszony adres, nie da się go zmienić w formularzu,
- link z maila zaproszenia do aplikacji od administratora ([Zapraszanie do aplikacji](#zapraszanie-do-aplikacji)). Daje osobne konto z własnym gospodarstwem,
- jednorazowy link „załóż konto” dla adresu administratora z `ADMIN_EMAILS`, który nie ma jeszcze konta. Tak powstaje pierwsze konto na pustej instancji.

**Administrator instancji** to konto, którego adres jest w `ADMIN_EMAILS` (kilka adresów po przecinku, wielkość liter bez znaczenia) i jest potwierdzony. Potwierdzony adres mają konta z linku startowego i z obu zaproszeń. W bazie nie ma roli administratora: uprawnienie wynika tylko z tej zmiennej, więc usunięcie adresu i ponowne wdrożenie je odbiera.

Pierwsze konto:

1. W **Environment** ustaw `ADMIN_EMAILS=<twój adres>` i kliknij **Deploy**. Poczta (`SMTP_URL`, `MAIL_FROM`) musi już działać.
2. Na `https://<APP_DOMAIN>/logowanie` wybierz „Pierwsze konto na tej instancji” (adres `/logowanie/pierwsze-konto`; przy pustym `ADMIN_EMAILS` ta strona nie istnieje) i podaj ten adres. Odpowiedź jest taka sama dla każdego adresu, a mail wychodzi tylko na adres administratora, który nie ma jeszcze konta (najwyżej 3 na kwadrans na adres).
3. Otwórz link z wiadomości na dowolnym urządzeniu. Jest ważny godzinę i działa raz; samo otwarcie (także podgląd w programie pocztowym) go nie zużywa, dopiero zapis formularza. Ustaw imię i hasło, potem utwórz gospodarstwo.
4. `ADMIN_EMAILS` zostaje ustawione: to Twoje uprawnienie do zapraszania nowych osób. Domowników zapraszasz z `/gospodarstwo`. Strona „Pierwsze konto” zostaje dostępna, ale wysyła link tylko administratorowi bez konta.

### Zapraszanie do aplikacji

Administrator zaprasza osobę do korzystania z Life OS, a nie do swojego gospodarstwa: zaproszona osoba zakłada konto i tworzy własne gospodarstwo. Nie widzi żadnych danych zapraszającego. Do wspólnego gospodarstwa zaprasza się osobno, w ustawieniach gospodarstwa.

1. W **Ustawieniach gospodarstwa** (`/gospodarstwo`) administrator widzi panel „Administracja” z linkiem „Zaproszenia do aplikacji” (`/aplikacja/zaproszenia`). Inne konta go nie widzą, a adres strony daje im 404.
2. Podaj adres e-mail i wyślij. Adres, który ma już konto, dostaje komunikat zamiast zaproszenia.
3. Na liście oczekujących jest adres i termin. „Wyślij ponownie” wysyła nowy link, a poprzedni przestaje działać. „Anuluj” usuwa zaproszenie.
4. Zaproszona osoba otwiera link z maila (`/logowanie/zaproszenie#klucz=…`), podaje imię i hasło (adres jest z zaproszenia), a potem tworzy gospodarstwo.

- Link jest ważny 7 dni i działa raz. Wygasły, zużyty albo anulowany daje komunikat „Link jest nieprawidłowy, wygasł albo został już użyty”.
- „Anuluj” unieważnia wszystkie linki wysłane na ten adres.
- Link nie działa, dopóki adresu administratora, który go wysłał, nie ma w `ADMIN_EMAILS`. Odebranie roli nie usuwa jednak jego zaproszeń: gdy adres wróci na listę, stare linki znów działają do swojego terminu. Jeśli wycofanie ma być trwałe, przed odebraniem roli anuluj oczekujące zaproszenia.
- Jeden administrator ma 20 prób wysłania na 24 godziny (ponowne wysłanie i nieudana wysyłka maila też się liczą), żeby przejęte konto nie rozsyłało spamu. Licznik jest w pamięci procesu, więc restart aplikacji go zeruje.
- Lista oczekujących jest wspólna dla wszystkich administratorów instancji.

**Aktualizacja ze starszej wersji (`REGISTRATION_EMAILS`):** zmienna `REGISTRATION_EMAILS` jest przestarzała i nie działa.

1. Najpierw w **Environment** ustaw `ADMIN_EMAILS=<twój adres>`. Zrób to także wtedy, gdy `REGISTRATION_EMAILS` jest puste albo już usunięte (dawna instrukcja kazała ją wyczyścić po założeniu pierwszego konta). Bez tego po aktualizacji nikt nie jest administratorem.
2. Usuń `REGISTRATION_EMAILS` i dopiero wtedy wdróż nową wersję.

`deploy/compose.yaml` nie przekazuje starej zmiennej, więc w Dokploy nie będzie o niej ostrzeżenia (pojawia się tylko tam, gdzie zmienna trafia do procesu, np. lokalny `.env`). Gdy `ADMIN_EMAILS` jest puste, aplikacja na produkcji ostrzega przy starcie: „nikt nie może zapraszać do aplikacji ani założyć pierwszego konta”. Jeśli Twoje konto powstało przy otwartej rejestracji i nie ma potwierdzonego adresu, ekran zaproszeń się nie pokaże. Potwierdź adres przez SSH: `docker exec <projekt>-db-1 psql -U postgres -d life_os -c "update \"user\" set email_verified = true where email = '<twój adres>'"`.

Co to daje, a czego nie:

- Publiczne `POST /api/auth/sign-up/email` bez linku zawsze odpowiada tak samo (`403`, kod `REGISTRATION_NOT_ALLOWED`), także przy błędnych danych. Nie zdradza, czy adres ma konto, zaproszenie albo jest na liście.
- Kto ma link z maila zaproszenia, widzi zaproszony adres i dowie się, czy ma on już konto. Link jest jak klucz: nie przekazuj go dalej. Sam id zaproszenia (widzi go zapraszający) pozwala tylko przyjąć zaproszenie istniejącemu kontu z tym adresem, konta nie założy.
- Sekret z maila zaproszenia trafia tylko do fragmentu adresu (`#klucz=…`), którego przeglądarka nie wysyła do serwera, więc nie ma go w logach ani w nagłówku Referer. Strona logowania usuwa go z paska adresu po otwarciu.
- Gdy link mógł trafić w niepowołane ręce, wyślij zaproszenie ponownie na ten sam adres: nowy mail ma nowy sekret, a stary link przestaje zakładać konto. Anuluj zaproszenie, jeśli ta osoba nie ma dołączyć wcale.
- Kto ma link zaproszenia do aplikacji, widzi zaproszony adres. Sekret jest tylko we fragmencie adresu, jak w zaproszeniu do gospodarstwa.
- Zamknięta rejestracja chroni przed obcymi bez konta. Gospodarstwa zakłada tylko administrator i osoby, którym na to pozwolił, a zaprasza do nich właściciel. Limity AI dzielą więc osoby zaproszone przez Ciebie i domownicy zaproszeni przez nie. Do aplikacji (osobne konto z własnym gospodarstwem) zaprasza tylko administrator.
- Istniejące konta logują się i resetują hasło bez zmian, a ich gospodarstwa działają dalej.
- Ilość danych jednego gospodarstwa ma limit ([Ile się zmieści](gospodarstwo-i-konto.md#ile-się-zmieści)). Eksport domu przy wszystkich limitach mieści się w pamięci kontenera `app` (1 GB). Na czas pobierania zajmuje do ok. 0,8 GB (w tym ok. 0,25 GB zdjęć) w katalogu tymczasowym kontenera, dla jednej osoby jeden plik naraz.

`REGISTRATION_OPEN=true` otwiera rejestrację dla każdego. Służy tylko do lokalnego rozwoju i testów. Na produkcji (`NODE_ENV=production`) aplikacja wypisuje wtedy ostrzeżenie przy starcie. `deploy/compose.yaml` tej zmiennej nie przekazuje.

Gdy coś nie działa: logi usługi w panelu (zakładka **Logs**) albo `docker logs <kontener>` przez SSH. `migrate` z błędem `28P01` oznacza złe hasło roli, zwykle bazę zainicjowaną wcześniej innymi hasłami ([Zmiana hasła](#zmiana-hasła)).

**Kto może zakładać gospodarstwa.** Tylko administrator i osoby, które założyły konto z zaproszenia do aplikacji. Konto z zaproszenia do czyjegoś gospodarstwa nie założy własnego, więc nie zaprosi też kolejnych osób. Prawo jest zapisane przy koncie i nie zależy od tego, czy zaproszenie jeszcze istnieje.

- Dajesz je i odbierasz na tym samym ekranie, w panelu „Kto może zakładać gospodarstwa”. Odebranie dotyczy tylko nowych gospodarstw.
- Administrator ma je, dopóki jego adres jest w `ADMIN_EMAILS`.
- Konta, które przy aktualizacji do tej wersji miały własne gospodarstwo, zachowują prawo. Konta bez własnego gospodarstwa go nie mają, także założone wcześniej z zaproszenia do aplikacji: dodaj je w panelu.
- Gdyby konto powstało na starszej wersji aplikacji po tej migracji (np. po cofnięciu wdrożenia), prawo też trzeba dodać w panelu.
- `REGISTRATION_OPEN=true` (tylko lokalnie) pozwala zakładać gospodarstwa każdemu.

### Powiadomienia

Opcjonalne. Bez klucza aplikacja działa jak dotąd, a ekran Konto mówi, że powiadomienia są wyłączone na instancji.

1. Wygeneruj klucz na serwerze (na komputerze z repozytorium: `pnpm run push:keys`):

   ```sh
   docker run --rm node:24-slim node -e 'const e=require("crypto").createECDH("prime256v1");e.generateKeys();console.log(Buffer.from(e.getPrivateKey("hex").padStart(64,"0"),"hex").toString("base64url"))'
   ```

2. Wpisz go w panelu jako `VAPID_PRIVATE_KEY` i wdróż ponownie. Publiczny klucz aplikacja wylicza sama.
3. Każdy domownik włącza powiadomienia na swoim urządzeniu: Konto → Powiadomienia.

Klucz jest jak hasło i ma zostać ten sam. Po zmianie klucza każdy włącza powiadomienia od nowa. Aplikacja łączy się wtedy z internetem do usług Google, Mozilli, Apple i Microsoftu (HTTPS, port 443).

Sprawdź po wdrożeniu, bo bez telefonu i HTTPS nie da się tego przetestować:

- [ ] Android (Chrome): włączenie, „Wyślij próbne” przy zamkniętej aplikacji i zablokowanym ekranie.
- [ ] Android: „Zrobione” w powiadomieniu o zadaniu kończy zadanie bez otwierania aplikacji.
- [ ] iPhone w Safari: Konto pokazuje instrukcję „Do ekranu początkowego”.
- [ ] iPhone z ikony na ekranie początkowym: włączenie, próbne, dotknięcie otwiera zadanie.
- [ ] Komputer: włączenie i próbne w używanej przeglądarce.
- [ ] Zadanie z godziną za kilka minut przypomina o czasie na wszystkich urządzeniach, a dotknięcie otwiera to zadanie.
- [ ] Wylogowanie telefonu z listy „Urządzenia” na komputerze: telefon nie dostaje następnego przypomnienia.
- [ ] „Ukryj treść”: na zablokowanym ekranie jest samo „Masz przypomnienie”.
- [ ] Poranny skrót następnego dnia o wybranej godzinie.
- [ ] Telefon wyłączony w chwili przypomnienia, włączony po kwadransie: jedno powiadomienie, nie dwa.

## 5. Aktualizacja i wycofanie

Wdrożenie zatrzymuje starą aplikację przed startem nowej, więc krótka przerwa jest nieunikniona (świadomie bez zero-downtime: jeden proces, limity w pamięci). `app` dostaje do 200 s na dokończenie trwających żądań, więc import, który właśnie trwa, zwykle się skończy, ale wdrożenie wtedy czeka. Wdrażaj, gdy nikt nie importuje książki.

**Aktualizacja:**

1. Scal zmiany do `main` i poczekaj, aż workflow „Obraz Docker” skończy (ok. 3–5 minut).
2. Zanotuj obecny tag obrazu do wycofania: `docker inspect -f '{{.Config.Image}} {{.Image}}' <projekt>-app-1` (przy `latest` tag `sha-…` z tego dnia znajdziesz w GHCR albo w Actions).
3. Gdy aktualizacja zmienia schemat (nowe pliki w `drizzle/`), zrób kopię tuż przed: `sudo sh /usr/local/bin/life-os-backup /etc/life-os-backup.env`.
4. W Dokploy kliknij **Deploy**. `pull_policy: always` pobiera nowy `latest`, potem rusza `migrate`, a nowa `app` startuje dopiero po udanych migracjach.
5. Sprawdź `/zdrowie` i zaloguj się.

Automatyczne wdrożenie z panelu przy każdym wypchnięciu ruszyłoby przed zbudowaniem obrazu i wdrożyło poprzedni `latest`, więc zostaw wdrażanie ręczne.

**Wycofanie:**

1. W **Environment** ustaw `LIFE_OS_IMAGE=ghcr.io/<konto>/life-os:sha-<7 znaków>` (tag zanotowany przed aktualizacją) i kliknij **Deploy**.
2. Po naprawie wróć do `:latest`.

Migracje działają tylko naprzód. Starsza wersja aplikacji na nowszej bazie zwykle działa, bo migracje dodają kolumny i tabele, ale nie jest to gwarantowane. Gdy migracja coś zepsuła, odtwórz kopię z kroku 3 ze starszym obrazem ([Odtwarzanie](#odtwarzanie)).

## 6. Kopie zapasowe i odtwarzanie

Kopie robi `deploy/backup.sh` z crona i wysyła je do zewnętrznego S3, np. Cloudflare R2 (darmowe 10 GB, bez opłat za pobieranie; stan z grudnia 2026). Dzienna kopia małej bazy domowej to kilka MB i zdjęcia przepisów ([Ile zajmują kopie](#ile-zajmują-kopie)).

**Nie używaj zakładki Backups w Dokploy do tej bazy.** Panel robi zrzut z `--no-acl`, więc po odtworzeniu role aplikacji nie mają uprawnień do tabel (`permission denied`), a jego wbudowane odtwarzanie zmienia właścicieli obiektów (`-O --clean`).

### Kubełek S3 (Cloudflare R2)

1. W Cloudflare: **R2 → Create bucket**, np. `life-os-kopie`.
2. **R2 → Manage API tokens → Create API token** (nazwy według panelu Cloudflare, mogą się zmienić) z uprawnieniem „Object Read & Write” tylko dla tego kubełka. Zapisz Access Key ID, Secret Access Key i endpoint `https://<id-konta>.r2.cloudflarestorage.com`.

### Skrypt kopii

Skrypt robi `pg_dump --format=custom --compress=zstd:1` jako `postgres` (tabele mają wymuszone RLS, a uprawnienia ról są w zrzucie), wysyła plik przez `rclone` (z obrazu Dockera) i usuwa w S3 kopie starsze niż `KEEP_DAYS` (domyślnie 30 dni). Do S3 trafia tylko plik zaszyfrowany programem `age` (`life-os-<data>.dump.age`). Na serwerze przez 3 dni leży zwykła kopia w `/var/backups/life-os`, także gdy wysyłka się nie uda: baza i tak jest na tym samym dysku, a cofnięcie aktualizacji nie wymaga wtedy klucza. Klucze czyta z pliku, nie z wiersza poleceń.

1. Pobierz skrypt z tej samej wersji, którą wdrażasz (tag albo commit, nie `main`): `sudo curl -fsSL -o /usr/local/bin/life-os-backup https://raw.githubusercontent.com/<konto>/life-os/<tag-albo-commit>/deploy/backup.sh`. Przeczytaj go przed pierwszym uruchomieniem.
2. Klucz do kopii: `sudo apt install -y age`, potem `age-keygen`. Polecenie tylko wypisuje klucze, niczego nie zapisuje:
   - `AGE-SECRET-KEY-…` to **klucz prywatny**. Zapisz go w menedżerze haseł i jeszcze w jednym miejscu poza serwerem, np. na wydruku. **Bez niego nie odtworzysz kopii z S3 i nikt Ci nie pomoże.** Nie zapisuj go na serwerze.
   - `age1…` (wiersz „public key”) to klucz publiczny. Wpisz go niżej jako `AGE_RECIPIENT`.
3. Utwórz `/etc/life-os-backup.env` ze zmiennymi z nagłówka skryptu i ustaw `sudo chown root:root` oraz `sudo chmod 600`. `COMPOSE_PROJECT` to nazwa aplikacji Compose w Dokploy: znajdziesz ją w `docker ps --format '{{.Names}}'` (część przed `-db-1`).
4. Załóż darmowy monitor typu „heartbeat” (sygnał raz na dobę, alarm, gdy nie przyjdzie) i wpisz jego adres w `BACKUP_HEARTBEAT_URL`. Skrypt wysyła sygnał tylko po udanej kopii, więc dowiesz się też o cichym błędzie crona.
5. Sprawdź ręcznie: `sudo sh /usr/local/bin/life-os-backup /etc/life-os-backup.env`, potem `… /etc/life-os-backup.env lista`.
6. **Sprawdź od razu, czy zapisany klucz otwiera kopię:** `… pobierz life-os-<data>.dump.age`, potem `… odszyfruj life-os-<data>.dump.age` i wklej klucz prywatny z menedżera haseł. Ma się pojawić „Odszyfrowano”.
7. Cron: `sudo crontab -e` i linia `30 3 * * * sh /usr/local/bin/life-os-backup /etc/life-os-backup.env >> /var/log/life-os-backup.log 2>&1`.

**Bez szyfrowania:** `AGE_RECIPIENT=brak`. Wtedy w S3 leży zwykły zrzut z całym budżetem i adresami domowników, a czyta go każdy, kto ma dostęp do kubełka. Bez tej zmiennej skrypt kończy się błędem.

**Nowy klucz:** wygeneruj następny i podmień `AGE_RECIPIENT`. Starsze kopie otwiera tylko stary klucz, więc trzymaj go jeszcze przez `KEEP_DAYS`.

### Ile zajmują kopie

Zdjęcia przepisów są w bazie, więc każda kopia zawiera wszystkie. Zmierzone na 1426 sztucznych zdjęciach (200 MB, czyli limit jednego gospodarstwa):

| Kompresja `pg_dump` | Rozmiar na 1 MB zdjęć | Czas zrzutu 200 MB |
| --- | --- | --- |
| `zstd:1` (używana) | 1,00 MB | 0,9 s |
| `zstd:3` | 1,04 MB | 3,3 s |
| domyślna (gzip) | 1,11 MB | 13,8 s |
| bez kompresji | 2,01 MB | 1,0 s |

To pomiar na jednym komputerze i sztucznych zdjęciach. Czasy zależą od procesora: w drugim pomiarze, na jednym rdzeniu, `zstd:1` był ok. 6–7 razy szybszy od gzip.

30 dziennych kopii to 30 razy tyle, ile zajmują zdjęcia: przy 300 zdjęciach (ok. 40 MB) ok. 1,3 GB, a przy pełnych 200 MB ok. 6,3 GB. Jedno gospodarstwo mieści się więc w darmowych 10 GB, dwa przy limicie już nie: zmniejsz wtedy `KEEP_DAYS`. Na serwerze leżą dodatkowo kopie z 3 dni.

### Odtwarzanie

Odtwarzanie zawsze zaczyna od pustej bazy, więc działa też wtedy, gdy baza jest nowsza od kopii. Sprawdzone lokalnie: kopia → pusta baza → `pg_restore` → migracje → logowanie, odczyt przez `life_app` i kanał ICS.

1. Odłóż obecny stan, żeby nie stracić danych zapisanych po wybranej kopii: `sudo sh /usr/local/bin/life-os-backup /etc/life-os-backup.env`. Przy wycofaniu ustaw w Environment `LIFE_OS_IMAGE` z tagiem z dnia kopii, bo inaczej `migrate` od razu doda nowsze migracje. Na nowym serwerze najpierw wdroż stos z tymi samymi zmiennymi.
2. Zatrzymaj aplikację: `docker stop <projekt>-app-1`.
3. Kopia sprzed najwyżej 3 dni może leżeć jeszcze w `/var/backups/life-os` i nie wymaga klucza. Starszą, albo na nowym serwerze, pobierz z S3: `sudo sh /usr/local/bin/life-os-backup /etc/life-os-backup.env lista`, potem `… pobierz life-os-<data>.dump.age` i `… odszyfruj life-os-<data>.dump.age` (pyta o klucz prywatny). Nowy serwer potrzebuje wcześniej `apt install age`.
4. Pusta baza, role i odtworzenie (jako `postgres`; jedna transakcja, więc błąd niczego nie zostawia w połowie):
   ```sh
   docker exec <projekt>-db-1 psql -U postgres -d postgres -v ON_ERROR_STOP=1 \
     -c 'DROP DATABASE life_os WITH (FORCE)' -c 'CREATE DATABASE life_os'
   docker exec <projekt>-db-1 sh /docker-entrypoint-initdb.d/10-life-os.sh
   sudo sh -c 'docker exec -i <projekt>-db-1 pg_restore --username=postgres --dbname=life_os \
     --exit-on-error --single-transaction < /var/backups/life-os/life-os-<data>.dump'
   ```
5. **Deploy** w panelu: `migrate` dociąga migracje nowsze niż kopia (tylko te, które zna wybrany obraz), potem startuje `app`. Test odbiorczy:
   - `https://<APP_DOMAIN>/zdrowie` daje `ok` (sprawdza obie role aplikacji),
   - logowanie istniejącym kontem i dane gospodarstwa na miejscu,
   - `docker exec <projekt>-db-1 psql "postgresql://life_app:<LIFE_APP_PASSWORD>@127.0.0.1/life_os" -c 'select count(*) from tasks'` zwraca liczbę (bez sesji RLS może to być 0), a nie `permission denied`,
   - zapisany link ICS daje `200`, bo baza ma skróty tokenów.

Role i uprawnienia do samej bazy są obiektami całego serwera, więc nie ma ich w zrzucie. Zakłada je skrypt ról, a zrzut przywraca właścicieli tabel i uprawnienia w bazie. `pg_restore --clean` na istniejącej bazie zawodzi, gdy nowsza migracja dodała tabelę z kluczem obcym (sprawdzone), dlatego krok 4 usuwa bazę.

### Zmiana hasła

Skrypt ról działa sam tylko przy pustym wolumenie, a kontener `db` widzi nowe zmienne dopiero po odtworzeniu. Sama zmiana w Environment zostawia więc stare hasło w bazie i aplikacja dostaje `28P01`. Procedura w oknie serwisowym:

1. Zmień wartość (`LIFE_APP_PASSWORD`, `LIFE_AUTH_PASSWORD` albo `LIFE_MIGRATION_PASSWORD`) w **Environment**.
2. **Deploy**: odtwarza `db` z nowymi zmiennymi. Przy zmienionym haśle migracji `migrate` kończy się błędem i `app` nie startuje; przy pozostałych `app` startuje, ale `/zdrowie` daje 503. To oczekiwane.
3. Ustaw hasła w bazie z nowego środowiska kontenera: `docker exec <projekt>-db-1 sh /docker-entrypoint-initdb.d/10-life-os.sh`.
4. **Deploy** jeszcze raz i sprawdź `/zdrowie`: `ok` znaczy, że łączą się obie role aplikacji.
5. `POSTGRES_PASSWORD` działa tylko przy pierwszym starcie. Zmień go osobno: `docker exec -it <projekt>-db-1 psql -U postgres -c '\password postgres'`, potem tę samą wartość wpisz w Environment.

## 7. Monitorowanie minimum

- **Zdrowie:**
  - Healthcheck kontenera (`/zdrowie/proces`, co 30 s) sprawdza tylko, czy serwer odpowiada. Kontener „unhealthy” Traefik wycina z routingu, więc sprawdzanie bazy w tym miejscu zamieniłoby awarię bazy w 404 na całej domenie.
  - `/zdrowie` sprawdza obie role bazy i odpowiada `200` albo `503`, bez szczegółów. Dodaj zewnętrzny monitor z darmowym planem, który odpytuje je co kilka minut i alarmuje przy każdym kodzie spoza 2xx.
- **Logi bez tokenów:**
  - Aplikacja nie loguje adresów żądań, a token kanału ICS jest w adresie.
  - Access log Traefika jest w Dokploy wyłączony. **Nie włączaj strony Requests w Dokploy**: zapisuje własną sekcję `accessLog` z pełnymi ścieżkami ([Access log Traefika](#access-log-traefika)).
  - Logi Postgresa nie zawierają tokenów.
- **Logi Dockera:** `deploy/compose.yaml` ustawia rotację (3 pliki po 10 MB na kontener), bez zmiany ustawień demona.
- **Miejsce na dysku:** `df -h` i `docker system df` raz w miesiącu. Usuwaj stare obrazy: `docker image prune -a` (usuwa tylko nieużywane).
- **Luki w bibliotekach:**
  1. Co poniedziałek workflow „Luki w bibliotekach” porównuje zainstalowane wersje z ogłoszeniami w repozytoriach autorów. Gdy coś znajdzie, kończy się błędem, a GitHub wysyła maila (o ile masz włączone powiadomienia Actions: **Settings → Notifications** na koncie GitHub). Ogłoszenia bywają tam wcześniej niż w `pnpm audit` i alertach Dependabota. Tak było w grudniu 2026.
  2. W logu przebiegu jest biblioteka, wersja z poprawką i link. Jeśli luka nas dotyczy, zaktualizuj bibliotekę, przejdź testy i wdróż ([Aktualizacja](#5-aktualizacja-i-wycofanie)). Luki „high” i „critical” nie czekają. Jeśli nie dotyczy, dopisz ją z powodem do `reviewedAdvisories` w `scripts/advisories.ts`.
  3. Raz w miesiącu sprawdź w zakładce **Actions**, czy workflow działa. GitHub wyłącza harmonogram w publicznym repozytorium po 60 dniach bez zmian. Od razu sprawdzisz to samo poleceniem `pnpm run check:advisories`.
- **Kopie:** monitor heartbeat z [Skryptu kopii](#skrypt-kopii) i raz na kwartał odtworzenie na próbę, np. na tymczasowym serwerze.

## 8. Coolify zamiast Dokploy

Nieprzetestowane. Ten sam obraz i ten sam `deploy/compose.yaml` (nie ma w nim etykiet ani sieci panelu). Różnice:

1. Instalacja: `curl -fsSL https://cdn.coollabs.io/coolify/install.sh | sudo bash`. Panel jest na porcie 8000: zablokuj go na firewallu dostawcy i łącz się tunelem SSH, jak z portem 3000 Dokploy.
2. Nowy zasób: aplikacja z publicznego repozytorium, typ budowania **Docker Compose**, plik `/deploy/compose.yaml`.
3. Domena: przy usłudze `app` wpisz `https://<APP_DOMAIN>:3000` (port kontenera). Coolify sam dopisze etykiety Traefika.
4. Limity czasu: **Servers → serwer → Proxy → Configuration** to compose Traefika. Dopisz do `command` `--entrypoints.http.transport.respondingTimeouts.readTimeout=300s` i to samo dla `https`, potem restart proxy.
5. Kopie i odtwarzanie przez `deploy/backup.sh` (`COMPOSE_PROJECT` z `docker ps`). Reszta bez zmian.

## 9. Wariant z bazą w Neon

Nieprzetestowane. Bez zmian w kodzie, ale z własną kopią `deploy/compose.yaml` (np. jako „Raw” w panelu). Stan dokumentacji Neon z grudnia 2026:

- **Compose:** usuń usługę `db`, wolumen, `configs` i oba wpisy `depends_on: db`. Zostaw `app → migrate`. Trzy adresy wpisz wprost, bez poolera i z TLS: `postgresql://<rola>:<hasło>@<host-bez-pooler>/<baza>?sslmode=require` dla `MIGRATION_DATABASE_URL`, `AUTH_DATABASE_URL` i `APP_DATABASE_URL`.
- **Role i właściciel bazy:** role trzeba założyć SQL-em (`CREATE ROLE … LOGIN PASSWORD …`), bo role z konsoli dostają `neon_superuser` (omija RLS). Właściciela bazy zmienia się przez API Neon, nie przez `ALTER DATABASE … OWNER`, a obiekty muszą należeć do `life_migration` (funkcje `SECURITY DEFINER`).
- **Usypianie:** w darmowym planie baza zasypia po 5 minutach bezczynności i nie da się tego wyłączyć. Zewnętrzny monitor `/zdrowie` co kilka minut utrzymuje ją obudzoną i zużywa godziny obliczeń.
- **Limity darmowego planu:** 100 CU-godzin na projekt miesięcznie i 1 GB miejsca. Po przekroczeniu godzin baza jest wstrzymana do końca okresu, także dla `pg_dump`.
- **Kopie:** `deploy/backup.sh` zakłada bazę w Dockerze. Przy Neon `pg_dump` robi rola z konsoli, a darmowy plan ma też 6 godzin historii.

## Zmienne produkcyjne

W panelu wklejasz zmienne z `deploy/.env.example`. Compose składa z nich zmienne aplikacji.

| Zmienna w panelu | Co robi |
| --- | --- |
| `LIFE_OS_IMAGE` | obraz, np. `ghcr.io/<konto>/life-os:latest` albo `:sha-…` przy wycofaniu |
| `APP_DOMAIN` | domena bez `https://`, ta sama co w zakładce Domains. Z niej powstaje `BETTER_AUTH_URL=https://<APP_DOMAIN>` (linki w mailach, adres kanału ICS) |
| `BETTER_AUTH_SECRET` | losowy sekret sesji. Zmiana wylogowuje wszystkich |
| `POSTGRES_PASSWORD` | superużytkownik `postgres`: kopie i administracja. Aplikacja go nie używa |
| `LIFE_MIGRATION_PASSWORD`, `LIFE_AUTH_PASSWORD`, `LIFE_APP_PASSWORD` | hasła trzech ról. Z nich powstają `MIGRATION_DATABASE_URL` (tylko `migrate`), `AUTH_DATABASE_URL` i `APP_DATABASE_URL` (tylko `app`) |
| `SMTP_URL` | serwer poczty, np. `smtp://<login>:<hasło>@<serwer>:587` (STARTTLS) albo `smtps://…:465`. Popularni dostawcy poczty transakcyjnej mają darmowe plany na kilkadziesiąt–kilkaset maili dziennie. Wymagają potwierdzenia domeny nadawcy (rekordy SPF i DKIM). Szyfrowanie jest obowiązkowe: gdy serwer nie oferuje STARTTLS, mail nie wychodzi (w logu `app` jest `[mail] SMTP failure: ETLS`; `EAUTH` oznacza zły login albo hasło). Wyjątek to serwer na tym samym komputerze (`localhost`). `?requireTLS=false` na końcu adresu wyłącza ten wymóg, ale wtedy hasło i linki idą otwartym tekstem |
| `MAIL_FROM` | nadawca z potwierdzonej domeny, np. `Life OS <life-os@<twoja-domena>>` |
| `ADMIN_EMAILS` | administratorzy instancji, adresy po przecinku. Administrator bez konta dostaje jednorazowy link do założenia konta, a z kontem zaprasza nowe osoby do aplikacji ([Pierwsze konto](#pierwsze-konto), [Zapraszanie do aplikacji](#zapraszanie-do-aplikacji)). Zastępuje przestarzałą `REGISTRATION_EMAILS` |
| `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL`, `AI_BASE_URL` | dostawca AI ([rozwoj.md](rozwoj.md#dostawca-ai)). Puste `AI_PROVIDER` wyłącza funkcje AI |
| `RECEIPT_DAILY_LIMIT`, `COOKBOOK_DAILY_LIMIT`, `RECIPE_LINK_AI_DAILY_LIMIT` | dobowe limity instancji (paragony, porcje książek, odczyty przepisów z linku przez AI). Puste: 200, 400 i 200 |
| `CAPTURE_DAILY_LIMIT`, `CAPTURE_PERSON_DAILY_LIMIT` | dobowe limity odczytu „Dodaj cokolwiek” przez AI: dla całej instancji i na osobę. Puste: 200 i 50 |
| `OFFLINE_WORKER` | `off` wyłącza service worker (listę zakupów bez sieci i powiadomienia) i usuwa go z urządzeń przy następnej wizycie ([opis](rozwoj.md#wyłącznik)). Puste: włączony |
| `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | klucz powiadomień push i kontakt dla usług push ([Powiadomienia](#powiadomienia)). Pusty klucz: powiadomienia wyłączone. Pusty kontakt: `https://<APP_DOMAIN>` |
| `TRUST_PROXY` | nagłówek z adresem klienta dla limitu kanału ICS i limitów logowania. Puste: `x-real-ip` |

Hasła zmieniasz według [Zmiany hasła](#zmiana-hasła), nie samą zmienną.

## Jak to działa

### Obraz

- Etap budowania ma atrapy zmiennych, bo moduły serwera czytają je przy imporcie, a `next build` je importuje. Atrapy nie trafiają do obrazu (sprawdzone wyszukaniem w gotowym obrazie). Wszystkie strony są dynamiczne, więc prawdziwe wartości przychodzą przy starcie kontenera.
- `output: "standalone"` włącza tylko obraz (`NEXT_OUTPUT=standalone`). Lokalnie, w CI i w Playwright zostaje `next start`, który nie obsługuje `standalone`.
- `server.js` nasłuchuje na `HOSTNAME=0.0.0.0` i `PORT=3000`. Lokalne `pnpm start` zostaje na `localhost`.
- PDF.js działa w przeglądarce, `ical.js` tylko w testach, `drizzle/` jest potrzebny tylko migracjom. Obraz ma `public`, `.next/static`, `drizzle` i `migrate.cjs`.
- Zmierzone lokalnie (grudzień 2026): obraz ok. 410 MB po rozpakowaniu, ok. 97 MB do pobrania. Aplikacja w spoczynku 90–110 MB RAM, a przy limicie 1 GB Node ustawia stertę na ok. 560 MB.

### Nagłówki bezpieczeństwa

Aplikacja sama wysyła CSP, HSTS i pozostałe nagłówki (opis w [rozwoj.md](rozwoj.md#nagłówki-bezpieczeństwa)), więc w Traefiku ich nie ustawiaj. HSTS włącza się, gdy `BETTER_AUTH_URL` zaczyna się od `https://`, i obowiązuje rok: po pierwszym wejściu przeglądarka nie otworzy tej domeny przez HTTP. Nie obejmuje subdomen.

### Zatrzymanie i wdrożenie

Na SIGTERM serwer Next przestaje przyjmować połączenia, kończy trwające żądania i wychodzi. Zmierzone na obrazie z Traefikiem: żądanie trwające 30 s, przerwane `docker stop` po 5 s, kończy się `502` przy domyślnych 10 s Compose, a `200` przy dłuższym czasie. Proces wychodzi wtedy po ok. 116 s, bo czeka jeszcze na zamknięcie połączenia keep-alive z Traefikiem (`KEEP_ALIVE_TIMEOUT` 95 s). Bez żądań w toku wychodzi od razu. Stąd `stop_grace_period: 200s` dla `app`.

Powiadomienia wysyła ten sam proces. Po SIGTERM nie zaczyna następnej wysyłki i nie wydłuża zatrzymania. Co nie zdążyło wyjść, czeka w bazie na następny start.

### Migracje

Osobna usługa `migrate` z tego samego obrazu (`node migrate.cjs`: `scripts/migrate.ts` spakowany przez esbuild, bez `node_modules`). `app` ma `depends_on: migrate: condition: service_completed_successfully`, więc Compose nie uruchomi nowej wersji, gdy migracje się nie udały. Dlaczego nie migracje przy starcie aplikacji: aplikacja nie dostaje hasła roli migracji, a nieudana migracja nie zapętla restartów aplikacji. Compose uruchamia `migrate` przy każdym `up`, a wykonane migracje są pomijane. Drizzle wykonuje wszystkie oczekujące migracje w jednej transakcji, więc nieudana aktualizacja zostawia schemat w poprzedniej wersji.

### Baza

- Postgres 18 bez publicznego portu, w sieci stosu pod nazwą `life-os-db`.
- Strojenie dla 8 GB RAM: `shared_buffers=512MB`, `effective_cache_size=2GB`, `work_mem=8MB`, `maintenance_work_mem=128MB`, `max_connections=50`. To nie jest limit: `work_mem` może być użyte wiele razy naraz. Twardy limit kontenera to `mem_limit: 1536m`.
- Role z haseł w zmiennych: skrypt w `configs` w `deploy/compose.yaml`, bez osobnego pliku na serwerze. Można go uruchamiać wielokrotnie: zakłada brakujące role i ustawia hasła na nowo. Lokalna wersja to `scripts/init-db.sql`; zmieniaj je razem.

### Traefik: limity czasu

Domyślne wartości Traefika v3 (Dokploy instaluje v3.8 i ich nie zmienia):

| Ustawienie | Domyślnie | Znaczenie dla Life OS |
| --- | --- | --- |
| wejście `readTimeout` | 60 s | czas na odczyt całego żądania z treścią. **Ucina wolny upload**: 15 MiB przy ok. 1 Mbit/s skończył się po 60 s |
| wejście `writeTimeout` | 0 (bez limitu) | długie odpowiedzi przechodzą |
| wejście `idleTimeout` | 180 s | bezczynne połączenie keep-alive |
| transport `responseHeaderTimeout` | 0 (bez limitu) | czekanie na odpowiedź aplikacji |
| transport `idleConnTimeout` | 90 s | stąd `KEEP_ALIVE_TIMEOUT=95000` w compose |

Sprawdzone lokalnie z Traefikiem v3.8 i podstawionym wolnym dostawcą AI: odczyt porcji trwający 170 s przechodzi z domyślnymi ustawieniami (HTTP/1.1 i HTTP/2 z przeglądarki). Upload 15 MiB trwający 128 s przechodzi dopiero po podniesieniu `readTimeout`. Wyżej niż 300 s nie ma sensu: tyle Node daje na odebranie całego żądania (`requestTimeout`), więc 16 MiB zapisu książki wymaga łącza od ok. 0,5 Mbit/s.

Co ustawić w Dokploy (przez SSH):

1. Otwórz `/etc/dokploy/traefik/traefik.yml`.
2. W `entryPoints` dopisz do `web` i `websecure`:
   ```yaml
       transport:
         respondingTimeouts:
           readTimeout: 300s
   ```
3. **Settings → Web Server → Traefik → Reload** (albo `docker restart dokploy-traefik`).
4. Panel nadpisuje ten plik przy niektórych zmianach ustawień, więc po aktualizacji Dokploy i po zmianach Traefika w panelu sprawdź, czy wpis został.

Limit treści żądania: Traefik domyślnie go nie ma, a 16 MiB zapisu książki mieści się też w darmowym Cloudflare (100 MB).

### Limit kanału ICS i `TRUST_PROXY`

Wybrany jest limit w aplikacji (`TRUST_PROXY=x-real-ip`), bez middleware `ratelimit` Traefika: aplikacja już ma limity na adres, na link i bezpiecznik instancji ([rozwoj.md](rozwoj.md#kanał-ics-kalendarza)), a middleware wymagałoby osobnego routera dla ścieżki.

- Traefik usuwa `X-Real-Ip` i `X-Forwarded-*` od klientów spoza `forwardedHeaders.trustedIPs` (Dokploy go nie ustawia) i wpisuje `X-Real-Ip` z adresu połączenia. Sprawdzone lokalnie: 60 pobrań na minutę przechodzi, potem 429, także z podrobionym `X-Real-Ip` i `X-Forwarded-For`.
- Z tego samego nagłówka korzystają limity logowania i resetu hasła.
- Nagłówkowi można ufać tylko wtedy, gdy ruch przychodzi przez Traefika. Z Isolated Deployments sieć stosu dzieli z aplikacją tylko Traefik. Bez tej opcji każda inna aplikacja w `dokploy-network` mogłaby łączyć się z `app` bezpośrednio i podać dowolny adres.
- Traefik jest wspólny dla wszystkich aplikacji na serwerze. Jeśli dla innej aplikacji dodasz na wejściu `forwardedHeaders.trustedIPs` (np. zakresy Cloudflare), `X-Real-Ip` od tych adresów przestanie być nadpisywany także dla Life OS.
- **Do sprawdzenia na serwerze:** Dokploy publikuje porty Traefika przez most Dockera. Dla IPv4 adres klienta zwykle zostaje, ale IPv6 bez IPv6 w Dockerze przechodzi przez `docker-proxy` i Traefik widzi adres bramy Dockera (wspólny limit dla wszystkich). Sprawdź tymczasowym access logiem ([niżej](#access-log-traefika)) z telefonu w sieci komórkowej i zobacz `ClientHost`. Lokalny Docker Desktop zawsze pokazuje bramę, więc tego nie sprawdziliśmy.
- **Za proxy Cloudflare** adres połączenia to Cloudflare, więc wszyscy dzielą jeden limit. Wtedy `TRUST_PROXY=cf-connecting-ip`, ale tylko gdy serwer przyjmuje ruch wyłącznie z adresów Cloudflare na wszystkich wejściach (TCP 80 i 443 oraz UDP 443 dla HTTP/3), bo inaczej nagłówek można podrobić. Prościej zostać przy „DNS only” (potrzebne i tak dla importu książek).

### Access log Traefika

W `traefik.yml` od Dokploy nie ma sekcji `accessLog`, więc log dostępu jest wyłączony, a adresy z tokenem nigdzie nie trafiają. **Nie włączaj go przełącznikiem strony Requests w Dokploy:** panel zapisuje wtedy całą sekcję `accessLog` od nowa (plik JSON z pełnymi ścieżkami) i kasuje ręczne ustawienia.

Jeśli log jest potrzebny, dopisz go ręcznie w `/etc/dokploy/traefik/traefik.yml` od razu z ukrytą ścieżką, przed pierwszym restartem Traefika:

```yaml
accessLog:
  fields:
    names:
      RequestPath: drop
```

Sprawdzone lokalnie dla formatu domyślnego i `json`: zamiast ścieżki jest `-`. Traefik nie umie ukryć jednej ścieżki, więc znikają wszystkie. Po każdej zmianie Traefika (w pliku albo w panelu) sprawdź:

1. `curl -s https://<APP_DOMAIN>/kalendarz/ics/SPRAWDZENIEtokenuSPRAWDZENIEtokenu123456789.ics`
2. `docker logs dokploy-traefik 2>&1 | grep -c SPRAWDZENIE` daje `0`.
3. Jeśli w `accessLog` jest `filePath`: `sudo grep -c SPRAWDZENIE <plik>` też daje `0`.

Tokeny zapisane wcześniej w logu nie znikną same: usuń plik i utwórz w aplikacji nowe linki ICS.

### Build na serwerze zamiast w CI

Dokploy może sam budować obraz z repozytorium (w compose `build: { context: .., dockerfile: Dockerfile }` zamiast `image`). Koszt: `next build` z TypeScriptem zajmuje szacunkowo 1,5–2 GB RAM (nie mierzone na serwerze) i kilka minut CPU na każdym wdrożeniu, obok działającej aplikacji, a cache `pnpm` i Next zajmuje kolejne GB dysku. Obraz z GHCR jest prostszy i powtarzalny: ten sam obraz można wdrożyć ponownie albo wycofać.

### Co jest sprawdzone, a co nie

Lokalnie (Docker Desktop, Traefik v3.8 w konfiguracji jak w Dokploy z Isolated Deployments, bez certyfikatu Let's Encrypt):

- migracje na pustej bazie, przekierowanie HTTP → HTTPS, rejestracja, logowanie, zaproszenie przez Mailpit,
- healthcheck: awaria bazy przez 120 s daje `503` z `/zdrowie`, a strony i routing działają dalej; złe hasło `life_auth` też daje `503`,
- kanał ICS z limitem i `TRUST_PROXY`, import PDF w przeglądarce, odczyt porcji trwający 170 s, upload 15 MiB, access log bez ścieżek,
- zatrzymanie w trakcie żądania (opis wyżej), zmiana haseł ról według procedury,
- kopia skryptem do lokalnego S3 (także błąd wysyłki z lokalną rotacją), pobranie i odtworzenie na pustej bazie z testem odbiorczym.
- w każdym pull requeście na nowo ([próba wdrożenia](rozwoj.md#próba-wdrożenia)): ten stos z HTTPS, pierwsze konto z maila przez pocztę z obowiązkowym szyfrowaniem, awaria bazy, szyfrowana kopia do S3 z rotacją i błędnym kluczem, a potem odtworzenie na pustym serwerze (hasło, dane i link ICS działają),
- PWA z obrazu produkcyjnego: manifest (`application/manifest+json`) i ikony 192, 512 i maskable 512 bez logowania, `apple-touch-icon`, a Chromium nie zgłasza błędów instalowalności (`Page.getInstallabilityErrors` puste).

Tylko na prawdziwym serwerze: certyfikat Let's Encrypt, interfejs Dokploy (domena w zakładce Domains, Isolated Deployments, Registry), adresy klientów IPv4/IPv6 widziane przez Traefika, wysyłka przez prawdziwy SMTP, R2 i monitor heartbeat. Instalacja aplikacji i „Udostępnij → Life OS” na telefonie (PWA wymaga HTTPS; opis w [kuchnia.md](kuchnia.md)).
