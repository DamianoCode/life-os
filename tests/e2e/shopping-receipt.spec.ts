import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { syntheticPng } from "./synthetic-image";

// The fake provider (receipt-provider.mjs) answers receipts read in Zakupy by the size of the shrunk photo and matches
// their lines to the numbered list in the prompt by name. All receipts are made up:
// 3000×2100 → "Sklep Testowy", 23,45 zł: mleko, chleb, jajka from the list and a chocolate bar that is not on it,
// 3000×2400 → "Piekarnia Testowa", 7,50 zł: rolls ("bułki" on the list),
// 3000×2700 → an answer cut at the output limit; the total-only read gives "Market Długi", 456,78 zł.
const groceryReceipt = syntheticPng(3000, 2100);
const bakeryReceipt = syntheticPng(3000, 2400);
const longReceipt = syntheticPng(3000, 2700);

// Receipts are photographed on a phone.
test.use({ viewport: { width: 390, height: 844 } });

async function signUpWithHousehold(page: Page) {
  await page.goto("/logowanie");
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill("Iga testowa");
  await page.getByLabel("Adres e-mail").fill(`paragon-${randomUUID()}@example.test`);
  await page.getByLabel("Hasło").fill(randomUUID());
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Dom z paragonem");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  return new URL(page.url()).searchParams.get("dom") ?? "";
}

const listUrl = (householdId: string) => `/zakupy?dom=${encodeURIComponent(householdId)}`;
const expensesUrl = (householdId: string) => `/budzet?dom=${encodeURIComponent(householdId)}&widok=wydatki`;
const row = (page: Page, name: string) => page.locator(".shopping-row").filter({ has: page.locator(".shopping-row-name").getByText(name, { exact: true }) });
const sheet = (page: Page) => page.getByRole("form", { name: "Dodaj wydatek" });
const group = (page: Page, name: string) => sheet(page).getByRole("group", { name, exact: true });

async function add(page: Page, items: string[]) {
  const quickAdd = page.getByLabel("Dodaj do listy", { exact: true });
  for (const item of items) {
    await quickAdd.fill(item);
    await quickAdd.press("Enter");
    await expect(page.getByRole("button", { name: item, exact: true })).toBeVisible();
  }
}

async function tick(page: Page, items: string[]) {
  for (const item of items) {
    await page.getByRole("button", { name: item, exact: true }).click();
    await expect(page.getByRole("button", { name: item, exact: true })).toBeHidden();
  }
}

/** "Mam paragon" next to the list: picks the photo, which opens the sheet and reads it with its lines. */
async function haveReceipt(page: Page, buffer: Buffer) {
  // The button is rendered only after hydration, so it is there only with JavaScript.
  await expect(page.getByRole("button", { name: "Mam paragon" })).toBeVisible();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Mam paragon" }).click();
  await (await chooser).setFiles({ name: "paragon.png", mimeType: "image/png", buffer });
  await expect(sheet(page)).toBeVisible();
  await expect(sheet(page).getByLabel("Kwota w PLN")).toBeEnabled();
  return sheet(page);
}

