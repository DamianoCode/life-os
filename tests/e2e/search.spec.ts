import { expect, test, type Page } from "@playwright/test";
import { todayInWarsaw } from "../../src/lib/warsaw-date";
import { signUpWithHousehold } from "./signup";

/* Search: one field for everything, in a sheet over any screen and on /szukaj (docs/pulpit-i-kalendarz.md, "Szukaj"). */

const sheet = (page: Page) => page.locator("dialog.search-sheet");
const field = (page: Page) => sheet(page).getByRole("searchbox", { name: "Czego szukasz?" });
const hit = (page: Page, text: string | RegExp) => page.locator(".search-panel").getByRole("link", { name: text });

/** Writes entries with "Dodaj cokolwiek", all at once. */
async function add(page: Page, text: string, count: number) {
  await page.goto("/dodaj");
  await page.getByRole("main").getByRole("textbox", { name: "Co dodać?" }).fill(text);
  await page.getByRole("main").getByRole("button", { name: "Dalej" }).click();
  await expect(page.locator(".capture-card")).toHaveCount(count);
  const payer = page.locator(".capture-card").getByLabel("Kto płaci");
  if (await payer.count()) await payer.first().selectOption({ label: "Iga testowa (Ty), prywatnie" });
  await page.getByRole("button", { name: /^Zapisz \d/ }).click();
  await expect(page.locator("#capture-title")).toHaveText(/^Zapisano/);
}

/** Opens the sheet with the key, once the page runs its JavaScript. */
async function open(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator(".shell-search kbd")).toHaveCount(1);
  await page.keyboard.press("/");
  await expect(field(page)).toBeFocused();
}

test("jedno pole znajduje wszystko i prowadzi dokładnie do znalezionej rzeczy", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const home = await signUpWithHousehold(page);
  await add(page, "jutro 17 żółw u weterynarza, kup sałatę dla żółwia, 45,50 zł karma żółw, zadzwonić w sprawie żółwia", 4);

  const requests: string[] = [];
  page.on("request", (request) => requests.push(`${request.method()} ${request.url()}`));
  await test.step("Klawisz /, bez znaków i wielkości liter, z wyróżnieniem", async () => {
    await open(page, `/zadania?dom=${home}`);
    await field(page).pressSequentially("zolw");
    await expect(sheet(page).getByRole("status")).toHaveText("4 wyniki.");
    await expect(hit(page, /weterynarza/).locator("mark")).toHaveText(/^Żółw$/i);
    await expect(sheet(page).locator(".search-group h2")).toHaveCount(4);
    await expect(sheet(page)).toHaveAttribute("data-pause-refresh", "");
    // The text goes only in the body of a request to the app itself.
    expect(requests.filter((request) => /zolw/i.test(request))).toEqual([]);
    expect(requests).toContain(`POST ${new URL("/szukaj/wyniki", page.url())}`);
    expect(new URL(page.url()).pathname).toBe("/zadania");
  });
  await test.step("Strzałki, Enter, zadanie rozwinięte", async () => {
    await field(page).fill("sprawie");
    await expect(sheet(page).getByRole("status")).toHaveText("1 wynik.");
    await page.keyboard.press("ArrowDown");
    await expect(hit(page, /sprawie/)).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(field(page)).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(sheet(page)).toBeHidden();
    await expect(page.locator(".task-row", { hasText: "sprawie żółwia" }).locator(".task-row-details")).toHaveAttribute("open", "");
  });
  await test.step("Wydatek po kwocie, we właściwym miesiącu", async () => {
    await open(page, `/budzet?dom=${home}`);
    await field(page).fill("45,50");
    await expect(hit(page, /karma/i).locator(".search-hit-amount mark")).toHaveText(/45,50/);
    await hit(page, /karma/i).click();
    const row = page.locator("li[id^=wydatek-]");
    await expect(row).toBeFocused();
    await expect(row).toHaveAttribute("data-found", "");
    await expect(row.locator(".expense-row")).toHaveAttribute("open", "");
    await expect(page.getByRole("navigation", { name: "Sekcje budżetu" }).getByRole("link", { name: /Wydatki$/ })).toHaveAttribute("aria-current", "page");
    await expect(page).toHaveURL(new RegExp(`miesiac=${todayInWarsaw().slice(0, 7)}&widok=wydatki$`));
  });
  await test.step("Wydarzenie w panelu dnia, zakupy na liście, ekran ustawień", async () => {
    await open(page, `/?dom=${home}`);
    await field(page).fill("weterynarz");
    await hit(page, /weterynarza/).click();
    await expect(page.getByRole("dialog").getByRole("heading", { name: /weterynarza/i })).toBeVisible();
    await open(page, `/?dom=${home}`);
    await field(page).fill("salata");
    await hit(page, /sałat/).click();
    await expect(page.locator(".shopping-row")).toBeFocused();
    await open(page, `/?dom=${home}`);
    await field(page).fill("hasło");
    await hit(page, /^Hasło/).click();
    await expect(page).toHaveURL(/\/konto\?dom=.+#haslo$/);
  });
  await test.step("Puste pole: ostatnio otwierane, najnowsze pierwsze; znikają przy wylogowaniu", async () => {
    await open(page, `/?dom=${home}`);
    await expect(sheet(page).getByRole("heading", { name: "Ostatnio otwierane" })).toBeVisible();
    await expect(sheet(page).locator(".search-hit-title")).toHaveText([/^Hasło/, /sałat/i, /weterynarza/i, /karma/i, /sprawie/i]);
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toBeHidden();
    await page.locator(".shell-sidebar").getByRole("button", { name: "Wyloguj" }).click();
    await expect(page).toHaveURL(/\/logowanie$/);
    expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("life-os:szukaj")))).toEqual([]);
  });
});

