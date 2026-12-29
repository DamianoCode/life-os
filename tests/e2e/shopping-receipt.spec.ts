import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "./test";
import { syntheticPng } from "./synthetic-image";
import { allSent } from "./shopping-list";

// The fake provider (receipt-provider.mjs) answers receipts read in Zakupy by the size of the shrunk photo and matches
// their lines to the numbered list in the prompt by name. All receipts are made up:
// 3000×2100 → "Sklep Testowy", 23,45 zł: mleko, chleb, jajka from the list and a chocolate bar that is not on it,
// 3000×2400 → "Piekarnia Testowa", 7,50 zł: rolls ("bułki" on the list),
// 3000×2700 → an answer cut at the output limit; the total-only read gives "Market Długi", 456,78 zł,
// 3000×2850 → "Mleczarnia Testowa", 19,87 zł: 2 szt. of milk, 0,535 kg of cheese and 1,235 kg of bananas not on the list.
const groceryReceipt = syntheticPng(3000, 2100);
const dairyReceipt = syntheticPng(3000, 2850);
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
  await allSent(page);
}

async function tick(page: Page, items: string[]) {
  for (const item of items) {
    await page.getByRole("button", { name: item, exact: true }).click();
    await expect(page.getByRole("button", { name: item, exact: true })).toBeHidden();
  }
  await allSent(page);
}

/**
 * Clicks and waits until the server has the tick, not only this device's queue: what the other person does next must
 * meet it.
 */
async function clickAndSave(page: Page, name: string) {
  const saved = page.waitForResponse((response) => new URL(response.url()).pathname === "/zakupy/zmiany" && response.ok());
  await page.getByRole("button", { name, exact: true }).click();
  await saved;
  await expect(page.getByRole("button", { name, exact: true })).toBeHidden();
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

test("pozycja odhaczona przez kogoś w trakcie: zapis nic nie zapisuje, arkusz pokazuje aktualną listę, a wybory zostają", async ({ page, browser }) => {
  const householdId = await signUpWithHousehold(page);
  await page.goto(listUrl(householdId));
  await add(page, ["mleko", "chleb", "jajka"]);
  const form = await haveReceipt(page, groceryReceipt);
  const toTick = group(page, "Z listy, do odhaczenia");
  await expect(toTick.getByRole("checkbox")).toHaveCount(3);
  // The eggs were bought elsewhere after all: left out of this expense by hand.
  await toTick.getByRole("checkbox", { name: /^jajka/ }).uncheck();

  // Someone else ticks the bread and the eggs off in the shop while the sheet is open. On another device: tabs of one
  // browser tell each other about ticks, so this sheet would already know.
  const otherDevice = await browser.newContext({ storageState: { cookies: await page.context().cookies(), origins: [] } });
  const other = await otherDevice.newPage();
  await other.goto(listUrl(householdId));
  for (const name of ["chleb", "jajka"]) await clickAndSave(other, name);
  await otherDevice.close();

  await form.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(form.getByRole("alert")).toHaveText(
    "Lista zmieniła się w międzyczasie: już odhaczone przez kogoś: „chleb”. Nic nie zapisano. Sprawdź zaznaczone pozycje i zapisz jeszcze raz.");
  // The groups follow the list as it is now: bread and eggs are bought, still on the receipt; the typed amount stays.
  const onReceipt = group(page, "Już odhaczone, na paragonie");
  await expect(onReceipt.getByRole("checkbox", { name: /^chleb/ })).toBeChecked();
  // The eggs moved groups with the person's choice: still left out.
  await expect(onReceipt.getByRole("checkbox", { name: /^jajka/ })).not.toBeChecked();
  await expect(toTick.getByRole("checkbox")).toHaveCount(1);
  await expect(form.getByLabel("Kwota w PLN")).toHaveValue("23,45");
  await form.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(form.getByRole("status")).toHaveText("Zapisano wydatek i rozliczono 2 pozycje.");
  await form.getByRole("button", { name: "Zamknij", exact: true }).click();
  await expect(page.getByRole("region", { name: "Kupione bez wydatku" })).toContainText("1 kupiona bez wydatku");

  await page.goto(expensesUrl(householdId));
  await expect(page.locator(".expense-row").filter({ hasText: "Sklep Testowy" })).toHaveCount(1);
});

test("pozycja zmieniona w trakcie odczytu traci zaznaczenie, a zapis jej nie odhacza", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "Playwright loses the attached file when it holds a WebKit request (route.fetch)");
  const householdId = await signUpWithHousehold(page);
  await page.goto(listUrl(householdId));
  await add(page, ["mleko", "chleb"]);
  // The server reads the list and the receipt; its answer is held until someone renames the milk under the same id.
  let release = () => {};
  const arrived = new Promise<void>((resolve) => {
    void page.route("**/zakupy/paragon", async (route) => {
      const response = await route.fetch();
      resolve();
      await new Promise<void>((go) => { release = go; });
      await route.fulfill({ response });
    });
  });
  await expect(page.getByRole("button", { name: "Mam paragon" })).toBeVisible();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Mam paragon" }).click();
  await (await chooser).setFiles({ name: "paragon.png", mimeType: "image/png", buffer: groceryReceipt });
  await arrived;

  const other = await page.context().newPage();
  await other.goto(listUrl(householdId));
  await other.getByRole("button", { name: "Edytuj: mleko" }).click();
  await other.getByLabel("Nazwa").fill("jogurt");
  await other.getByRole("button", { name: "Zapisz", exact: true }).click();
  await expect(other.getByRole("button", { name: "jogurt", exact: true })).toBeVisible();
  await other.close();
  release();

  const form = sheet(page);
  const toTick = group(page, "Z listy, do odhaczenia");
  const yoghurt = toTick.getByRole("checkbox", { name: /^jogurt/ });
  await expect(yoghurt).toHaveAccessibleName(/na paragonie: MLEKO UHT3,2% 1L.*zmieniona od odczytu, sprawdź/);
  await expect(yoghurt).not.toBeChecked();
  await expect(toTick.getByRole("checkbox", { name: /^chleb/ })).toBeChecked();
  // Ticked anyway: the save checks the version read with the receipt and refuses.
  await yoghurt.check();
  await form.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(form.getByRole("alert")).toContainText("zmienione na liście: „jogurt”. Nic nie zapisano.");
  await yoghurt.uncheck();
  await form.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(form.getByRole("status")).toHaveText("Zapisano wydatek i rozliczono 1 pozycję.");
  await form.getByRole("button", { name: "Zamknij", exact: true }).click();
  await expect(page.getByRole("button", { name: "jogurt", exact: true })).toBeVisible();
});

