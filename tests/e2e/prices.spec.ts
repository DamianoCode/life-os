import { expect, test, type Page } from "@playwright/test";
import { listUrl, openList, add, allSent } from "./shopping-list";
import { syntheticPng } from "./synthetic-image";

// The fake provider (receipt-provider.mjs) answers by the photo's size, all made up:
// 3000×2100 → "Sklep Testowy": MLEKO UHT3,2% 1L 3,49, CHLEB ZYTNI 500G 5,99 (no amount), JAJKA L 10SZT 8,99, BATON 2 × 50G 4,98,
// 3000×2850 → "Mleczarnia Testowa": two of MLEKO 2% 1L for 7,98, SER GOUDA WAG. 0,535 kg 8,99, BANANY 1,235 kg 2,90.
const groceries = syntheticPng(3000, 2100);
const dairy = syntheticPng(3000, 2850);

// The list is saved on the device only with the service worker.
test.use({ viewport: { width: 390, height: 844 }, serviceWorkers: "allow" });

const sheet = (page: Page) => page.getByRole("form", { name: "Dodaj wydatek" });
const pricesUrl = (householdId: string) => `/zakupy/ceny?dom=${encodeURIComponent(householdId)}`;
const product = (page: Page, name: string) => page.getByRole("list", { name: "Produkty" }).getByRole("listitem").filter({ has: page.getByText(name, { exact: true }) });

async function readReceipt(page: Page, buffer: Buffer) {
  await expect(page.getByRole("button", { name: "Mam paragon" })).toBeVisible();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Mam paragon" }).click();
  await (await chooser).setFiles({ name: "paragon.png", mimeType: "image/png", buffer });
  await expect(sheet(page).getByRole("heading", { name: "Z paragonu" })).toBeVisible();
  await expect(sheet(page).getByLabel("Kwota w PLN")).toBeEnabled();
}

async function save(page: Page) {
  await sheet(page).getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(sheet(page).getByRole("status")).toHaveText(/^Zapisano wydatek/);
}