test("paragon odhacza pozycje z listy, rozlicza odhaczone i dopisuje spoza listy jednym zapisem", async ({ page }) => {
  const householdId = await signUpWithHousehold(page);
  await page.goto(listUrl(householdId));
  await add(page, ["mleko", "chleb", "jajka", "masło"]);
  // Eggs were ticked off in the shop; the rest is still to buy.
  await tick(page, ["jajka"]);

  const form = await haveReceipt(page, groceryReceipt);
  await test.step("Arkusz pokazuje dopasowania w grupach, nic nie jest jeszcze zapisane", async () => {
    await expect(form.getByRole("heading", { name: "Z paragonu" })).toBeVisible();
    await expect(page.locator(".expense-dialog [aria-live]")).toHaveText(
      "Wypełniono pola z paragonu i dopasowano do listy 3 pozycje z 4. Sprawdź je przed zapisem.");
    await expect(form.getByLabel("Kwota w PLN")).toHaveValue("23,45");
    await expect(form.getByLabel("Opis wydatku")).toHaveValue("Sklep Testowy");
    const toTick = group(page, "Z listy, do odhaczenia");
    await expect(toTick.getByRole("checkbox", { name: /^mleko/ })).toBeChecked();
    await expect(toTick.getByRole("checkbox", { name: /^mleko/ })).toHaveAccessibleName(/na paragonie: MLEKO UHT3,2% 1L · 3,49\s*zł/);
    await expect(toTick.getByRole("checkbox", { name: /^chleb/ })).toBeChecked();
    await expect(group(page, "Już odhaczone, na paragonie").getByRole("checkbox", { name: /^jajka/ })).toBeChecked();
    const offList = group(page, "Spoza listy");
    await expect(offList.getByRole("checkbox", { name: /Dopisz: Baton czekoladowy/ })).not.toBeChecked();
    await expect(form.getByRole("group", { name: "Odhaczone, ale nie ma ich na paragonie" })).toHaveCount(0);
    // Masło was not on the receipt: offered for a manual match, unticked.
    await form.getByRole("button", { name: "Inne pozycje z listy (1)" }).click();
    await expect(form.getByRole("list", { name: "Inne pozycje z listy" }).getByRole("checkbox", { name: /^masło/ })).not.toBeChecked();

    // Nothing changed on the list yet.
    await page.keyboard.press("Escape");
    await expect(form).toBeHidden();
    await expect(page.getByRole("button", { name: "Mam paragon" })).toBeFocused();
    await expect(page.getByRole("button", { name: "mleko", exact: true })).toBeVisible();
    await page.getByRole("region", { name: "Kupione bez wydatku" }).locator("summary").click();
    await expect(form.getByRole("heading", { name: "Z paragonu" })).toBeVisible();
  });

  await test.step("Spoza listy: zaznaczony baton z poprawioną nazwą trafia na listę", async () => {
    await group(page, "Spoza listy").getByRole("checkbox", { name: /Dopisz: Baton czekoladowy/ }).check();
    const name = form.getByLabel("Nazwa na liście");
    await expect(name).toHaveValue("Baton czekoladowy");
    await name.fill("");
    await expect(form.getByText("Wpisz nazwę każdej zaznaczonej pozycji spoza listy.")).toBeVisible();
    await expect(form.getByRole("button", { name: "Zapisz wydatek" })).toBeDisabled();
    await name.fill("Baton");
    await form.getByRole("button", { name: "Zapisz wydatek" }).click();
    await expect(form.getByRole("status")).toHaveText("Zapisano wydatek i rozliczono 4 pozycje.");
    await form.getByRole("button", { name: "Zamknij", exact: true }).click();
  });

  await test.step("Lista: odhaczone i dopisane z wydatkiem, masło dalej do kupienia", async () => {
    await page.reload();
    await expect(page.getByRole("button", { name: "masło", exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Kupione bez wydatku" })).toHaveCount(0);
    await page.getByRole("heading", { name: "Kupione (4)" }).click();
    for (const name of ["mleko", "chleb", "jajka", "Baton"]) await expect(row(page, name)).toContainText(/Sklep Testowy · zakup 23,45\s*zł/);
    await page.goto(expensesUrl(householdId));
    await expect(page.locator(".expense-row").filter({ hasText: "Sklep Testowy" })).toContainText("23,45");
  });
});

test("paragon z drugiego sklepu: odhaczone gdzie indziej zostają bez tego wydatku", async ({ page }) => {
  const householdId = await signUpWithHousehold(page);
  await page.goto(listUrl(householdId));
  await add(page, ["mleko", "bułki"]);
  await tick(page, ["mleko", "bułki"]);

  const form = await haveReceipt(page, bakeryReceipt);
  await expect(group(page, "Już odhaczone, na paragonie").getByRole("checkbox", { name: /^bułki/ })).toBeChecked();
  const elsewhere = group(page, "Odhaczone, ale nie ma ich na paragonie");
  await expect(elsewhere).toContainText("Pewnie z innego sklepu.");
  await expect(elsewhere.getByRole("checkbox", { name: /^mleko/ })).not.toBeChecked();
  await expect(form.getByLabel("Opis wydatku")).toHaveValue("Piekarnia Testowa");
  await form.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(form.getByRole("status")).toHaveText("Zapisano wydatek i rozliczono 1 pozycję.");
  await form.getByRole("button", { name: "Zamknij", exact: true }).click();

  // Milk stays bought and waits for its own expense.
  await expect(page.getByRole("region", { name: "Kupione bez wydatku" })).toContainText("1 kupiona bez wydatku");
  await page.getByRole("heading", { name: "Kupione (2)" }).click();
  await expect(row(page, "bułki")).toContainText(/Piekarnia Testowa · zakup 7,50\s*zł/);
  await expect(row(page, "mleko")).not.toContainText("Piekarnia");
});

test("pozycja odhaczona przez kogoś w trakcie: zapis nic nie zapisuje, a arkusz pokazuje aktualną listę", async ({ page }) => {
  const householdId = await signUpWithHousehold(page);
  await page.goto(listUrl(householdId));
  await add(page, ["mleko", "chleb"]);
  const form = await haveReceipt(page, groceryReceipt);
  await expect(group(page, "Z listy, do odhaczenia").getByRole("checkbox")).toHaveCount(2);

  // Someone else (here: another tab) ticks the bread off in the shop while the sheet is open.
  const other = await page.context().newPage();
  await other.goto(listUrl(householdId));
  await other.getByRole("button", { name: "chleb", exact: true }).click();
  await expect(other.getByRole("heading", { name: "Kupione (1)" })).toBeVisible();
  await other.close();

  await form.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(form.getByRole("alert")).toHaveText(
    "Lista zmieniła się w międzyczasie: już odhaczone przez kogoś: „chleb”. Nic nie zapisano. Sprawdź zaznaczone pozycje i zapisz jeszcze raz.");
  // The groups follow the list as it is now: the bread is bought, still on the receipt; the typed amount stays.
  await expect(group(page, "Już odhaczone, na paragonie").getByRole("checkbox", { name: /^chleb/ })).toBeChecked();
  await expect(group(page, "Z listy, do odhaczenia").getByRole("checkbox")).toHaveCount(1);
  await expect(form.getByLabel("Kwota w PLN")).toHaveValue("23,45");
  await form.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(form.getByRole("status")).toHaveText("Zapisano wydatek i rozliczono 2 pozycje.");

  await page.goto(expensesUrl(householdId));
  await expect(page.locator(".expense-row").filter({ hasText: "Sklep Testowy" })).toHaveCount(1);
});

test("za długi paragon: czytelny komunikat i sama suma, jak w Budżecie", async ({ page }) => {
  const householdId = await signUpWithHousehold(page);
  await page.goto(listUrl(householdId));
  await add(page, ["mleko"]);
  await tick(page, ["mleko"]);
  const form = await haveReceipt(page, longReceipt);
  await expect(form.getByLabel("Kwota w PLN")).toHaveValue("456,78");
  await expect(form.getByLabel("Opis wydatku")).toHaveValue("Market Długi");
  await expect(form.getByText("Paragon ma za dużo pozycji (ponad 150), żeby dopasować je do listy. Odczytano tylko sumę, datę i sklep."))
    .toBeVisible();
  // Without lines the sheet stays as it was: bought items, all ticked.
  await expect(form.getByRole("heading", { name: "Wydatek za zakupy" })).toBeVisible();
  await expect(form.getByRole("checkbox", { name: "mleko" })).toBeChecked();
});

test("za długi paragon bez odhaczonych: szkic zostaje, a po odhaczeniu na liście można go zapisać", async ({ page }) => {
  const householdId = await signUpWithHousehold(page);
  await page.goto(listUrl(householdId));
  await add(page, ["mleko"]);
  const form = await haveReceipt(page, longReceipt);
  await expect(form.getByLabel("Kwota w PLN")).toHaveValue("456,78");
  await expect(form.getByText("Na liście nie ma kupionych bez wydatku. Odhacz kupione na liście i wróć do szkicu wydatku.")).toBeVisible();
  await expect(form.getByRole("button", { name: "Zapisz wydatek" })).toBeDisabled();
  await form.getByRole("button", { name: "Zamknij", exact: true }).click();

  await tick(page, ["mleko"]);
  await page.getByRole("region", { name: "Kupione bez wydatku" }).locator("summary").filter({ hasText: "Wróć do szkicu wydatku" }).click();
  await expect(form.getByLabel("Kwota w PLN")).toHaveValue("456,78");
  await expect(form.getByRole("checkbox", { name: "mleko" })).toBeChecked();
  await form.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(form.getByRole("status")).toHaveText("Zapisano wydatek i rozliczono 1 pozycję.");
});

test("„Ze zdjęcia” w arkuszu wydatku też dopasowuje pozycje paragonu", async ({ page }) => {
  const householdId = await signUpWithHousehold(page);
  await page.goto(listUrl(householdId));
  await add(page, ["mleko", "chleb"]);
  await tick(page, ["chleb"]);
  const opener = page.getByRole("region", { name: "Kupione bez wydatku" }).locator("summary").filter({ hasText: "Zapisz wydatek" });
  await expect(page.locator('form[aria-label="Dodaj wydatek"][data-ready="true"]')).toBeAttached();
  await opener.click();
  const form = sheet(page);
  await expect(form.getByLabel("Kwota w PLN")).toBeFocused();
  await expect(form.getByText("Wypełni kwotę i dopasuje pozycje do listy, nic nie zapisze.", { exact: false })).toBeVisible();
  const chooser = page.waitForEvent("filechooser");
  await form.getByRole("button", { name: "Ze zdjęcia" }).click();
  await (await chooser).setFiles({ name: "paragon.png", mimeType: "image/png", buffer: groceryReceipt });
  await expect(form.getByRole("heading", { name: "Z paragonu" })).toBeVisible();
  await expect(group(page, "Z listy, do odhaczenia").getByRole("checkbox", { name: /^mleko/ })).toBeChecked();
  await expect(group(page, "Już odhaczone, na paragonie").getByRole("checkbox", { name: /^chleb/ })).toBeChecked();
  await form.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(form.getByRole("status")).toHaveText("Zapisano wydatek i rozliczono 2 pozycje.");
});