test("„Przerwij odczyt” zostawia szkic bez zmian, a spóźniona odpowiedź niczego nie wypełnia", async ({ page }) => {
  const householdId = await signUpWithHousehold(page);
  await page.goto(listUrl(householdId));
  await add(page, ["mleko"]);
  await tick(page, ["mleko"]);
  let release = () => {};
  const arrived = new Promise<void>((resolve) => {
    void page.route("**/zakupy/paragon", async (route) => {
      resolve();
      await new Promise<void>((go) => { release = go; });
      // The browser has given up on the request already.
      await route.continue().catch(() => {});
    });
  });
  const opener = page.getByRole("region", { name: "Kupione bez wydatku" }).locator("summary").filter({ hasText: "Zapisz wydatek" });
  await expect(page.locator('form[aria-label="Dodaj wydatek"][data-ready="true"]')).toBeAttached();
  await opener.click();
  const form = sheet(page);
  await form.getByLabel("Kwota w PLN").fill("12,00");
  const chooser = page.waitForEvent("filechooser");
  await form.getByRole("button", { name: "Dopasuj z paragonu" }).click();
  await (await chooser).setFiles({ name: "paragon.png", mimeType: "image/png", buffer: groceryReceipt });
  await arrived;
  await expect(page.locator(".expense-dialog [aria-live]")).toHaveText("Odczytuję paragon…");

  await form.getByRole("button", { name: "Przerwij odczyt" }).click();
  await expect(page.locator(".expense-dialog [aria-live]")).toHaveText("Przerwano odczyt paragonu. Pola zostały bez zmian.");
  await expect(form.getByRole("button", { name: "Ze zdjęcia" })).toBeFocused();
  release();
  // Time for a late answer to land, if anything still listened for it.
  await page.waitForTimeout(500);
  await expect(form.getByLabel("Kwota w PLN")).toHaveValue("12,00");
  await expect(form.getByRole("heading", { name: "Wydatek za zakupy" })).toBeVisible();
  await expect(form.getByRole("checkbox", { name: "mleko" })).toBeChecked();
});

