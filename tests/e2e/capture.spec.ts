import { randomUUID } from "node:crypto";
import { expect, test, type Browser, type Page } from "./test";
import { addButton } from "./add-button";
import { addDays } from "../../src/lib/iso-day";
import { todayInWarsaw } from "../../src/lib/warsaw-date";

/* "Dodaj cokolwiek": one sentence into entries, checked on cards and saved with one tap (docs/pulpit-i-kalendarz.md). */

const sentence = "jutro 17 dentysta, kup mleko i chleb, 45 zł paliwo, co tydzień podlać kwiaty";

async function account(browser: Browser, { household = true, width = 390, height = 844 } = {}) {
  const context = await browser.newContext({ viewport: { width, height } });
  const page = await context.newPage();
  await page.goto("/logowanie");
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill("Iga testowa");
  await page.getByLabel("Adres e-mail").fill(`${randomUUID()}@example.test`);
  await page.getByLabel("Hasło").fill(randomUUID());
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
  if (household) {
    await page.goto("/gospodarstwo");
    await page.getByLabel("Nazwa gospodarstwa").fill("Dom wpisów");
    await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
    await expect(page).toHaveURL(/\/\?dom=/);
  }
  return { context, page };
}

const sheet = (page: Page) => page.locator("dialog.capture-sheet");
const field = (page: Page) => sheet(page).getByRole("textbox", { name: "Co dodać?" });
const card = (page: Page, text: string) => page.locator(".capture-card").filter({ has: page.locator(`.capture-text input[value="${text}"]`) });
const heading = (page: Page) => page.locator("#capture-title");

/** Opens the sheet from the frame: the first tap may come before the page runs its JavaScript, which leads to /dodaj. */
async function open(page: Page, path = "/") {
  await page.goto(path);
  await expect(page.locator(".shell-add kbd")).toHaveCount(1);
  await page.locator(".shell-add, .shell-tab-add").filter({ visible: true }).click();
  await expect(field(page)).toBeFocused();
}

test("zdanie rozkłada się na karty, nic nie zapisuje się samo, jeden przycisk zapisuje wszystko", async ({ browser }) => {
  const { context, page } = await account(browser);
  const reads: string[] = [];
  page.on("request", (request) => { if (request.url().endsWith("/dodaj/rozpoznaj")) reads.push(request.url()); });
  const pulpit = page.getByRole("main").getByRole("textbox", { name: "Co dodać?" });
  await expect(page.locator(".shell-add kbd")).toHaveCount(1);
  await pulpit.fill(sentence);
  await pulpit.press("Enter");
  await expect(heading(page)).toHaveText("Sprawdź 5 wpisów");
  await expect(heading(page)).toBeFocused();
  // The rules were enough: the text never left the device.
  expect(reads).toEqual([]);
  await expect(page.locator(".capture-card")).toHaveCount(5);
  await expect(card(page, "Dentysta")).toContainText("Jutro, 17:00");
  await expect(card(page, "Dentysta").getByRole("radio", { name: "Wspólne" })).toBeChecked();
  // A new task is the household's, and the choice is in view before anything is saved.
  await expect(card(page, "Podlać kwiaty").getByRole("radio", { name: "Wspólne" })).toBeChecked();
  await expect(card(page, "Podlać kwiaty").getByRole("group", { name: /^Widoczność/ })).toBeVisible();
  await expect(card(page, "mleko").getByLabel("Rodzaj")).toHaveValue("shopping");

  // Who pays is never guessed: without it the expense stays, with its reason, and the others are saved.
  await expect(card(page, "Paliwo").getByLabel("Kto płaci")).toHaveValue("");
  await sheet(page).getByRole("button", { name: "Zapisz 5 wpisów" }).click();
  await expect(page.locator(".capture-card")).toHaveCount(1);
  await expect(sheet(page)).toContainText("Zapisano 4 wpisy. Zostało: 1 wpis");
  await expect(card(page, "Paliwo").getByLabel("Kto płaci")).toBeFocused();
  await expect(card(page, "Paliwo").getByLabel("Kto płaci")).toHaveAccessibleDescription("Wybierz, kto płaci.");
  await card(page, "Paliwo").getByLabel("Kto płaci").selectOption({ label: "Iga testowa (Ty), prywatnie" });
  await sheet(page).getByRole("button", { name: "Zapisz 1 wpis" }).click();
  await expect(heading(page)).toHaveText("Zapisano 5 wpisów");
  await expect(heading(page)).toBeFocused();

  // The confirmation leads to each thing.
  await sheet(page).getByRole("link", { name: /Dentysta/ }).click();
  await expect(page).toHaveURL(new RegExp(`/kalendarz\\?dom=.+panel=${addDays(todayInWarsaw(), 1)}`));
  await expect(page.getByRole("dialog").getByText("Dentysta")).toBeVisible();
  await page.goto("/zakupy");
  await expect(page.locator(".shopping-row")).toHaveCount(2);
  // The closed sheet, there on every page, must not keep the list from refreshing itself.
  await expect(page.locator("[data-pause-refresh]")).toHaveCount(0);
  await page.goto("/budzet?widok=wydatki");
  await expect(page.getByText("Paliwo").first()).toBeVisible();
  await page.goto("/zadania");
  await expect(page.getByText("Podlać kwiaty", { exact: true })).toHaveCount(1);
  await context.close();
});

