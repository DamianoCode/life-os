# Format eksportu danych (`life-os/eksport`, wersja 1)

[← Gospodarstwo i konto](gospodarstwo-i-konto.md#twoje-konto)

„Pobierz moje dane” na ekranie `/konto` zapisuje jeden plik `life-os-eksport-RRRR-MM-DD.json` (UTF-8). Life OS nie potrafi go jeszcze zaimportować.

## Przykład (skrócony)

```json
{
  "format": "life-os/eksport",
  "version": 1,
  "exportedAt": "2026-12-28T09:20:00.000Z",
  "account": { "name": "Iga", "email": "iga@example.test" },
  "private": { "tasks": [], "events": [], "weekReviews": [] },
  "households": [
    {
      "name": "Dom pod lasem",
      "members": [{ "name": "Iga", "me": true }, { "name": "Olek", "me": false }],
      "tasks": [], "events": [], "recipes": [], "mealPlan": [], "cookedMeals": [], "shoppingList": [], "pantry": [], "weekReviews": [],
      "prices": { "products": [], "shopNames": [], "receipts": [] },
      "budget": {
        "currency": "PLN",
        "plans": [], "expenses": [], "goals": [],
        "pool": { "balanceMinor": "150000", "reservedMinor": "20000", "contributions": [{ "month": "2026-12", "amountMinor": "150000" }] }
      }
    }
  ]
}
```

## Zasady

- **Wersja.** `version` rośnie, gdy zmiana psuje czytanie pliku. Nowe pola mogą dojść bez zmiany wersji, więc nieznane pola pomijaj.
- **Kwoty** (`…Minor`) to napisy z liczbą groszy, np. `"1234"` to 12,34 zł. Liczba w JSON traci dokładność powyżej 2^53.
- **Ilości** (`quantity`) to liczby, najwyżej trzy miejsca po przecinku.
- **Dni** mają postać `RRRR-MM-DD`, miesiące `RRRR-MM`, godziny wydarzeń i zadań `GG:MM` (czas lokalny), a chwile (`…At`) ISO 8601 w UTC.
- **`id`** łączy wpisy w obrębie pliku: `recipeId` wskazuje przepis, `expenseId` wydatek.
- Brak wartości to `null`.

## Pola

`private.tasks` i `tasks` gospodarstwa: `id`, `title`, `status` (`TODO`, `IN_PROGRESS`, `DONE`), `plannedFor`, `plannedTime` (tylko z dniem), `reminderMinutes` (minuty przed godziną; `0` o czasie, `-1` bez przypomnienia, `null` domyślnie: o czasie), `note` (zwykły tekst z podziałem na linie), `steps` (podpunkty w kolejności: `title`, `done`), `completedAt`, `createdAt`, `updatedAt`. Zadania gospodarstwa mają też `assignee` (imię). Zadania powtarzane mają do tego (w zwykłych `null`):

- `seriesId`: wspólny identyfikator wykonań jednego powtarzania,
- `seriesDay`: dzień z reguły (`plannedFor` jest inny, gdy przesunięto tylko ten jeden raz); `null` przy `completion`,
- `repeat`: reguła z polem `mode`. `calendar` ma `startDay` (od niego liczy się reguła) i pola jak `repeat` wydarzeń. `completion` ma `frequency` (`daily`, `weekly`, `monthly`) i `interval`: tyle dni, tygodni albo miesięcy po wykonaniu. To bieżąca reguła, także przy wcześniejszych wykonaniach,
- `turns` (tylko w gospodarstwie): imiona obecnych domowników, którzy robią zadanie na zmianę, w zapisanej kolejności. Kolej ma `assignee` otwartego zadania. `null` bez „na zmianę”.

`private.events` i `events`: `id`, `day`, `startTime`, `endTime`, `reminderMinutes` (jak w zadaniach, domyślnie 15), `title`, `location`, `note`, `createdAt`, `updatedAt` oraz:

- `repeat`: `null` albo reguła: `frequency` (`daily`, `weekly`, `monthly`, `yearly`), `interval`, `weekdays` (1 = poniedziałek, 7 = niedziela), `monthlyMode` (`day`, `weekday`, `last_weekday`), `until`, `count`,
- `exceptions`: wystąpienia zmienione osobno. `occurrenceDay` to dzień z reguły. `cancelled: true` oznacza usunięte, w innym razie są pełne pola wystąpienia.

| Część gospodarstwa | Pola |
| --- | --- |
| `recipes` | `id`, `title`, `servings`, `prepMinutes`, `instructions`, `sourceUrl`, `sourceBook`, `sourcePage`, `sourcePageInFile`, `createdAt`, `updatedAt`, `photo` (opis niżej), `ingredients` (w kolejności: `quantity`, `unit`, `name`, `shoppingName`, `note`, `usuallyAtHome`) |
| `mealPlan` | `id`, `day`, `slot` (jak w [imporcie jadłospisu](jadlospis-format.md)), `position`, `recipeId`, `title`, `servings`, `note`, `addedToListAt` |
| `cookedMeals` | ugotowane dania od najstarszego: `id`, `recipeId` i `mealPlanEntryId` (`null`, gdy przepis albo danie usunięto), `title`, `servings`, `cookedAt`, `cookedBy`, `undoneAt` i `undoneBy` (cofnięcie albo `null`; imię byłego domownika to `null`) oraz `taken`, czyli co zeszło z której partii: `name`, `quantity`, `unit`, `packageQuantity`, `packageUnit`, `location`, `expiresOn` |
| `shoppingList` | `id`, `name`, `quantity`, `unit`, `aisle`, `checked`, `checkedAt`, `transferredAt`, `boughtQuantity`, `boughtUnit`, `recipeId`, `expenseId`, `createdAt` |
| `pantry` | `id`, `name`, `quantity`, `unit`, `packageQuantity` i `packageUnit` (ile mieści jedno opakowanie, np. 500 i `g`; oba albo `null`), `location`, `expiresOn`, `createdAt`, `updatedAt` |

`photo` przepisu to `null` albo obiekt: `mediaType` (zawsze `image/jpeg`), `width`, `height` (piksele) i `base64` (cały plik zdjęcia). Miniatur w pliku nie ma. Dom z wieloma zdjęciami ma duży plik: przy 200 MB zdjęć ok. 250 MB.

`prices` (ceny z paragonów, w złotych):

- `products`: `id`, `name` i `names` (wszystkie nazwy połączone w ten produkt),
- `shopNames`: poprawki nazw sklepów: `from` (rozpoznana nazwa małymi literami, bez polskich znaków) i `name`,
- `receipts`: paragony od najstarszego: `expenseId` (wydatek), `date` (dzień wydatku), `seller` (sprzedawca z paragonu), `shop` (sklep pokazywany w aplikacji) i `lines`: `productId`, `receiptName` (nazwa z paragonu), `quantity`, `unit`, `amountMinor` (zapłacono za całą linię, po rabacie na produkt). Są tu też paragony anulowanych wydatków, których aplikacja nie liczy: poznasz je po `cancellation` w `adjustments` wydatku.

`private.weekReviews` i `weekReviews` gospodarstwa to historia [przeglądów tygodnia](przeglad-tygodnia.md) od najstarszego: `week` (poniedziałek), `startedAt`, `finishedAt` i `finishedBy` (`null`, gdy niezakończony) oraz `steps`: `step` (`miniony`, `tydzien`, `jadlospis`, `zakupy`, `podsumowanie`), `status` (`done`, `skipped`), `at`, `by`. Imię byłego domownika to `null`.

`budget`:

- `plans`: plan miesiąca (`month`) z `limits` (`category`, `amountMinor`) i planowanymi wpłatami `contributions` (`name`, `amountMinor`),
- `expenses`: `id`, `date`, `title`, `category` (`housing`, `bills`, `food`, `transport`, `other`), `amountMinor` (kwota zakupu, przed zwrotami), `paidFrom` (`member`, `pool`, `goal`), `payerName`, `goal` (nazwa celu) i `adjustments` (`kind`: `refund` albo `cancellation`, `date`, `amountMinor`, `reason`),
- `pool`: saldo `balanceMinor`, w tym odłożone na cele `reservedMinor`, suma wpłat w miesiącu `contributions` i pojedyncze wpłaty `contributionEntries` od najstarszej (`date`, `amountMinor`, `name`). Były domownik ma imię zapisane ostatnio w tym gospodarstwie (w planie miesiąca albo przy wydatku), a gdy takiego nie ma, `null`,
- `goals`: `id`, `title`, `targetMinor`, `reservedMinor`, `plans` (`month`, `amountMinor`) i `history` od najstarszego wpisu: `kind` (`reserve` odłożenie, `release` zwolnienie, `purchase` zakup z celu), `amountMinor` ze znakiem (ujemna zmniejsza odłożoną kwotę), `expenseId` (tylko przy zakupie) i `recordedAt`,
- `bills`: stałe opłaty. `id`, `name`, `category`, `paidFrom` (`member`, `pool`: kto zwykle płaci), `payerName` (`null` przy puli i byłym domowniku), `note`, `createdOn` (wcześniejszych terminów nie ma), `lastDay` oraz:
  - `versions`: kwota i termin od miesiąca `fromMonth` do następnej wersji. `firstMonth` to miesiąc pierwszego terminu tej wersji, `intervalMonths` odstęp w miesiącach, `dueDay` dzień (1–31, w krótszym miesiącu ostatni dzień), `amountMinor` kwota, `variable: true` oznacza szacunek,
  - `terms`: terminy zapłacone i pominięte. `month` rozpoznaje termin, `dueOn` to jego dzień, `status` (`paid`, `skipped`), `expenseId` wskazuje wydatek. Niezapłacone terminy wynikają z `versions`.

## Czego nie ma w pliku

- Haseł, tokenów, listy urządzeń i linku do kalendarza (ICS).
- Prywatnych zadań i wydarzeń domowników, ich adresów e-mail i identyfikatorów. Domownik jest tylko imieniem.
- Danych gospodarstw, do których już nie należysz.
- Miesięcznych sum wpłat do puli sprzed 2000 roku (pojedyncze wpłaty są wszystkie) i planów celów spoza lat 2000–2100.
- Układu Pulpitu i technicznych śladów importów.
