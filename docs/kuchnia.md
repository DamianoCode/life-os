# Przepisy i Jadłospis

[← README](../README.md)

Oba moduły należą do gospodarstwa. Widzi je i zmienia każdy domownik. Bez gospodarstwa ekran zaprasza do jego utworzenia.

## Przepisy

Adres: `/przepisy`.

### Najważniejsze

- To wspólna książka kucharska gospodarstwa.
- Wyszukiwarka znajduje przepis po nazwie albo składniku. Nie zwraca uwagi na wielkość liter ani polskie znaki.
- Licznik porcji przelicza ilości od razu i niczego nie zapisuje (np. 200 g mąki na 4 porcje to 300 g na 6).

### Jak dodać przepis

1. Wybierz „Dodaj przepis”.
2. Wpisz nazwę, porcje, czas, źródło i przygotowanie (każda linia to jeden krok). Źródłem może być adres strony albo książka i numer strony.
3. Wklej listę składników, np. „200 g mąki”, „2 łyżki oliwy”, „sól do smaku”. Aplikacja rozpozna ilość, jednostkę, nazwę i uwagi.
4. Popraw, przesuń albo usuń wiersze i zapisz.

Bez JavaScriptu składniki wpisuje się w jedno pole, po jednym w linii. „Edytuj” otwiera ten sam formularz. „Usuń” trwale usuwa przepis po potwierdzeniu.

### Lista i strona przepisu