test("utracona odpowiedź: karty przetrwają odświeżenie, a drugi zapis niczego nie dubluje", async ({ browser }) => {
  const { context, page } = await account(browser);
  await open(page);
  await field(page).fill("zadzwonić do banku, w piątek 18 trening");
  await field(page).press("Enter");
  // The server saves, the phone never hears of it.
  await page.route("**/dodaj/zapis", async (route) => {
    await route.fetch();
    await route.abort();
  });
  await sheet(page).getByRole("button", { name: "Zapisz 2 wpisy" }).click();
  await expect(card(page, "Zadzwonić do banku")).toContainText("Serwer nie odpowiedział");
  // Reading the text again would make new entries of the ones already saved.
  await expect(sheet(page).getByRole("button", { name: "Zmień tekst" })).toHaveCount(0);
  await page.unroute("**/dodaj/zapis");
  await page.reload();
  await expect(page.locator(".shell-add kbd")).toHaveCount(1);
  await page.locator(".shell-tab-add").click();
  await expect(heading(page)).toHaveText("Sprawdź 2 wpisy");
  await sheet(page).getByRole("button", { name: "Zapisz 2 wpisy" }).click();
  await expect(heading(page)).toHaveText("Zapisano 2 wpisy");
  await page.goto("/zadania");
  await expect(page.getByText("Zadzwonić do banku", { exact: true })).toHaveCount(1);
  await context.close();
});

test("AI czyta to, czego nie rozstrzygną reguły; gdy zawodzi albo trwa za długo, zostają reguły", async ({ browser }) => {
  const { context, page } = await account(browser);
  await open(page);
  await test.step("Odpowiedź modelu to tylko karty; imię dopasowuje się na urządzeniu", async () => {
    await field(page).fill("jutro mam dentystę o piątej potem trzeba jeszcze kupić chleb potem Ania paczka");
    await field(page).press("Enter");
    await expect(heading(page)).toHaveText("Sprawdź 3 wpisy");
    await expect(card(page, "Dentysta")).toContainText("Jutro, 17:00");
    await expect(card(page, "chleb")).toBeVisible();
    await expect(card(page, "Ania: Odebrać paczkę")).toContainText("sprawdź");
  });
  await test.step("Błąd dostawcy", async () => {
    await sheet(page).getByRole("button", { name: "Zmień tekst" }).click();
    await expect(field(page)).toBeFocused();
    await field(page).fill("BŁĄD serwis pralki");
    await field(page).press("Enter");
    await expect(sheet(page)).toContainText("AI nie odpowiedziało. Wpisy rozpoznano prostymi regułami");
    await expect(card(page, "BŁĄD serwis pralki").getByLabel("Rodzaj")).toHaveValue("task");
  });
  await test.step("Bez czekania", async () => {
    await sheet(page).getByRole("button", { name: "Zmień tekst" }).click();
    await field(page).fill("WOLNO serwis pralki");
    await field(page).press("Enter");
    await expect(heading(page)).toBeFocused();
    await sheet(page).getByRole("button", { name: "Pokaż od razu, bez AI" }).click();
    await expect(heading(page)).toHaveText("Sprawdź 1 wpis");
  });
  await context.close();
});