test("ceny z dwóch paragonów: porównanie, podpowiedź na liście, łączenie, poprawka sklepu i anulowany wydatek", async ({ page, browser }) => {
  const { householdId } = await openList(page, ["mleko", "chleb"]);
  await page.getByRole("link", { name: "Ceny" }).click();
  await expect(page.getByRole("heading", { name: "Nie ma jeszcze cen" })).toBeVisible();
  await expect(page.getByText("wybierz „Mam paragon”")).toBeVisible();

  await test.step("Zapis wydatku zapisuje też ceny niezaznaczonych pozycji", async () => {
    await page.goto(listUrl(householdId));
    await readReceipt(page, groceries);
    await expect(sheet(page).getByLabel(/Zapisz też ceny niezaznaczonych pozycji/)).toBeChecked();
    await save(page);
    await page.goto(pricesUrl(householdId));
    await expect(product(page, "mleko")).toContainText(/3,49\s*zł\/l/);
    await expect(product(page, "chleb")).toContainText("ilość nieznana");
    await expect(product(page, "Jajka")).toContainText(/0,90\s*zł\/szt\./);
    await expect(product(page, "Baton czekoladowy")).toContainText(/2,49\s*zł/);
  });

  await test.step("Wyłączone pole: zostają tylko ceny zaznaczonych", async () => {
    await page.goto(listUrl(householdId));
    await add(page, "mleko");
    await allSent(page);
    await page.reload();
    await readReceipt(page, dairy);
    await sheet(page).getByLabel(/Zapisz też ceny niezaznaczonych pozycji/).uncheck();
    await save(page);
    await page.goto(pricesUrl(householdId));
    await expect(product(page, "mleko")).toContainText(/od 3,49 do 3,99\s*zł\/l · najtaniej: Sklep Testowy/);
    await expect(product(page, "Banany")).toHaveCount(0);
  });

  await test.step("Lista: zwykła cena i suma, zapisana lista na urządzeniu bez cen", async () => {
    await page.goto(listUrl(householdId));
    await add(page, "mleko 2 l");
    await add(page, "gwoździe");
    await allSent(page);
    await page.reload();
    await expect(page.getByRole("button", { name: "mleko, 2 l", exact: true })).toHaveAccessibleDescription(/^zwykle ok\. 7,48\s*zł$/);
    await expect(page.locator(".shopping-estimate")).toHaveText("Szacowana suma: ok. 7 zł · bez cen: 1 pozycja");
    const saved = () => page.evaluate(async () => (await (await caches.open("life-os-lista")).match("/zakupy/zapisana-lista"))?.text() ?? "");
    await expect.poll(saved).toContain("gwoździe");
    // The amount as a value of its own: random ids and times may contain the same digits ("…-4748-…").
    expect(await saved()).not.toMatch(/(?<![\w-])748(?![\w-])|7,48|price/i);
    await page.getByRole("button", { name: "mleko, 2 l", exact: true }).click();
    await expect(page.locator(".shopping-estimate")).toHaveCount(0);
    await allSent(page);
  });

  await test.step("Szukanie i strona produktu", async () => {
    await page.goto(pricesUrl(householdId));
    await page.getByLabel("Szukaj produktu").fill("MLEK");
    await page.getByRole("button", { name: "Szukaj" }).click();
    await expect(page.getByText("Wyniki dla „MLEK”: 1")).toBeVisible();
    await product(page, "mleko").getByRole("link").click();
    await expect(page.getByRole("heading", { name: "mleko", level: 1 })).toBeVisible();
    await expect(page.getByRole("table")).toContainText("MLEKO 2% 1L 2X");
    await expect(page.locator(".price-legend li")).toHaveText(["Mleczarnia Testowa", "Sklep Testowy"]);
    await expect(page.getByRole("table").getByRole("rowheader").first()).toContainText("Mleczarnia Testowa");
  });

  await test.step("Poprawiony sklep, połączony i rozłączony produkt", async () => {
    await page.getByText("Popraw", { exact: true }).first().click();
    await page.getByLabel("Sklep", { exact: true }).first().fill("Nabiał u Oli");
    await page.getByRole("button", { name: "Zapisz sklep" }).click();
    await expect(page.getByText("Zapisano sklep.")).toBeVisible();
    await expect(page.getByRole("table")).toContainText("Nabiał u Oli");
    await page.getByText("Nazwa i łączenie").click();
    await page.getByLabel("To samo co").selectOption({ label: "Jajka" });
    await page.getByRole("button", { name: "Połącz" }).click();
    await expect(page.getByText("„Jajka” to teraz „mleko”, także na następnych paragonach.")).toBeVisible();
    await expect(page.getByRole("table")).toContainText("JAJKA L 10SZT");
    await page.getByRole("button", { name: "Rozłącz: Jajka" }).click();
    await expect(page.getByText("„Jajka” jest znowu osobnym produktem.")).toBeVisible();
    await expect(page.getByRole("table")).not.toContainText("JAJKA L 10SZT");
  });

  await test.step("Bez JavaScriptu: strona działa, a usunięcie ostatniej ceny wraca do listy cen", async () => {
    const context = await browser.newContext({ storageState: { cookies: await page.context().cookies(), origins: [] }, javaScriptEnabled: false });
    const plain = await context.newPage();
    await plain.goto(pricesUrl(householdId));
    await product(plain, "Baton czekoladowy").getByRole("link").click();
    await plain.getByText("Popraw", { exact: true }).click();
    await plain.getByText("Usuń tę cenę").click();
    await plain.getByRole("button", { name: "Tak, usuń" }).click();
    await expect(plain).toHaveURL(new RegExp("/zakupy/ceny\\?dom="));
    await expect(product(plain, "mleko")).toBeVisible();
    await expect(product(plain, "Baton czekoladowy")).toHaveCount(0);
    await context.close();
  });

  await test.step("Anulowany wydatek wyłącza swoje ceny", async () => {
    await page.goto(`/budzet?dom=${encodeURIComponent(householdId)}&widok=wydatki`);
    const row = page.locator(".expense-row").filter({ hasText: "Mleczarnia Testowa" });
    await row.locator("summary").first().click();
    await row.getByText("Anuluj błędny wpis").first().click();
    await row.getByLabel(/Powód/).fill("Pomyłka");
    await row.getByRole("button", { name: "Potwierdź anulowanie" }).click();
    await expect(row.getByText(/Anulowan/).first()).toBeVisible();
    await page.goto(pricesUrl(householdId));
    await expect(product(page, "mleko")).toContainText("Sklep Testowy");
    await expect(product(page, "mleko")).not.toContainText("najtaniej");
  });
});

test("cudzy produkt i nieznany adres to strona „nie znaleziono”, a bez połączenia zapis mówi, co się stało", async ({ page, browser }) => {
  const { householdId } = await openList(page, ["mleko"]);
  await readReceipt(page, dairy);
  await save(page);
  await page.goto(pricesUrl(householdId));
  await product(page, "mleko").getByRole("link").click();
  await expect(page.getByRole("heading", { name: "mleko", level: 1 })).toBeVisible();
  const address = page.url();
  await page.getByText("Nazwa i łączenie").click();
  await page.context().setOffline(true);
  await page.getByLabel("Nazwa produktu").fill("mleczko");
  await page.getByRole("button", { name: "Zapisz nazwę" }).click();
  await expect(page.getByText("Nie udało się połączyć z serwerem. Sprawdź połączenie i spróbuj ponownie.")).toBeVisible();
  await page.context().setOffline(false);

  const context = await browser.newContext({ serviceWorkers: "block" });
  const stranger = await context.newPage();
  await openList(stranger, []);
  for (const url of [address, "/zakupy/ceny/nie-ma"]) expect((await stranger.goto(url))!.status()).toBe(404);
  await stranger.goto(pricesUrl(householdId));
  await expect(stranger.getByRole("heading", { name: "To gospodarstwo jest niedostępne" })).toBeVisible();
  await context.close();
});
