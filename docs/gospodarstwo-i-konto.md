# Gospodarstwo i konto

[← README](../README.md)

## Najważniejsze

- Konto od razu daje przestrzeń prywatną: własne zadania i wydarzenia.
- Gospodarstwo to przestrzeń wspólna: zadania wspólne, budżet, przepisy, jadłospis, zakupy, zapasy i wspólne wydarzenia.
- Dostęp do gospodarstwa wynika z aktualnego członkostwa. Właściciel zarządza zaproszeniami i domownikami.

## Jak utworzyć gospodarstwo

1. Wybierz „Utwórz gospodarstwo” i wpisz nazwę.
2. Ustawienia otworzysz przez przełącznik → „Ustawienia gospodarstwa” (adres `/gospodarstwo`).

## Jak zaprosić domownika

1. Na `/gospodarstwo`, w sekcji „Zaproś domownika”, podaj adres e-mail drugiej osoby.
2. Druga osoba otwiera link z wiadomości. Lokalnie wiadomość jest w [Mailpit](http://localhost:8025). Do testu otwórz link w osobnym profilu przeglądarki albo w oknie prywatnym.
3. Druga osoba loguje się albo zakłada konto („Utwórz konto”). Konto z linku dostaje zaproszony adres. Bez linku z maila zaproszenia nie da się założyć konta ([wdrozenie.md](wdrozenie.md#pierwsze-konto)). „Utwórz konto” działa tylko z linku z najnowszego maila.
4. Wybiera „Dołącz do gospodarstwa”. Może to zrobić na innym urządzeniu niż rejestracja: wystarczy otworzyć link i się zalogować.

Link z zaproszenia działa jak klucz: kto go ma, może założyć konto na zaproszony adres i dołączyć. Nie przekazuj go dalej. Jeśli mógł trafić do kogoś innego, wyślij zaproszenie ponownie na ten sam adres: stary link przestaje zakładać konto. Gdy zaproszenie wygaśnie albo zostanie anulowane, strona z linku prosi o nowe zaproszenie.

Terminy:

- Zaproszenie wygasa po 48 godzinach.
- Ponowne wysłanie na ten sam adres odświeża oczekujące zaproszenie.

## Zaproszenie do aplikacji (administrator)

Zaproszenie do gospodarstwa wpuszcza do wspólnej przestrzeni. Zaproszenie do aplikacji daje komuś osobne konto i własne gospodarstwo, bez dostępu do Twoich danych. Wysyła je tylko administrator instancji, czyli konto z adresem z `ADMIN_EMAILS` ([wdrozenie.md](wdrozenie.md#zapraszanie-do-aplikacji)).

1. Na `/gospodarstwo`, w panelu „Administracja”, wybierz „Zaproszenia do aplikacji”. Inne konta tego panelu nie widzą.
2. Podaj adres e-mail. Jeśli ma już konto, zobaczysz to od razu; wtedy zaproś tę osobę do gospodarstwa.
3. Zaproszona osoba otwiera link z maila, podaje imię i hasło, a potem tworzy własne gospodarstwo.

- Link jest ważny 7 dni i działa raz. Nie przekazuj go dalej: kto go ma, założy konto na zaproszony adres.
- „Wyślij ponownie” wysyła nowy link, a stary przestaje działać. „Anuluj” unieważnia wszystkie linki wysłane na ten adres.
- Najwyżej 20 prób wysłania w ciągu 24 godzin na administratora.
- Jeśli link otworzy przeglądarka zalogowana na inne konto, strona pokaże, kto jest zalogowany, i zaproponuje wylogowanie.

## Zarządzanie domownikami

- Właściciel może anulować oczekujące zaproszenie albo usunąć domownika.
- Usunięcie działa od następnego żądania tej osoby. Jej prywatne zadania i sesja zostają.
- Usunięcie anuluje też oczekujące zaproszenia do tego gospodarstwa wysłane na adres tej osoby.

## Nie pamiętam hasła

1. Na ekranie logowania wybierz „Nie pamiętam hasła” i podaj adres e-mail konta.
2. Otwórz link z wiadomości (lokalnie w [Mailpit](http://localhost:8025)). Jest ważny godzinę i działa raz.
3. Ustaw nowe hasło, co najmniej 12 znaków.
4. Zaloguj się ponownie.

Nowe hasło kończy wszystkie dotychczasowe sesje konta.

Jeśli konto na twój adres założył ktoś inny (na przykład gdy rejestracja była kiedyś otwarta), reset hasła oddaje je tobie. Po pierwszym logowaniu sprawdź imię i listę gospodarstw: zostaje to, co zrobił poprzedni użytkownik konta.

## Poczta lokalnie

Mailpit przechwytuje całą pocztę aplikacji. Wiadomości nie trafiają na prawdziwe adresy, więc do testów możesz używać dowolnych adresów.