test("ukończone zadanie, strona wyników z odświeżeniem i Wstecz, usunięta rzecz", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const home = await signUpWithHousehold(page);
  await add(page, "kup masło, zadzwonić do banku", 2);
  await page.goto(`/zadania?dom=${home}`);
  await page.getByRole("button", { name: "Ukończ zadanie Zadzwonić do banku" }).click();
  await expect(page.locator(".task-group-done")).toBeVisible();

  await open(page, `/przepisy?dom=${home}`);
  await field(page).fill("bank");
  await expect(hit(page, /Zadzwonić do banku/)).toContainText("zrobione dziś");
  await field(page).press("Enter");
  await expect(page).toHaveURL(`/szukaj?dom=${home}&q=bank`);
  const input = page.getByRole("main").getByRole("searchbox");
  await expect(input).toHaveValue("bank");
  await input.fill("masło");
  await expect(hit(page, /masło/)).toBeVisible();
  await expect(page).toHaveURL(new RegExp("q=mas%C5%82o$"));
  await page.reload();
  await expect(input).toHaveValue("masło");
  await hit(page, /masło/).click();
  await expect(page.locator(".shopping-row")).toBeFocused();
  await page.goBack();
  await expect(input).toHaveValue("masło");
  await expect(hit(page, /masło/)).toBeVisible();
  await input.fill("banku");
  await hit(page, /Zadzwonić do banku/).click();
  await expect(page.getByRole("heading", { name: "Ukończone zadanie" })).toBeVisible();
  await expect(page.locator(".task-alone .task-row-details")).toHaveAttribute("open", "");
  await expect(page.getByRole("button", { name: "Przywróć zadanie Zadzwonić do banku" })).toHaveCount(1);

  await page.goto(`/zakupy?dom=${home}&wynik=zakup-00000000-0000-4000-8000-000000000000`);
  await expect(page.getByText("Tej rzeczy już tu nie ma.")).toBeVisible();
});

test("telefon: brak wyników prowadzi do „Dodaj”, bez sieci mówi o połączeniu, fokus wraca", async ({ page, context }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const home = await signUpWithHousehold(page);
  await add(page, "kup mleko", 1);
  await page.goto(`/zakupy?dom=${home}`);
  await expect(page.locator(".shell-add kbd")).toHaveCount(1);
  const button = page.locator(".shell-topbar-search");
  await button.click();
  await expect(field(page)).toBeFocused();
  for (const target of await sheet(page).locator("button, input:not([type=hidden])").all()) expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
  const box = (await sheet(page).boundingBox())!;
  expect([box.x, box.y, box.width, box.height]).toEqual([0, 0, 320, 640]);

  await context.setOffline(true);
  await field(page).fill("mleko");
  await expect(sheet(page).getByRole("alert")).toContainText("Brak połączenia");
  await context.setOffline(false);
  await expect(hit(page, /mleko/)).toBeVisible();

  await field(page).fill("naprawić rower");
  await expect(sheet(page).getByRole("status")).toHaveText("Brak wyników dla „naprawić rower”.");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await sheet(page).getByRole("button", { name: "Dodaj „naprawić rower”" }).click();
  await expect(sheet(page)).toBeHidden();
  const capture = page.locator("dialog.capture-sheet");
  await expect(capture.getByRole("textbox", { name: "Co dodać?" })).toHaveValue("naprawić rower");
  await capture.getByRole("button", { name: "Zamknij" }).click();
  await expect(button).toBeFocused();

  // A "/" being written stays a character.
  await page.getByRole("main").getByRole("textbox").first().focus();
  await page.keyboard.press("/");
  await expect(sheet(page)).toBeHidden();
});

test("bez JavaScriptu: strona szuka, prowadzi do rzeczy i pokazuje wszystkie wyniki rodzaju", async ({ page, browser }) => {
  const home = await signUpWithHousehold(page);
  await add(page, "malować płot, malować bramę, malować drzwi, malować okna, malować ławkę", 5);
  const plain = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState(), viewport: { width: 390, height: 844 } });
  const plainPage = await plain.newPage();
  await plainPage.goto(`/zadania?dom=${home}`);
  await plainPage.locator(".shell-topbar-search").click();
  await expect(plainPage).toHaveURL(`/szukaj?dom=${home}`);
  await plainPage.getByRole("searchbox").fill("malowac");
  await plainPage.getByRole("button", { name: "Szukaj" }).click();
  await expect(plainPage.locator(".search-hit")).toHaveCount(4);
  await plainPage.getByRole("link", { name: /Pokaż wszystkie/ }).click();
  await expect(plainPage).toHaveURL(/rodzaj=zadania/);
  await expect(plainPage.locator(".search-hit")).toHaveCount(5);
  await plainPage.getByRole("link", { name: /bramę/ }).click();
  await expect(plainPage.locator(".task-row", { hasText: "bramę" }).locator(".task-row-details")).toHaveAttribute("open", "");
  await plain.close();
});
