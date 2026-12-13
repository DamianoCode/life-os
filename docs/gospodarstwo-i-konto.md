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
3. Druga osoba loguje się albo zakłada konto na zaproszony adres. Bez zaproszenia nie da się założyć konta (poza adresami pierwszego konta z `REGISTRATION_EMAILS`, [wdrozenie.md](wdrozenie.md#pierwsze-konto)); formularz z linku ma już wpisany zaproszony adres.
4. Wysyła link potwierdzający adres, odbiera go i otwiera w tej samej przeglądarce, w której jest zalogowana. W innej przeglądarce link nie potwierdzi adresu.
5. Wybiera „Dołącz do gospodarstwa”.

Terminy:

- Zaproszenie wygasa po 48 godzinach.
- Link potwierdzający adres wygasa po godzinie.
- Ponowne wysłanie na ten sam adres odświeża oczekujące zaproszenie.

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

## Poczta lokalnie

Mailpit przechwytuje całą pocztę aplikacji. Wiadomości nie trafiają na prawdziwe adresy, więc do testów możesz używać dowolnych adresów.