test("bez sieci: reguły działają, zakupy czekają w kolejce, reszta mówi o połączeniu", async ({ browser }) => {
  const { context, page } = await account(browser);
  await open(page);
  await context.setOffline(true);
  await field(page).fill("kup mleko 2 l, jutro oddać książki");
  await field(page).press("Enter");
  await sheet(page).getByRole("button", { name: "Zapisz 2 wpisy" }).click();
  await expect(page.locator(".capture-card")).toHaveCount(1);
  await expect(card(page, "Oddać książki")).toContainText("Do zapisania potrzebne jest połączenie");
  await context.setOffline(false);
  await sheet(page).getByRole("button", { name: "Zapisz 1 wpis" }).click();
  await expect(heading(page)).toHaveText("Zapisano 2 wpisy");
  await page.goto("/zakupy");
  await expect(page.locator(".shopping-row")).toHaveCount(1);
  await expect(page.locator(".shopping-row")).toContainText("mleko");
  await context.close();
});

test("szkic nie ginie, należy do konta i znika przy wylogowaniu", async ({ browser }) => {
  const { context, page } = await account(browser, { width: 1280 });
  await page.goto("/zadania");
  await expect(page.locator(".shell-add kbd")).toHaveCount(1);
  await page.keyboard.press("Control+k");
  await expect(field(page)).toBeFocused();
  await field(page).fill("odebrać pranie");
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toBeHidden();
  // The Pulpit's field and the sheet share it.
  await page.goto("/");
  await expect(page.getByRole("main").getByRole("textbox", { name: "Co dodać?" })).toHaveValue("odebrać pranie");
  await page.locator(".shell-add").click();
  await expect(field(page)).toHaveValue("odebrać pranie");
  await sheet(page).getByRole("button", { name: "Zamknij" }).click();
  await expect(page.locator(".shell-add")).toBeFocused();
  await page.locator(".shell-sidebar").getByRole("button", { name: "Wyloguj" }).click();
  await expect(page).toHaveURL(/\/logowanie$/);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("life-os:dodaj")))).toEqual([]);
  await context.close();
});

test("karty z klawiatury: zmiana rodzaju, usunięcie, zapis Ctrl+Enter", async ({ browser }) => {
  const { context, page } = await account(browser, { width: 1280 });
  await open(page);
  await field(page).fill("kup ser, kup mleko, zadzwonić do banku");
  await field(page).press("Enter");
  await expect(page.locator(".capture-card")).toHaveCount(3);
  await card(page, "ser").getByLabel("Rodzaj").selectOption("pantry");
  await expect(card(page, "ser").getByLabel("Rodzaj")).toHaveValue("pantry");
  await card(page, "mleko").getByRole("button", { name: "Usuń wpis: mleko" }).press("Enter");
  await expect(page.locator(".capture-card")).toHaveCount(2);
  await expect(card(page, "Zadzwonić do banku").locator(".capture-text input")).toBeFocused();
  await page.keyboard.press("Control+Enter");
  await expect(heading(page)).toHaveText("Zapisano 2 wpisy");
  await page.goto("/zapasy");
  await expect(page.locator(".pantry-product")).toHaveCount(1);
  await context.close();
});

test("zapasy z wielkością opakowania: karta ją pokazuje, daje poprawić i zapisuje", async ({ browser }) => {
  const { context, page } = await account(browser, { width: 390 });
  await open(page);
  await field(page).fill("do zapasów ryż 2 opak. po 500 g");
  await field(page).press("Enter");
  const rice = card(page, "ryż");
  await expect(rice.locator(".capture-summary")).toContainText("2 opak. po 500 g");
  await rice.locator(".capture-summary").click();
  await rice.getByLabel("Jednostka opakowania: ryż").selectOption("");
  await page.getByRole("button", { name: "Zapisz 1 wpis" }).click();
  await expect(rice.locator(".capture-problem")).toHaveText("Wybierz jednostkę opakowania.");
  await rice.getByLabel("Ile ma opakowanie: ryż").fill("1");
  await rice.getByLabel("Jednostka opakowania: ryż").selectOption("kg");
  await expect(rice.locator(".capture-summary")).toContainText("2 opak. po 1 kg");
  await page.getByRole("button", { name: "Zapisz 1 wpis" }).click();
  await expect(heading(page)).toHaveText("Zapisano 1 wpis");
  await page.goto("/zapasy");
  await expect(page.locator(".pantry-product")).toContainText("2 opak. po 1 kg");
  await context.close();
});

