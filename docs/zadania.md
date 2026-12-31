# Zadania

[← README](../README.md)

Adres: `/zadania`.

## Najważniejsze

- Zadanie jest **prywatne** (widzisz je tylko Ty) albo **wspólne** (widzą je wszyscy aktywni domownicy).
- Każde konto ma jedną listę prywatną, a każde gospodarstwo jedną listę wspólną.
- Zadania układają się same według terminu.
- Zadanie może mieć [godzinę, notatkę i podpunkty](#godzina-notatka-i-podpunkty).
- Zadanie może się [powtarzać](#powtarzanie). Na liście jest wtedy zawsze jedno, najbliższe.

## Sekcje

Zadania są pogrupowane w sekcje „Zaległe”, „Dziś”, „Jutro”, „Ten tydzień”, „Później”, „Bez terminu” i „Ukończone”. „Dziś” liczy się w strefie `Europe/Warsaw`.

Filtry „Wszystkie”, „Prywatne” i „Wspólne” zawężają widok. Bez gospodarstwa widać tylko zadania prywatne.

„Ukończone” są zwinięte na dole. Pokazują 30 ostatnio ukończonych zadań, a „Pokaż starsze” dodaje kolejne 30 (także bez JavaScriptu). Liczba w nagłówku obejmuje wszystkie. Zadania do zrobienia widać zawsze wszystkie. Kalendarz pokazuje ukończone zadania przy ich dniu.

## Jak dodać zadanie

1. Wybierz „Dodaj zadanie”, a na telefonie „Dodaj” w dolnym pasku.
2. Wpisz nazwę i sprawdź „Prywatne” albo „Wspólne”. Resztę pól możesz pominąć.
3. Wybierz „Zapisz zadanie”.

W gospodarstwie nowe zadanie jest **domyślnie wspólne**. W widoku „Prywatne” i bez gospodarstwa jest prywatne. Ta sama zasada działa w panelu dnia Kalendarza i w [„Dodaj cokolwiek”](pulpit-i-kalendarz.md#dodaj-cokolwiek).

## Co można zrobić z zadaniem

1. **Zaplanować dzień.**
2. **Oznaczyć jako ukończone** albo przywrócić do zrobienia.
3. **Przełożyć** jednym dotknięciem: rozwiń wiersz i wybierz „Dziś”, „Jutro” albo „Wybierz dzień” (siedem kolejnych dni i pole na inną datę). Zapisuje się od razu, godzina zostaje. Zadanie, które się powtarza, przesuwa się tylko ten jeden raz. Gdy ktoś w międzyczasie zmienił dzień, jego zmiana zostaje, a Ty zobaczysz komunikat.
4. **Edytować**: „Edytuj zadanie” po rozwinięciu wiersza. Możesz zmienić tytuł, dzień, godzinę, notatkę, powtarzanie, a w zadaniu wspólnym także osobę.
5. **Powtarzać**: opis niżej.
6. **Usunąć**: „Usuń zadanie” i potwierdzenie. Usunięcia nie da się cofnąć.

## Godzina, notatka i podpunkty

W formularzu dodawania godzina stoi obok dnia, a notatka i podpunkty są zwinięte. Do szybkiego wpisu wystarczą nazwa i dzień.

- **Godzina** działa tylko z dniem. Zadania z godziną stoją w swoim dniu pierwsze, według godziny. Widać ją w wierszu, na Pulpicie i w Kalendarzu. Gdy godzina minie, zadanie nadal jest dzisiejsze, a godzina zmienia kolor. Usunięcie dnia usuwa też godzinę.
- **Przypomnienie** pojawia się po wpisaniu godziny. Domyślnie przychodzi o czasie; możesz wybrać od 5 minut do dnia wcześniej albo „Bez przypomnienia”. Przechodzi na następne razy. Trzeba mieć włączone [powiadomienia](gospodarstwo-i-konto.md#powiadomienia).
- **Notatka** ma do 2000 znaków i zachowuje podział na linie. Adresy `https://` są linkami i otwierają się w nowej karcie. HTML i Markdown nie działają: zobaczysz je jako zwykły tekst.
- **Podpunkty**: do 50, każdy do 160 znaków. W wierszu widać postęp, np. „2/5”.

Notatkę i podpunkty widać od razu po rozwinięciu wiersza:

1. **Dodaj**: wpisz podpunkt i naciśnij Enter. Możesz wkleić listę: każda linia to osobny podpunkt, a myślniki i kropki z początku linii znikają. Shift+Enter zaczyna nową linię.
2. **Odhacz**: dotknij podpunktu. Drugie dotknięcie cofa.
3. **„Zmień podpunkty”**: popraw nazwę, zmień kolejność strzałkami albo usuń podpunkt. Zapisuje się samo.

Odhaczenie wszystkich podpunktów nie kończy zadania. Podpunktów ukończonego zadania nie można zmieniać. Dwie osoby mogą odhaczać jednocześnie: nic się nie nadpisze.

Gdy ktoś zmieni notatkę, kiedy Ty edytujesz swoją, Twoja się nie zapisze. Zobaczysz jego wersję i swój tekst. Popraw go i zapisz jeszcze raz.

## Powtarzanie

W formularzu dodawania i edycji rozwiń „Powtarzanie” i wybierz rodzaj:

- **Według kalendarza**: np. co wtorek, co 2 tygodnie w pn i czw, co miesiąc 10., w ostatni piątek, co rok. Pola są takie jak w [wydarzeniach cyklicznych](pulpit-i-kalendarz.md#wydarzenia-cykliczne), razem z końcem: nigdy, do dnia albo po N razach. Domyślnie: co tydzień w dzień tygodnia zadania.
- **Po wykonaniu**: co 1–99 dni, tygodni albo miesięcy od dnia, w którym naprawdę ukończysz zadanie. Dobre do sprzątania i podlewania. Domyślnie: 14 dni. Miesiąc od 31 stycznia to ostatni dzień lutego.

Zadanie bez dnia zaczyna się dziś. Gdy wpisany dzień nie pasuje do reguły, zadanie zaczyna się w pierwszym pasującym dniu.

### Co się dzieje po ukończeniu

- Ukończone zadanie trafia do „Ukończonych”, a na liście pojawia się następne, z tą samą nazwą, godziną, notatką i osobą. Podpunkty też przechodzą, nieodhaczone. Ukończone zachowuje swój stan.
- Według kalendarza następny jest pierwszy dzień reguły po bieżącym terminie, ale nie wcześniejszy niż dziś. Pominięte terminy się nie zbierają. Liczą się jednak do „po N razach”.
- Ukończenie przed terminem przechodzi do kolejnego terminu po planowanym.
- Podwójne dotknięcie i dwie osoby naraz tworzą jedno następne zadanie.
- Osoba, która przestała być domownikiem, nie przechodzi na następne zadanie. Powstaje ono bez osoby.

### Cofnięcie, pominięcie, zmiana i usunięcie

- **Przywróć** zabiera następne zadanie z listy i przywraca ukończone. Jeśli ktoś następne już zmienił (także podpunkt), pominął albo ukończył, nic się nie zmienia i zobaczysz powód. Przywrócić można tylko ostatnie wykonanie.
- **Pomiń tym razem** przechodzi do następnego terminu bez zapisywania wykonania. „Po wykonaniu” liczy się wtedy od pominiętego dnia, a gdy zadanie było zaległe, od dziś. Podpunkty wracają nieodhaczone, a osoba zostaje ta sama.
- **Edycja**: nazwa, godzina, notatka, podpunkty, osoba i powtarzanie zmieniają się od tego razu na stałe. Zmiana samej daty przesuwa tylko ten jeden raz i nie psuje rytmu. Żeby przesunąć cały rytm (np. z 10. na 12. dzień miesiąca), wpisz datę i zaznacz „Licz od nowa od wpisanej wyżej daty”. „Po N razach” w edycji liczy się od bieżącego zadania.
- „Nie powtarzaj” robi z zadania zwykłe. Zwykłe zadanie też można zmienić w powtarzane.
- **Usunięcie** pyta: „Tylko to” (to samo co pominięcie) albo „Całe powtarzanie”. Ukończone zadania zostają w obu przypadkach, a po usunięciu całego powtarzania stają się zwykłymi.
- Gdy ktoś w międzyczasie zmieni powtarzanie albo ukończy zadanie, Twoja zmiana powtarzania nie zapisze się po cichu. Formularz poprosi o odświeżenie strony.

W wierszu widać ikonkę dwóch strzałek z opisem („co 2 tygodnie”, „14 dni po wykonaniu”). Po rozwinięciu widać pełną regułę i ostatnie wykonanie, a w zadaniu wspólnym także kto je zrobił (tylko obecny domownik). Dla zadań ukończonych przed wprowadzeniem powtarzania osoby nie zapisywano.

Kalendarz pokazuje przyszłe terminy zadań „według kalendarza” jako [zapowiedzi](pulpit-i-kalendarz.md#zapowiedzi-zadań).

## Przypisanie osoby

- Działa tylko w zadaniach wspólnych.
- Można przypisać tylko aktywnego domownika. Sprawdza to też baza danych.
- Gdy ktoś przestaje być domownikiem, jego przypisanie zostaje z dopiskiem „nie jest już domownikiem”. Możesz je zachować, zmienić albo usunąć.
- Ponowne przypisanie tej osoby wymaga, żeby znów była aktywnym domownikiem.

## Na zmianę

Wspólne zadanie, które się powtarza, może przechodzić między domownikami.

1. W polu „Osoba” wybierz „Na zmianę”.
2. Zaznacz co najmniej dwie osoby i ustaw kolejność strzałkami. Pierwsza ma kolej teraz.

- Ukończenie przekazuje zadanie następnej osobie po tej, na którą wypadała kolej. Nie ma znaczenia, kto kliknął.
- „Pomiń tym razem” zostawia tę samą osobę, a „Przywróć” oddaje kolej.
- W wierszu widać „Kolej: Olek”, a po rozwinięciu całą kolejność. W edycji pierwsza osoba ma dopisek „teraz”, a druga „następnie”.
- Kto przestał być domownikiem, wypada z kolejki. Jeśli miał kolej, przejmuje ją następna osoba. Gdy zostanie jedna osoba, zadanie jest zawsze jej, a gdy nikt, zostaje bez osoby. Gdy ktoś wróci do gospodarstwa, wraca też do kolejki, o ile nikt jej nie zmienił.
- Po wyłączeniu powtarzania zadanie zostaje przy osobie, która miała kolej.

Zadanie na konkretny dzień dodasz też z [panelu dnia w Kalendarzu](pulpit-i-kalendarz.md#panel-dnia).