test("za długa odpowiedź: czytelny komunikat, sama suma i nic nie jest zaznaczone samo", async ({ page }) => {
  const householdId = await signUpWithHousehold(page);
  await page.goto(listUrl(householdId));
  await add(page, ["mleko", "chleb"]);
  // Bought in two shops; this receipt is only one of them.
  await tick(page, ["mleko", "chleb"]);
  const form = await haveReceipt(page, longReceipt);
  await expect(form.getByLabel("Kwota w PLN")).toHaveValue("456,78");
  await expect(form.getByLabel("Opis wydatku")).toHaveValue("Market Długi");
  await expect(form.getByText("Odpowiedź z pozycjami była za długa. Odczytano tylko sumę, datę i sklep. Pozycje zaznacz sam.")).toBeVisible();
  await expect(form.getByRole("heading", { name: "Wydatek za zakupy" })).toBeVisible();
  await expect(form.getByRole("checkbox", { name: "mleko" })).not.toBeChecked();
  await expect(form.getByRole("checkbox", { name: "chleb" })).not.toBeChecked();
  await expect(form.getByRole("button", { name: "Zapisz wydatek" })).toBeDisabled();
  // The choice by hand stays when the sheet is closed and opened again.
  await form.getByRole("checkbox", { name: "chleb" }).check();
  await form.getByRole("button", { name: "Zamknij", exact: true }).click();
  await page.getByRole("region", { name: "Kupione bez wydatku" }).locator("summary").click();
  await expect(form.getByRole("checkbox", { name: "chleb" })).toBeChecked();
  await expect(form.getByRole("checkbox", { name: "mleko" })).not.toBeChecked();
  await form.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(form.getByRole("status")).toHaveText("Zapisano wydatek i rozliczono 1 pozycję.");
});

test("za długa odpowiedź bez odhaczonych: szkic zostaje, a po odhaczeniu na liście można go zapisać", async ({ page }) => {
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
  await expect(form.getByRole("checkbox", { name: "mleko" })).not.toBeChecked();
  await form.getByRole("checkbox", { name: "mleko" }).check();
  await form.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(form.getByRole("status")).toHaveText("Zapisano wydatek i rozliczono 1 pozycję.");
});

test("w arkuszu „Ze zdjęcia” czyta tylko sumę, a „Dopasuj z paragonu” dopasowuje pozycje", async ({ page }) => {
  const householdId = await signUpWithHousehold(page);
  await page.goto(listUrl(householdId));
  await add(page, ["mleko", "chleb"]);
  await tick(page, ["chleb"]);
  const reads: string[] = [];
  page.on("request", (request) => { if (request.method() === "POST" && /\/paragon$/.test(request.url())) reads.push(new URL(request.url()).pathname); });
  const opener = page.getByRole("region", { name: "Kupione bez wydatku" }).locator("summary").filter({ hasText: "Zapisz wydatek" });
  await expect(page.locator('form[aria-label="Dodaj wydatek"][data-ready="true"]')).toBeAttached();
  await opener.click();
  const form = sheet(page);
  await expect(form.getByLabel("Kwota w PLN")).toBeFocused();

  // The cheap read: five fields, as in the budget; the ticked bread stays ticked.
  let chooser = page.waitForEvent("filechooser");
  await form.getByRole("button", { name: "Ze zdjęcia" }).click();
  await (await chooser).setFiles({ name: "paragon.png", mimeType: "image/png", buffer: syntheticPng(3000, 600) });
  await expect(form.getByLabel("Kwota w PLN")).toHaveValue("123,45");
  await expect(form.getByRole("heading", { name: "Wydatek za zakupy" })).toBeVisible();
  await expect(form.getByRole("checkbox", { name: "chleb" })).toBeChecked();

  await expect(form.getByRole("button", { name: "Dopasuj z paragonu" }))
    .toHaveAccessibleDescription("Odczyta też pozycje i dopasuje je do listy. Trwa dłużej i kosztuje więcej niż „Ze zdjęcia”.");
  chooser = page.waitForEvent("filechooser");
  await form.getByRole("button", { name: "Dopasuj z paragonu" }).click();
  await (await chooser).setFiles({ name: "paragon.png", mimeType: "image/png", buffer: groceryReceipt });
  await expect(form.getByRole("heading", { name: "Z paragonu" })).toBeVisible();
  await expect(group(page, "Z listy, do odhaczenia").getByRole("checkbox", { name: /^mleko/ })).toBeChecked();
  await expect(group(page, "Już odhaczone, na paragonie").getByRole("checkbox", { name: /^chleb/ })).toBeChecked();
  await form.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(form.getByRole("status")).toHaveText("Zapisano wydatek i rozliczono 2 pozycje.");
  expect(reads).toEqual(["/budzet/paragon", "/zakupy/paragon"]);
});

