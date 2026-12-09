# Format importu jadłospisu (`life-os/jadlospis`, wersja 1)

[← Przepisy i Jadłospis](kuchnia.md#import-z-pliku)

Life OS przyjmuje tydzień posiłków (albo dwa) jako plik JSON. Domownik otwiera **Jadłospis → Importuj** (`/jadlospis/import`), wgrywa plik albo wkleja jego treść, sprawdza podgląd i zatwierdza. Nic nie zapisuje się przed zatwierdzeniem.

Ten dokument opisuje format i podaje gotowe polecenie dla piątkowego zadania w ChatGPT.

## Przykład

Ten sam plik leży w repozytorium jako `tests/fixtures/jadlospis-przyklad.json`.

```json
{
  "format": "life-os/jadlospis",
  "version": 1,
  "days": [
    {
      "date": "2026-12-14",
      "meals": [
        { "slot": "sniadanie", "recipe": "Owsianka z jabłkiem" },
        { "slot": "obiad", "recipe": "Zupa krem z dyni", "servings": 2 },
        { "slot": "obiad", "title": "Grzanki z serem", "note": "Upiecz razem z dynią" }
      ]
    },
    {
      "date": "2026-12-15",
      "meals": [
        { "slot": "obiad", "recipe": "Pieczony łosoś" },
        { "slot": "kolacja", "title": "Sałatka z roszponką i kozim serem" }
      ]
    },
    {
      "date": "2026-12-16",
      "meals": [
        { "slot": "obiad", "recipe": "Makaron z pieczarkami" },
        { "slot": "przekaska", "title": "Mandarynki i orzechy" }
      ]
    },
    {
      "date": "2026-12-17",
      "meals": [
        { "slot": "obiad", "recipe": "Zupa krem z dyni", "note": "Porcja z poniedziałku" }
      ]
    },
    { "date": "2026-12-18", "meals": [] },
    {
      "date": "2026-12-19",
      "meals": [
        { "slot": "sniadanie", "recipe": "Owsianka z jabłkiem", "servings": 3 }
      ]
    },
    {
      "date": "2026-12-20",
      "meals": [
        { "slot": "kolacja", "title": "Kanapki z hummusem i ogórkiem" }
      ]
    }
  ],
  "recipes": [
    {
      "title": "Zupa krem z dyni",
      "servings": 4,
      "prepMinutes": 45,
      "ingredients": [
        "1 kg dyni",
        "1 cebula, posiekana",
        { "name": "bulion warzywny", "quantity": 0.6, "unit": "l" },
        { "name": "gałka muszkatołowa", "note": "do smaku" }
      ],
      "instructions": "Upiecz dynię i cebulę przez 30 minut w 200°C.\nZblenduj z gorącym bulionem, dopraw gałką."
    },
    {
      "title": "Owsianka z jabłkiem",
      "servings": 2,
      "prepMinutes": 15,
      "ingredients": [
        { "name": "płatki owsiane", "quantity": 100, "unit": "g" },
        "300 ml mleka",
        "1 jabłko, starte",
        "szczypta cynamonu"
      ],
      "instructions": "Ugotuj płatki na mleku. Dodaj jabłko i cynamon pod koniec gotowania."
    },
    {
      "title": "Pieczony łosoś",
      "servings": 2,
      "prepMinutes": 25,
      "ingredients": [
        "300 g filetu z łososia",
        { "name": "cytryna", "quantity": 0.5, "unit": "szt" },
        { "name": "koperek" }
      ],
      "instructions": "Skrop łososia sokiem z cytryny. Piecz około 15 minut w 190°C i posyp koperkiem."
    },
    {
      "title": "Makaron z pieczarkami",
      "servings": 3,
      "ingredients": [
        "250 g makaronu",
        { "name": "pieczarki", "quantity": 400, "unit": "g", "note": "w plasterkach" },
        "2 łyżki oliwy",
        { "name": "natka pietruszki" }
      ],
      "instructions": "Ugotuj makaron al dente. Podsmaż pieczarki na oliwie, wymieszaj z makaronem i posyp natką."
    }
  ]
}
```

## Struktura

Plik to jeden obiekt JSON:

| Pole | Wymagane | Opis |
| --- | --- | --- |
| `format` | tak | Zawsze `"life-os/jadlospis"`. |
| `version` | tak | Zawsze `1`. |
| `days` | tak | Lista od 1 do 14 dni. |
| `recipes` | nie | Lista do 40 przepisów, z których korzystają dania. Domyślnie pusta. |

Nieznane pola (na każdym poziomie) są pomijane, więc zadanie może dopisać własne, np. `"shoppingList"`.

### Dzień (`days[]`)

| Pole | Wymagane | Opis |
| --- | --- | --- |
| `date` | tak | Data `RRRR-MM-DD` (lata 2000–2100). Każda data najwyżej raz w pliku. Dni mogą obejmować dwa tygodnie. |
| `meals` | tak | Lista do 12 dań tego dnia. Może być pusta (`[]`). |

### Danie (`days[].meals[]`)

| Pole | Wymagane | Opis |
| --- | --- | --- |
| `slot` | tak | Posiłek: `sniadanie`, `obiad`, `kolacja` albo `przekaska` (bez polskich znaków). Kilka dań może mieć ten sam posiłek; zachowują kolejność z pliku. |
| `recipe` | jedno z dwóch | Tytuł przepisu (1–120 znaków). |
| `title` | jedno z dwóch | Nazwa dania bez przepisu, np. `"Pizza na mieście"` (1–120 znaków). |
| `servings` | nie | Porcje, liczba całkowita 1–50. Domyślnie porcje przepisu, a dla dania bez przepisu 2. |
| `note` | nie | Krótka notatka, do 200 znaków. |

Danie ma **dokładnie jedno** z pól `recipe` i `title`.

`recipe` wskazuje przepis z listy `recipes` w pliku albo przepis, który gospodarstwo ma już w książce przepisów. Tytuły porównuje się bez względu na wielkość liter, polskie znaki i nadmiarowe spacje („zupa krem z DYNI” = „Zupa krem z dyni”). Jeśli przepis z pliku ma tę samą nazwę co przepis w książce, Life OS użyje istniejącego i nie utworzy duplikatu. Tytuł, którego nie ma ani w pliku, ani w książce, jest błędem.

### Przepis (`recipes[]`)

| Pole | Wymagane | Opis |
| --- | --- | --- |
| `title` | tak | Tytuł, 1–120 znaków. Nie może się powtarzać w pliku. |
| `servings` | tak | Porcje, na które podano składniki: liczba całkowita 1–50. |
| `prepMinutes` | nie | Czas przygotowania w minutach, 1–1440. |
| `ingredients` | tak | Lista do 60 składników (może być pusta). |
| `instructions` | nie | Kroki przygotowania, każdy w osobnej linii (`\n`). Do 20 000 znaków. |
| `sourceUrl` | nie | Adres `http://` lub `https://` do 2000 znaków. |

Składnik to **wiersz tekstu** albo **obiekt**:

- Wiersz jak w przepisie: `"200 g mąki"`, `"2 łyżki oliwy"`, `"1 cebula, posiekana"`, `"szczypta cynamonu"`, `"sól do smaku"`. Life OS rozpoznaje ilość, jednostkę, nazwę i uwagę po przecinku, tak samo jak przy wklejaniu składników w edytorze przepisu.
- Obiekt: `{ "name": "pieczarki", "quantity": 400, "unit": "g", "note": "w plasterkach" }`. Wymagane jest tylko `name` (1–120 znaków). `quantity` to liczba dodatnia (do trzech miejsc po przecinku, kropka dziesiętna). `unit` to jedna z: `szt`, `g`, `kg`, `ml`, `l`, `lyzka`, `lyzeczka`, `szklanka`, `opak`, `szczypta`.

Ilości dotyczą liczby porcji przepisu (`servings`). Jadłospis przelicza je na porcje dania, gdy tydzień trafia na listę zakupów.

## Limity

- Plik do 256 KB, kodowanie UTF-8 (znacznik BOM jest dopuszczalny).
- 1–14 dni, do 12 dań dziennie, do 40 przepisów, do 60 składników w przepisie.
- Cały plik jest sprawdzany przed podglądem. Błędy są wypisane po polsku razem z miejscem, np. `Dzień 2026-12-15, posiłek 2 (slot): Dozwolone wartości to sniadanie, obiad, kolacja i przekaska.` albo `Przepis 3, składnik 2 (unit): …`.

## Co dzieje się przy imporcie

- **Podgląd** pokazuje dni z daniami i znacznikami „nowy przepis”, „z książki przepisów” i „bez przepisu”.
- **Nowe przepisy** są domyślnie zaznaczone i trafiają do książki przepisów gospodarstwa. Dania z odznaczonego przepisu zapisują się jako same nazwy (bez składników).
- **Dni z daniami**: gdy w importowanych dniach są już zaplanowane dania, domownik wybiera „Dopisz do istniejących dań” (domyślnie; nowe dania trafiają na koniec posiłku) albo „Zastąp dania w tych dniach” (usuwa wszystkie dotychczasowe dania tylko z dni, które są w pliku).
- **Zatwierdzenie** zapisuje wszystko albo nic. Ten sam podgląd można zatwierdzić tylko raz: powtórne wysłanie (np. podwójne kliknięcie albo odświeżenie strony) kończy się komunikatem „Ten import był już zapisany.” bez dublowania dań.

## Polecenie dla zadania w ChatGPT

Dopisz ten blok na końcu piątkowego zadania, które przygotowuje jadłospis. Odpowiedź z kodem JSON można skopiować i wkleić w Life OS w pole „Wklej JSON” albo zapisać jako plik `.json` i wgrać.

````text
Na końcu odpowiedzi zwróć blok JSON w formacie life-os/jadlospis v1 z jadłospisem na następny tydzień, od poniedziałku do niedzieli.

Zasady:
- Zwróć jeden blok kodu ```json zawierający wyłącznie poprawny JSON: bez komentarzy, bez przecinków na końcu list, bez tekstu przed ani po obiekcie w bloku.
- Struktura:
  {
    "format": "life-os/jadlospis",
    "version": 1,
    "days": [
      { "date": "RRRR-MM-DD", "meals": [
        { "slot": "obiad", "recipe": "Tytuł przepisu z listy recipes", "servings": 4, "note": "opcjonalna notatka" },
        { "slot": "kolacja", "title": "Danie bez przepisu", "servings": 2 }
      ] }
    ],
    "recipes": [
      { "title": "Tytuł przepisu", "servings": 4, "prepMinutes": 45,
        "ingredients": ["200 g mąki", "2 łyżki oliwy", "1 cebula, posiekana", "sól do smaku"],
        "instructions": "Krok 1\nKrok 2", "sourceUrl": "https://…" }
    ]
  }
- "days": 7 dni, daty kolejnych dni od najbliższego poniedziałku do niedzieli, w formacie RRRR-MM-DD, każda data raz.
- "slot" to dokładnie jedna z wartości: "sniadanie", "obiad", "kolacja", "przekaska" (bez polskich znaków). Kilka dań w tym samym posiłku jest dozwolonych.
- Każde danie ma albo "recipe" (tytuł przepisu z listy "recipes", identyczny co do litery), albo "title" (danie bez przepisu, np. resztki lub jedzenie na mieście), nigdy oba.
- "servings" to liczba całkowita od 1 do 50; pomiń ją, jeśli porcje są takie jak w przepisie. "note" ma najwyżej 200 znaków.
- Każdy przepis użyty w "recipe" ma pełny wpis w "recipes": tytuł (do 120 znaków, bez powtórzeń), "servings" (na ile porcji podane są składniki), "ingredients" i "instructions".
- Składniki zapisuj jako osobne krótkie wiersze tekstu w formie "ilość jednostka nazwa, uwaga", np. "200 g mąki", "0,5 l bulionu", "2 łyżki oliwy", "1 łyżeczka kminu", "1 szklanka ryżu", "3 jajka", "szczypta soli", "natka pietruszki". Używaj jednostek: g, kg, ml, l, szt, łyżka, łyżeczka, szklanka, opak., szczypta. Najwyżej 60 składników na przepis.
- "instructions": kroki przygotowania, każdy w osobnej linii (\n).
- Najwyżej 40 przepisów i 12 dań dziennie. Cały JSON ma mniej niż 256 KB.
- Dane w JSON muszą zgadzać się z jadłospisem opisanym wyżej w odpowiedzi.
````
