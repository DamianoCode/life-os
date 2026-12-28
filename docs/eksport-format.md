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
  "private": { "tasks": [], "events": [] },
  "households": [
    {
      "name": "Dom pod lasem",
      "members": [{ "name": "Iga", "me": true }, { "name": "Olek", "me": false }],
      "tasks": [], "events": [], "recipes": [], "mealPlan": [], "shoppingList": [], "pantry": [],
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

`private.tasks` i `tasks` gospodarstwa: `id`, `title`, `status` (`TODO`, `IN_PROGRESS`, `DONE`), `plannedFor`, `plannedTime` (tylko z dniem), `note` (zwykły tekst z podziałem na linie), `steps` (podpunkty w kolejności: `title`, `done`), `completedAt`, `createdAt`, `updatedAt`. Zadania gospodarstwa mają też `assignee` (imię). Zadania powtarzane mają do tego (w zwykłych `null`):

- `seriesId`: wspólny identyfikator wykonań jednego powtarzania,
- `seriesDay`: dzień z reguły (`plannedFor` jest inny, gdy przesunięto tylko ten jeden raz); `null` przy `completion`,
- `repeat`: reguła z polem `mode`. `calendar` ma `startDay` (od niego liczy się reguła) i pola jak `repeat` wydarzeń. `completion` ma `frequency` (`daily`, `weekly`, `monthly`) i `interval`: tyle dni, tygodni albo miesięcy po wykonaniu. To bieżąca reguła, także przy wcześniejszych wykonaniach,
- `turns` (tylko w gospodarstwie): imiona obecnych domowników, którzy robią zadanie na zmianę, w zapisanej kolejności. Kolej ma `assignee` otwartego zadania. `null` bez „na zmianę”.

`private.events` i `events`: `id`, `day`, `startTime`, `endTime`, `title`, `location`, `note`, `createdAt`, `updatedAt` oraz:

- `repeat`: `null` albo reguła: `frequency` (`daily`, `weekly`, `monthly`, `yearly`), `interval`, `weekdays` (1 = poniedziałek, 7 = niedziela), `monthlyMode` (`day`, `weekday`, `last_weekday`), `until`, `count`,
- `exceptions`: wystąpienia zmienione osobno. `occurrenceDay` to dzień z reguły. `cancelled: true` oznacza usunięte, w innym razie są pełne pola wystąpienia.

| Część gospodarstwa | Pola |
| --- | --- |
| `recipes` | `id`, `title`, `servings`, `prepMinutes`, `instructions`, `sourceUrl`, `sourceBook`, `sourcePage`, `sourcePageInFile`, `createdAt`, `updatedAt`, `ingredients` (w kolejności: `quantity`, `unit`, `name`, `shoppingName`, `note`, `usuallyAtHome`) |
| `mealPlan` | `id`, `day`, `slot` (jak w [imporcie jadłospisu](jadlospis-format.md)), `position`, `recipeId`, `title`, `servings`, `note`, `addedToListAt` |
| `shoppingList` | `id`, `name`, `quantity`, `unit`, `aisle`, `checked`, `checkedAt`, `transferredAt`, `boughtQuantity`, `boughtUnit`, `recipeId`, `expenseId`, `createdAt` |
| `pantry` | `id`, `name`, `quantity`, `unit`, `location`, `expiresOn`, `createdAt`, `updatedAt` |

`budget`:

- `plans`: plan miesiąca (`month`) z `limits` (`category`, `amountMinor`) i planowanymi wpłatami `contributions` (`name`, `amountMinor`),
- `expenses`: `id`, `date`, `title`, `category` (`housing`, `bills`, `food`, `transport`, `other`), `amountMinor` (kwota zakupu, przed zwrotami), `paidFrom` (`member`, `pool`, `goal`), `payerName`, `goal` (nazwa celu) i `adjustments` (`kind`: `refund` albo `cancellation`, `date`, `amountMinor`, `reason`),
- `pool`: saldo `balanceMinor`, w tym odłożone na cele `reservedMinor`, i suma wpłat w miesiącu `contributions`,
- `goals`: `id`, `title`, `targetMinor`, `reservedMinor` i `plans` (`month`, `amountMinor`).

## Czego nie ma w pliku

- Haseł, tokenów, listy urządzeń i linku do kalendarza (ICS).
- Prywatnych zadań i wydarzeń domowników, ich adresów e-mail i identyfikatorów. Domownik jest tylko imieniem.
- Danych gospodarstw, do których już nie należysz.
- Pojedynczych wpłat do puli i historii rezerwacji na cele. Są sumy wpłat w miesiącach i obecne stany, jak na ekranie Budżetu.
- Wpłat do puli sprzed 2000 roku i planów celów spoza lat 2000–2100.
- Układu Pulpitu i technicznych śladów importów.
