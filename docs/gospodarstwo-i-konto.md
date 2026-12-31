# Gospodarstwo i konto

[← README](../README.md)

## Najważniejsze

- Konto od razu daje przestrzeń prywatną: własne zadania i wydarzenia.
- Gospodarstwo to przestrzeń wspólna: zadania wspólne, budżet, przepisy, jadłospis, zakupy, zapasy i wspólne wydarzenia.
- Gospodarstwo zakłada administrator aplikacji i osoby, którym na to pozwolił. Pozostali dołączają z zaproszenia.
- Dostęp do gospodarstwa wynika z aktualnego członkostwa. Właściciel zarządza zaproszeniami i domownikami.

## Jak utworzyć gospodarstwo

1. Wybierz „Utwórz gospodarstwo” i wpisz nazwę.
2. Ustawienia otworzysz przez przełącznik → „Ustawienia gospodarstwa” (adres `/gospodarstwo`).

Przycisk widzą tylko osoby, które mogą zakładać gospodarstwa: administrator, osoby z jego [zaproszenia do aplikacji](#zaproszenie-do-aplikacji-administrator) i te, którym dał to prawo później. Konto z zaproszenia do czyjegoś gospodarstwa go nie ma. Bez prawa i bez gospodarstwa:

- strona `/gospodarstwo` mówi, jak dołączyć: poproś właściciela gospodarstwa o zaproszenie na adres swojego konta,
- prywatne zadania i kalendarz działają bez zmian,
- własne gospodarstwo założysz, gdy pozwoli na to administrator.

Jedna osoba może należeć do 20 gospodarstw. Potem nie założy kolejnego.

## Jak zaprosić domownika

1. Na `/gospodarstwo`, w sekcji „Zaproś domownika”, podaj adres e-mail drugiej osoby.
2. Druga osoba otwiera link z wiadomości. Lokalnie wiadomość jest w [Mailpit](http://localhost:8025). Do testu otwórz link w osobnym profilu przeglądarki albo w oknie prywatnym.
3. Druga osoba loguje się albo zakłada konto („Utwórz konto”). Konto z linku dostaje zaproszony adres. Bez linku z maila zaproszenia nie da się założyć konta ([wdrozenie.md](wdrozenie.md#pierwsze-konto)). „Utwórz konto” działa tylko z linku z najnowszego maila.
4. Wybiera „Dołącz do gospodarstwa”. Może to zrobić na innym urządzeniu niż rejestracja: wystarczy otworzyć link i się zalogować.

Jedna osoba może wysłać 20 zaproszeń na dobę, licząc ponowne wysłania.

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

### Kto może zakładać gospodarstwa

Na tym samym ekranie jest panel „Kto może zakładać gospodarstwa”.

- Osoba z Twojego zaproszenia do aplikacji ma to prawo od razu.
- Osobie, która ma już konto (np. z zaproszenia do czyjegoś gospodarstwa), dasz je, wpisując jej adres i wybierając „Pozwól zakładać gospodarstwa”.
- „Odbierz prawo” działa od razu i dotyczy tylko nowych gospodarstw. W tych, które osoba już ma, zostaje właścicielem i nadal może do nich zapraszać.

## Zarządzanie domownikami

- Właściciel może anulować oczekujące zaproszenie albo usunąć domownika.
- Usunięcie działa od następnego żądania tej osoby. Jej prywatne zadania i sesja zostają.
- Usunięcie anuluje też oczekujące zaproszenia do tego gospodarstwa wysłane na adres tej osoby.

## Twoje konto

Ekran `/konto` otwiera blok z Twoim imieniem na dole menu (na telefonie: „Więcej” na dolnym pasku). Działa też bez gospodarstwa.

- **Dane:** adres e-mail (tylko do odczytu) i zmiana imienia. Nowe imię widzą domownicy. Zapisane wcześniej wydatki i plany budżetu zachowują dawne imię.
- **Wygląd:** „Jak w systemie”, „Jasny” albo „Ciemny”. Zmienia się od razu i dotyczy tylko tego urządzenia, także przed zalogowaniem i bez sieci.
- **Hasło:** wybierz „Zmień hasło”, podaj obecne i dwa razy nowe (12–128 znaków). „Wyloguj pozostałe urządzenia” jest domyślnie włączone. Po zmianie dostajesz maila. Limit to 5 prób na kwadrans i 20 na dobę; udana zmiana też się liczy. Jeśli masz [link kalendarza](pulpit-i-kalendarz.md#subskrypcja-w-innym-kalendarzu), zmiana hasła go nie rusza. Możesz go wyłączyć od razu, zaznaczając „Wyłącz też link kalendarza”.
- **Urządzenia:** lista zalogowanych urządzeń: to i dwa ostatnio używane, resztę pokaże „Pokaż wszystkie”. „Wyloguj” kończy jedną sesję, „Wyloguj pozostałe” wszystkie oprócz tej. Przy nim też można wyłączyć link kalendarza, który działa bez logowania. Wylogowane urządzenie traci dostęp od następnego żądania.
- **Eksport danych:** jeden plik JSON z Twoimi prywatnymi zadaniami i wydarzeniami oraz wspólnymi danymi Twoich gospodarstw ([format pliku](eksport-format.md)). Do 10 pobrań na godzinę, jedno naraz. Plik nie jest zaszyfrowany.

Zgubiony telefon: wyloguj go na liście i zmień hasło. Jeśli ktoś mógł poznać link kalendarza, wyłącz też link.

O liście urządzeń warto wiedzieć:

- Nazwa pochodzi z tego, jak przedstawia się przeglądarka. iPad zwykle wygląda jak „Mac · Safari”, a Life OS z ekranu początkowego iPhone’a jak samo „iPhone”.
- Ostatnia aktywność zapisuje się najwyżej raz na dobę, dlatego lista podaje dzień, bez godziny.
- Przeglądarka z wyczyszczonymi danymi może zostać na liście, dopóki jej sesja nie wygaśnie (do 60 dni od ostatniej aktywności).

## Powiadomienia

Konto → „Powiadomienia”. Działają na Androidzie, na komputerze i na iPhonie z iOS 16.4 lub nowszym. Jeśli zobaczysz „wyłączone na tej instancji”, włącza je [administrator](wdrozenie.md#powiadomienia).

1. Otwórz Konto na urządzeniu, które ma dostawać powiadomienia. Na iPhonie najpierw dodaj Life OS do ekranu początkowego (Udostępnij → „Do ekranu początkowego”) i otwórz go z ikony.
2. Dotknij „Włącz na tym urządzeniu” i zgódź się w przeglądarce.
3. Dotknij „Wyślij próbne”.

Co przychodzi (każdy rodzaj można wyłączyć, ustawienia dotyczą całego konta):

- **Poranny skrót**, domyślnie o 7:30: zadania na dziś i zaległe, wydarzenia, opłaty na dziś i zaległe, jadłospis i terminy zapasów do 3 dni. Gdy nic nie ma, nie przychodzi.
- **Zadania z godziną**: o czasie. **Wydarzenia z godziną**: 15 minut wcześniej. Inny czas albo „Bez przypomnienia” wybierzesz w samym zadaniu i wydarzeniu.
- **Stałe opłaty**: dzień przed terminem o 18:00, bez kwot.
- **Zadania dla mnie**: gdy ktoś przypisze Ci zadanie albo przyjdzie Twoja kolej. O tym, co robisz sam, nie przychodzi nic.
- **Przegląd tygodnia**: raz w tygodniu, domyślnie w niedzielę o 18:00. Dzień i godzinę wybierasz sam. Nie przychodzi po zrobionym [przeglądzie](przeglad-tygodnia.md) ani po „Nie w tym tygodniu”.

Kto dostaje: prywatne tylko Ty. Wspólne zadanie z osobą dostaje ta osoba, a bez osoby wszyscy domownicy. Opłatę dostaje osoba, która zwykle płaci, a opłatę z puli wszyscy.

- **Cisza nocna** (domyślnie 22–7) wstrzymuje wszystko do rana, poza zadaniami i wydarzeniami z godziną.
- **„Zrobione”** w powiadomieniu o zadaniu kończy je bez otwierania aplikacji. Na iPhonie nie ma przycisku: dotknij powiadomienia.
- **Ukryj treść**: na zablokowanym ekranie widać samo „Masz przypomnienie”.
- Wylogowanie urządzenia, także zdalne, kończy na nim powiadomienia. Urządzenie, na którym nikt nie otworzył aplikacji przez 60 dni, wylogowuje się samo i też przestaje je dostawać.

## Nie pamiętam hasła

1. Na ekranie logowania wybierz „Nie pamiętam hasła” i podaj adres e-mail konta.
2. Otwórz link z wiadomości (lokalnie w [Mailpit](http://localhost:8025)). Jest ważny godzinę i działa raz.
3. Ustaw nowe hasło, co najmniej 12 znaków.
4. Zaloguj się ponownie.

Nowe hasło kończy wszystkie dotychczasowe sesje konta i wyłącza [link kalendarza](pulpit-i-kalendarz.md#subskrypcja-w-innym-kalendarzu), jeśli był: ktoś, kto przejął konto, mógł go utworzyć. Strona po zmianie i mail mówią wtedy, że kalendarz trzeba dodać od nowa.

Jeśli konto na twój adres założył ktoś inny (na przykład gdy rejestracja była kiedyś otwarta), reset hasła oddaje je tobie. Po pierwszym logowaniu sprawdź imię i listę gospodarstw: zostaje to, co zrobił poprzedni użytkownik konta.

Na jeden adres wychodzą najwyżej 3 takie wiadomości na kwadrans. Gdy nowa nie przychodzi, użyj linku z poprzedniej albo spróbuj później.

## Ile się zmieści

Limity są tak wysokie, że zwykły dom do nich nie dojdzie. Chronią serwer przed zapełnieniem. Gdy coś się nie zmieści, aplikacja mówi, co usunąć, i niczego nie zapisuje połowicznie.

| Co | Najwyżej |
| --- | --- |
| przepisy | 3000 na gospodarstwo, 200 składników w przepisie |
| zdjęcia przepisów | 200 MB na gospodarstwo, zwykle ponad 1000 zdjęć |
| zapisy importu książki | 20 na dobę na osobę |
| zadania razem z ukończonymi | 50 000 na listę |
| wydarzenia | 20 000 na osobę i tyle samo zmienionych terminów w powtarzanych |
| lista zakupów, zapasy | po 20 000 pozycji na gospodarstwo |
| jadłospis | 50 000 dań na gospodarstwo |
| budżet | 100 000 wydatków, wpłat i korekt na gospodarstwo |
| cele oszczędzania, stałe opłaty | po 300 na gospodarstwo |
| historia cen | 100 000 cen i 20 000 produktów na gospodarstwo |

## Poczta lokalnie

Mailpit przechwytuje całą pocztę aplikacji. Wiadomości nie trafiają na prawdziwe adresy, więc do testów możesz używać dowolnych adresów.