/** Adds "mleko" (as given) and "ser 1 kg", ticks the cheese off on the server and saves the dairy receipt. */
async function saveDairyReceipt(page: Page, milk: string) {
  const householdId = await signUpWithHousehold(page);
  await page.goto(listUrl(householdId));
  const quickAdd = page.getByLabel("Dodaj do listy", { exact: true });
  for (const line of [milk, "ser 1 kg"]) {
    await quickAdd.fill(line);
    await quickAdd.press("Enter");
    await expect(quickAdd).toHaveValue("");
  }
  await allSent(page);
  await clickAndSave(page, "ser, 1 kg");

  const form = await haveReceipt(page, dairyReceipt);
  await expect(group(page, "Z listy, do odhaczenia").getByRole("checkbox", { name: /^mleko/ })).toBeChecked();
  const cheese = group(page, "Już odhaczone, na paragonie").getByRole("checkbox", { name: /^ser/ });
  await expect(cheese).toBeChecked();
  // What the save keeps is shown next to the receipt's line, to the gram.
  await expect(cheese).toHaveAccessibleName(/na paragonie: SER GOUDA WAG\. · 8,99\s*zł · z paragonu 0,535 kg/);
  const bananas = group(page, "Spoza listy").getByRole("checkbox", { name: /Dopisz: Banany/ });
  await expect(bananas).toHaveAccessibleName(/1,235 kg$/);
  await bananas.check();
  await form.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(form.getByRole("status")).toHaveText("Zapisano wydatek i rozliczono 3 pozycje.");
  await form.getByRole("button", { name: "Zamknij", exact: true }).click();
  await page.reload();
  await page.getByRole("heading", { name: "Kupione (3)" }).click();
  return householdId;
}

function transferSheet(page: Page) {
  const sheet = page.getByRole("form", { name: "Przenieś do zapasów" });
  const transferRow = (name: string) => sheet.locator(".transfer-row").filter({ has: page.getByRole("checkbox", { name: `Przenieś: ${name}`, exact: true }) });
  return { sheet, transferRow };
}

test("ilość z paragonu trafia jako podpowiedź do „Przenieś do zapasów”", async ({ page }) => {
  // Milk without an amount still to buy; cheese for 1 kg already ticked in the shop.
  const householdId = await saveDairyReceipt(page, "mleko");

  await test.step("Lista pokazuje dalej ilość z listy, dopisane spoza listy co do grama", async () => {
    await expect(row(page, "ser")).toContainText("1 kg");
    await expect(row(page, "Banany")).toContainText("1,235 kg");
  });

  await test.step("Przenieś do zapasów podpowiada ilość z paragonu, z dopiskiem", async () => {
    await page.getByText("Przenieś do zapasów", { exact: true }).click();
    const { sheet, transferRow } = transferSheet(page);
    await expect(sheet.getByLabel("Ilość: mleko")).toHaveValue("2");
    await expect(sheet.getByLabel("Jednostka: mleko")).toHaveValue("szt");
    await expect(transferRow("mleko")).toContainText("z paragonu 2 szt.");
    // Other amount than the list: both shown, the receipt's suggested, to the gram.
    await expect(sheet.getByLabel("Ilość: ser")).toHaveValue("0,535");
    await expect(sheet.getByLabel("Jednostka: ser")).toHaveValue("kg");
    await expect(transferRow("ser")).toContainText("na liście 1 kg · z paragonu 0,535 kg");
    // Added from the receipt: its amount, said once.
    await expect(sheet.getByLabel("Ilość: Banany")).toHaveValue("1,235");
    await expect(transferRow("Banany")).toContainText("z paragonu 1,235 kg");
    await expect(transferRow("Banany")).not.toContainText("na liście");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

    await sheet.getByRole("button", { name: "Przenieś 3 pozycje" }).click();
    await expect(page.getByText("Przeniesiono 3 pozycje do zapasów.")).toBeVisible();
    await page.goto(`/zapasy?dom=${encodeURIComponent(householdId)}`);
    const product = (name: string) => page.locator(".pantry-product").filter({ has: page.getByText(name, { exact: true }) });
    await expect(product("mleko")).toContainText("2 szt.");
    await expect(product("ser")).toContainText("0,535 kg");
    await expect(product("Banany")).toContainText("1,235 kg");
  });
});

test("mleko 1 l na liście, 2 szt. z paragonu: podpowiedź z paragonu i obie ilości w dopisku", async ({ page }) => {
  await saveDairyReceipt(page, "mleko 1 l");
  await page.getByText("Przenieś do zapasów", { exact: true }).click();
  const { sheet, transferRow } = transferSheet(page);
  await expect(sheet.getByLabel("Ilość: mleko")).toHaveValue("2");
  await expect(sheet.getByLabel("Jednostka: mleko")).toHaveValue("szt");
  await expect(transferRow("mleko")).toContainText("na liście 1 l · z paragonu 2 szt.");
});