test("bez gospodarstwa: prywatne zadania i wydarzenia, reszta rodzajów niedostępna", async ({ browser }) => {
  const { context, page } = await account(browser, { household: false });
  await open(page);
  await field(page).fill("jutro 17 dentysta, kup mleko i chleb");
  await field(page).press("Enter");
  await expect(page.locator(".capture-card")).toHaveCount(2);
  // Everything is private, so there is nothing to choose.
  await expect(page.locator(".capture-card").getByRole("radio")).toHaveCount(0);
  await expect(card(page, "Kup mleko i chleb").getByLabel("Rodzaj").locator('option[value="shopping"]')).toBeDisabled();
  await sheet(page).getByRole("button", { name: "Zapisz 2 wpisy" }).click();
  await expect(heading(page)).toHaveText("Zapisano 2 wpisy");
  await context.close();
});

test("„prywatnie” w tekście i widok „Prywatne” zaczynają od prywatnego zadania", async ({ browser }) => {
  const { context, page } = await account(browser);
  await open(page);
  await field(page).fill("zadzwonić do banku, kupić prezent dla Ani, prywatnie");
  await field(page).press("Enter");
  await expect(card(page, "Zadzwonić do banku").getByRole("radio", { name: "Wspólne" })).toBeChecked();
  await expect(card(page, "Kupić prezent dla Ani").getByRole("radio", { name: "Prywatne" })).toBeChecked();
  await sheet(page).getByRole("button", { name: "Zapisz 2 wpisy" }).click();
  await expect(heading(page)).toHaveText("Zapisano 2 wpisy");
  await page.goto("/zadania?widok=wspolne");
  await expect(page.getByText("Zadzwonić do banku", { exact: true })).toBeVisible();
  await expect(page.getByText("Kupić prezent dla Ani", { exact: true })).toHaveCount(0);

  await page.goto("/zadania?widok=prywatne");
  await addButton(page, "zadanie").click();
  await page.getByRole("form", { name: "Dodaj zadanie" }).getByRole("link", { name: "Dodaj cokolwiek" }).click();
  await expect(field(page)).toBeFocused();
  await field(page).fill("oddać książki");
  await field(page).press("Enter");
  await expect(card(page, "Oddać książki").getByRole("radio", { name: "Prywatne" })).toBeChecked();
  await context.close();
});

test("telefon 320 px i strona /dodaj, też bez JavaScriptu", async ({ browser }) => {
  const { context, page } = await account(browser, { width: 320, height: 640 });
  const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await open(page);
  await field(page).fill(sentence);
  await field(page).press("Enter");
  await expect(page.locator(".capture-card")).toHaveCount(5);
  await fits();
  expect(await page.locator(".capture-body").evaluate((body) => body.scrollWidth - body.clientWidth)).toBeLessThanOrEqual(0);
  const save = sheet(page).getByRole("button", { name: "Zapisz 5 wpisów" });
  await expect(save).toBeInViewport();
  for (const target of await sheet(page).locator("button, select, input").filter({ visible: true }).all()) {
    expect((await target.boundingBox())!.height, await target.evaluate((node) => node.outerHTML.slice(0, 120))).toBeGreaterThanOrEqual(43.5);
  }

  await page.goto("/dodaj");
  await expect(heading(page)).toHaveText("Sprawdź 5 wpisów");
  await fits();
  const plain = await browser.newContext({ javaScriptEnabled: false, storageState: await context.storageState(), viewport: { width: 390, height: 844 } });
  const plainPage = await plain.newPage();
  await plainPage.goto("/zadania");
  await plainPage.locator(".shell-tab-add").click();
  await expect(plainPage).toHaveURL(/\/dodaj/);
  await plainPage.getByRole("main").getByRole("link", { name: "Wydatek" }).click();
  await expect(plainPage).toHaveURL(/\/budzet\?dom=/);
  await plain.close();
  await context.close();
});