- Lista przepisów pokazuje porcje, czas i liczbę składników.
- Składniki oznaczone „zwykle w domu” są wyciszone.
- Link do źródła otwiera się w nowej karcie.
- Przepis z książki pokazuje „Tytuł książki, s. N”. Książkę i stronę można poprawić w „Edytuj” (tytuł do 200 znaków, strona 1–10 000).
- Import przepisów z e-booków PDF jest w przygotowaniu: serwer już odczytuje przepisy z tekstu książki, ekran importu dojdzie w kolejnej wersji (opis techniczny w [rozwoj.md](rozwoj.md#import-książek-kucharskich)).

### Składniki na listę zakupów

1. Na stronie przepisu wybierz „Dodaj do listy zakupów”.
2. Arkusz pokazuje składniki w ilościach dla porcji ustawionych na stronie. Liczbę porcji możesz tu zmienić.
3. Składniki „zwykle w domu” są odznaczone. Zaznacz to, czego potrzebujesz.
4. Nazwę na liście możesz zmienić, np. „dyni” na „dynia”. Zmiana zaznacza „zapamiętaj nazwę” i przy następnym razie przepis od razu podpowie tę nazwę. Sam przepis się nie zmienia.

### Co ugotować z tego, co mam

Adres: `/przepisy?widok=z-zapasow` (przełącznik „Wszystkie” / „Z tego, co mam” obok nagłówka).

Widok pokazuje przepisy gospodarstwa, które da się ugotować z tego, co jest w [Zapasach](zakupy-i-zapasy.md#zapasy). Bez AI i bez kluczy.

Karta przepisu mówi:

- „Masz w domu 5 z 7 składników”, z paskiem. To liczba składników, które są w zapasach, a nie sprawdzenie ilości,
- „Zużyje: mleko — jutro”, czyli produkty z zapasów po terminie albo z terminem w ciągu 7 dni, tymi samymi słowami i kolorami co w Zapasach,
- „Brakuje: śmietany, koperek” (nazwy tak, jak w przepisie) albo „Każdy składnik jest w domu.”.

Z karty otworzysz przepis albo wybierzesz „Dodaj braki do listy zakupów”. Otwiera się ten sam arkusz co na stronie przepisu, ale zaznaczone są w nim tylko braki. Arkusz ma swój adres (`&braki=…`), więc „Zamknij” i wynik dodania działają także bez JavaScriptu. Bez JavaScriptu wyboru w arkuszu nie da się zmienić: dodają się zaznaczone braki.

Kolejność:

1. Najpierw przepisy, które zużywają potrzebny produkt po terminie albo z najbliższym terminem.
2. Potem te, dla których w domu jest największa część składników.
3. Potem te z najmniejszą liczbą braków, a przy remisie alfabetycznie.

Widok pokazuje 20 najlepszych przepisów. „Pokaż więcej” dokłada kolejne 20 (`&ile=40`).

Przepis pojawia się tylko wtedy, gdy w domu jest co najmniej jeden jego potrzebny składnik.

Jak aplikacja porównuje składniki z zapasami:

- Liczy się nazwa zakupowa składnika (np. „dynia” zapamiętana dla „dyni”), a bez niej nazwa z przepisu.
- Nazwy porównuje bez względu na wielkość liter, spacje, polskie znaki i typowe odmiany: „200 g mąki” znajdzie „mąka”, „2 łyżki masła” znajdzie „masło”, „3 jajek” znajdzie „jajka”, „pół kilo ziemniaków” znajdzie „ziemniaki”. Służą do tego krótka lista nieregularnych form (np. „cukru”, „sera”, „soli”) i ucięcie jednej typowej końcówki. Słowa miary („pół kilo”, „ząbki”, „pęczek”) są pomijane. Krótkie, podobne nazwy zostają osobne: „ser” to nie „serek”, a „mąka” to nie „makaron”.
- Nazwy wielowyrazowe muszą się zgadzać w całości: „mleko kokosowe” to nie „mleko”, a „Mąka pszenna” nie pasuje do „mąki”. Gdy nazwa nie pasuje, popraw ją w „Dodaj do listy zakupów” na stronie przepisu i zaznacz „zapamiętaj nazwę”. Zapamiętana nazwa ma pierwszeństwo.
- Odmiana działa tylko przy porównaniu. Na kartach, w arkuszu i na liście zakupów nazwy zostają takie, jak w przepisie.
- Produkt „jest”, gdy suma jego partii jest większa od zera. Ilości i jednostek nie porównujemy: 2 łyżki masła pasują do masła 200 g, a 500 ml mleka do 1 l. Partie wyzerowane się nie liczą.
- Składniki „zwykle w domu” nie liczą się ani do składników, ani do braków. Gdy taki produkt jest w zapasach z bliskim terminem, karta pokaże go w „Zużyje”, ale nie przesuwa to przepisu wyżej i nie wystarcza, żeby przepis się pojawił.

Z Zapasów prowadzi tu link „Przepisy z tym produktem” przy produktach w „Termin się kończy”. Adres ma wtedy postać `?widok=z-zapasow&produkt=mleko`, a „Pokaż wszystkie” zdejmuje filtr. Widok działa bez JavaScriptu.

---

## Jadłospis

Adres: `/jadlospis`.

### Najważniejsze

- To plan posiłków gospodarstwa na tydzień: 7 dni po 4 posiłki (śniadanie, obiad, kolacja, przekąska).
- Danie pochodzi z przepisu albo ma tylko nazwę, np. „Pizza na mieście”. Ma własne porcje i notatkę.
- Przy jednoczesnych zmianach dwóch osób wygrywa ostatni zapis.

### Nawigacja

- Strzałki obok zakresu dat („7–13 grudnia 2026”) przechodzą o tydzień. Adres ma postać `?tydzien=2026-W50`.
- „Ten tydzień” wraca do bieżącego tygodnia.
- Dzisiejszy dzień jest wyróżniony (strefa `Europe/Warsaw`).

### Jak dodać danie

**Na szerokim ekranie (od ok. 1190 px):**

1. Znajdź przepis na liście obok tygodnia (wyszukiwarka po nazwie).
2. Przeciągnij go myszą na dzień i posiłek. Porcje startują od porcji przepisu.

**Na telefonie albo bez przeciągania:**

1. Wybierz „Dodaj” przy dniu albo „Dodaj danie” w nagłówku (na szerokim ekranie).
2. Wybierz przepis albo „Bez przepisu…” z własną nazwą.
3. Wybierz posiłek i porcje, zapisz.

Od ok. 1024 px tydzień jest siatką. Na telefonie dni stoją jeden pod drugim, a ekran otwiera się na dzisiejszym dniu.

### Przenoszenie i zmiany

- Zaplanowane danie przeciągniesz do innej komórki albo wyżej i niżej w tej samej.
- Przeciąganie działa z klawiatury (uchwyt „Przeciągnij: …” po fokusie, strzałki zmieniają komórkę, spacja upuszcza) i przytrzymaniem palca.
- Menu dania („⋯”) pozwala: przenieść danie, przesunąć wyżej lub niżej, zmienić porcje, dopisać notatkę, zmienić nazwę dania bez przepisu, otworzyć przepis i usunąć danie (z potwierdzeniem).
- Zmiany widać od razu. Gdy zapis się nie uda, plan wraca do poprzedniego stanu z komunikatem.
- Usunięty przepis zostawia w planie samą nazwę dania.

Otwarty ekran sam się odświeża, ale nie w trakcie przeciągania ani przy otwartym arkuszu.

### Tydzień na listę zakupów

1. Wybierz „Do listy zakupów” w nagłówku.
2. Arkusz zbiera składniki wszystkich dań z przepisów w pokazanym tygodniu:
   - ilości są przeliczone na porcje każdego dania i zsumowane po nazwie zakupowej („dyni” trafia do wiersza „dynia”),
   - różne jednostki zostają osobnymi wierszami,
   - pod nazwą widać, z których dań pochodzi wiersz.
3. Przy włączonym „Uwzględnij zapasy” (domyślnie) aplikacja odejmuje to, co jest w zapasach, np. „potrzeba 1000 g · w zapasach 500 g”.
4. Popraw ilości i jednostki, zaznacz wiersze i dodaj.

Składniki „zwykle w domu” i produkty, których w zapasach wystarczy, są odznaczone. Dodane pozycje scalają się z listą zakupów, a dania dostają znacznik „na liście”.

Dania już dodane są pomijane. Ponowne dodanie tego samego tygodnia (np. z drugiej, nieodświeżonej karty) jest odrzucane, chyba że zaznaczysz „Uwzględnij już dodane”. Bez JavaScriptu arkusz dodaje domyślny wybór.

Na Pulpicie można włączyć kartę „Dziś w jadłospisie”.

### Import z pliku

Format pliku, limity i gotowe polecenie dla ChatGPT opisuje [jadlospis-format.md](jadlospis-format.md).

1. Wybierz „Importuj” w nagłówku jadłospisu (adres `/jadlospis/import`).
2. Wgraj plik JSON w formacie `life-os/jadlospis` albo wklej jego treść.
3. Sprawdź podgląd. Każde danie ma znacznik „nowy przepis”, „z książki przepisów” albo „bez przepisu”.
4. Odznacz nowe przepisy, których nie chcesz w książce. Ich dania zapiszą się jako same nazwy.
5. Gdy w tych dniach są już dania, wybierz „Dopisz do istniejących dań” albo „Zastąp dania w tych dniach”, potem zatwierdź.

Ważne:

- Przepis z pliku łączy się z przepisem gospodarstwa o tej samej nazwie (bez względu na wielkość liter i polskie znaki).
- Błędy są opisane po polsku z miejscem w pliku, np. „Dzień 2026-12-15, posiłek 2 (slot): …”.
- Po zapisie widać „Zaimportowano N dań z tygodnia …”, odnośniki do tygodni i „Importuj kolejny plik”.
- Ponowne wysłanie tego samego zatwierdzenia nie dubluje dań.
- Import działa bez JavaScriptu.
