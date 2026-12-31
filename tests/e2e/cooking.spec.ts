import { contrastStates, weakContrast } from "./contrast";
import { signUpWithHousehold } from "./signup";
import { expect, test, type Page } from "./test";

const sheet = (page: Page) => page.getByRole("dialog");
const row = (page: Page, name: string) => sheet(page).locator(".cook-row").filter({ has: page.locator(".cook-row-name", { hasText: name }) });
const amount = (page: Page, name: string) => row(page, name).getByLabel(/^Ile zeszło/);

/** A household with some things at home and a recipe for 2 that needs them. Returns both ids. */
async function kitchen(page: Page) {
  const household = await signUpWithHousehold(page);
  await page.goto(`/zapasy?dom=${household}`);
  const pantry = page.getByRole("form", { name: "Szybkie dodawanie do zapasów" });
  for (const text of ["ryż 2 opak. po 500 g", "masło 100 g", "makaron 2 opak.", "sól 1 kg", "oliwa 1 l"]) {
    await pantry.getByLabel("Dodaj do zapasów", { exact: true }).fill(text);
    await page.keyboard.press("Enter");
    await expect(pantry.getByLabel("Dodaj do zapasów", { exact: true })).toHaveValue("");
  }
  await page.goto(`/przepisy/nowy?dom=${household}`);
  const form = page.getByRole("form", { name: "Nowy przepis" });
  await form.getByLabel("Nazwa przepisu").fill("Ryż z niczym");
  await form.getByLabel("Porcje").fill("2");
  await form.getByLabel("Lista składników").fill("300 g ryżu\n150 g masła\n250 g makaronu\n2 pory\nsól do smaku");
  await form.getByRole("button", { name: "Rozpoznaj i dodaj" }).click();
  await form.getByRole("button", { name: "Zapisz przepis" }).click();
  await expect(page).toHaveURL(/\/przepisy\/[0-9a-f-]{36}/);
  return { household, recipe: new URL(page.url()).pathname };
}

const openPantry = (page: Page, household: string) => page.goto(`/zapasy?dom=${household}`);
const product = (page: Page, name: string) => page.locator("main li").filter({ hasText: name }).first();

test("ugotowane z przepisu: podgląd, wielkość opakowania, zapis i cofnięcie", async ({ page }) => {
  test.setTimeout(90_000);
  const { household, recipe } = await kitchen(page);

  await test.step("arkusz mówi, co zejdzie, a czego nie ruszy", async () => {
    await page.getByRole("link", { name: "Ugotowane", exact: true }).click();
    await expect(sheet(page).getByRole("heading", { name: "Ugotowane" })).toBeVisible();
    await expect(row(page, "ryżu")).toContainText("300 g z 2 opak. po 500 g, zostanie 1,4 opak.");
    await expect(row(page, "masła")).toContainText("100 g z 100 g, nic nie zostanie");
    await expect(row(page, "masła")).toContainText("brakło 50 g");
    await expect(row(page, "pory")).toContainText("brak w zapasach");
    await expect(row(page, "pory").getByRole("checkbox")).toHaveCount(0);
    await expect(row(page, "sól").getByRole("checkbox")).not.toBeChecked();
    await expect(row(page, "makaronu").getByRole("checkbox")).not.toBeChecked();
    await expect(row(page, "makaronu")).toContainText("nie wiadomo, ile w środku");
    await expect(sheet(page).getByRole("button", { name: "Ugotowane, odejmij 2 składniki" })).toBeEnabled();
  });

  await test.step("odpowiedź o opakowaniu, poprawka ilości i porcje przeliczają wiersze", async () => {
    await row(page, "makaronu").getByLabel(/^Ile ma opakowanie/).fill("500");
    await row(page, "makaronu").getByLabel(/^Jednostka opakowania/).selectOption("g");
    await expect(row(page, "makaronu").getByRole("checkbox")).toBeChecked();
    await expect(row(page, "makaronu")).toContainText("250 g z 2 opak. po 500 g, zostanie 1½ opak.");
    await sheet(page).getByRole("button", { name: "Więcej porcji" }).click();
    await expect(amount(page, "ryżu")).toHaveValue("450");
    await sheet(page).getByRole("button", { name: "Mniej porcji" }).click();
    await amount(page, "ryżu").fill("dużo");
    await expect(sheet(page).getByText("Popraw ilość: ryżu.")).toBeVisible();
    await amount(page, "ryżu").fill("250");
    await expect(row(page, "ryżu")).toContainText("250 g z 2 opak. po 500 g, zostanie 1½ opak.");
    await row(page, "masła").getByRole("checkbox").uncheck();
    await expect(row(page, "masła")).toContainText("w domu 100 g, nic nie zejdzie");
  });

  await test.step("po zapisie widać, co zeszło, a zapasy się zgadzają", async () => {
    await sheet(page).getByRole("button", { name: "Ugotowane, odejmij 2 składniki" }).click();
    await expect(sheet(page).getByRole("heading", { name: /^Ugotowane \d+ / })).toBeVisible();
    await expect(sheet(page).locator(".cooked-taken li")).toHaveText(["ryż½ opak. po 500 g", "makaron½ opak. po 500 g"]);
    await sheet(page).getByRole("link", { name: "Zamknij" }).click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`${recipe}$`));
    await expect(page.getByRole("link", { name: /^ostatnio ugotowane \d+ / })).toBeVisible();
    await openPantry(page, household);
    await expect(product(page, "ryż")).toContainText("1½ opak.");
    await expect(product(page, "makaron")).toContainText("1½ opak.");
    await expect(product(page, "masło")).toContainText("100 g");
  });

  await test.step("cofnięcie później, ze strony przepisu", async () => {
    await page.goto(recipe);
    await page.getByRole("link", { name: /^ostatnio ugotowane/ }).click();
    await sheet(page).getByRole("button", { name: "Cofnij ugotowanie" }).click();
    await expect(sheet(page).locator(".form-notice")).toHaveText("Cofnięto. Składniki wróciły do zapasów.");
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
    await expect(page.getByRole("link", { name: /^ostatnio ugotowane/ })).toHaveCount(0);
    await openPantry(page, household);
    await expect(product(page, "ryż")).toContainText("2 opak.");
  });
});

test("ugotowane z jadłospisu: pastylka, jeden raz, bez składników na liście zakupów, fokus wraca", async ({ page }) => {
  test.setTimeout(90_000);
  const { household } = await kitchen(page);
  await page.goto(`/jadlospis?dom=${household}`);
  await page.getByRole("button", { name: /^Dodaj danie/ }).first().click();
  await sheet(page).getByRole("button", { name: /Ryż z niczym/ }).click();
  await sheet(page).getByRole("button", { name: "Dodaj do jadłospisu" }).click();
  const menu = page.getByRole("button", { name: "Opcje: Ryż z niczym" });
  await expect(menu).toBeEnabled();

  await menu.click();
  await sheet(page).getByRole("link", { name: "Ugotowane" }).click();
  await expect(sheet(page)).toHaveCount(1);
  // Meanwhile somebody else uses some rice: nothing is saved and the sheet shows what is there now.
  const other = await page.context().newPage();
  await openPantry(other, household);
  await other.getByRole("button", { name: "Zmniejsz: ryż" }).click();
  await expect(product(other, "ryż")).toContainText("1 opak.");
  await other.close();
  await sheet(page).getByRole("button", { name: /^Ugotowane, odejmij/ }).click();
  await expect(sheet(page).getByRole("alert")).toContainText("Ktoś zmienił w międzyczasie zapasy");
  await expect(row(page, "ryżu")).toContainText("300 g z 1 opak. po 500 g, zostanie 0,4 opak.");
  await sheet(page).getByRole("button", { name: /^Ugotowane, odejmij/ }).click();
  await expect(sheet(page).getByRole("heading", { name: /^Ugotowane \d+ / })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  await expect(page.locator(".plan-entry .plan-cooked")).toHaveText("ugotowane");

  await page.getByText("Do listy zakupów", { exact: true }).click();
  await expect(page.getByText("Wszystkie dania z przepisów w tym tygodniu są już ugotowane", { exact: false })).toBeVisible();
  await page.keyboard.press("Escape");

  // On a slow connection the sheet is asked for again before closing it has reached the address.
  const reopen = async () => {
    await menu.click();
    await sheet(page).getByRole("link", { name: "Ugotowane: zobacz lub cofnij" }).click();
    await expect(sheet(page).getByRole("button", { name: "Cofnij ugotowanie" })).toBeVisible();
  };
  await reopen();
  await page.route(/\/jadlospis\?/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue().catch(() => {});
  });
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  await reopen();
  await expect(sheet(page)).toHaveCount(1);
  await page.unroute(/\/jadlospis\?/);
  await sheet(page).getByRole("button", { name: "Cofnij ugotowanie" }).click();
  await expect(sheet(page).locator(".form-notice")).toHaveText("Cofnięto. Składniki wróciły do zapasów.");
  await expect(row(page, "ryżu")).toContainText("300 g z 1 opak. po 500 g");
});

test("bez JavaScriptu arkusz otwiera się, zapisuje i cofa; na telefonie wysuwa się od dołu", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const { recipe } = await kitchen(page);
  const context = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState(), viewport: { width: 390, height: 844 } });
  const plain = await context.newPage();
  await plain.goto(recipe);
  await plain.getByRole("link", { name: "Ugotowane", exact: true }).click();
  const box = (await sheet(plain).boundingBox())!;
  expect(Math.round(box.y + box.height)).toBe(844);
  expect(box.width).toBe(390);
  await sheet(plain).getByRole("button", { name: /^Ugotowane, odejmij/ }).click();
  await expect(sheet(plain).getByRole("heading", { name: /^Ugotowane \d+ / })).toBeVisible();
  await sheet(plain).getByRole("button", { name: "Cofnij ugotowanie" }).click();
  await expect(sheet(plain).locator(".form-notice")).toHaveText("Cofnięto. Składniki wróciły do zapasów.");
  await sheet(plain).getByRole("link", { name: "Zamknij" }).click();
  await expect(sheet(plain)).toHaveCount(0);
  await context.close();
});

test("arkusz mieści się na telefonie, ma cele 44 px i czytelne kolory w obu motywach", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { recipe } = await kitchen(page);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.goto(`${recipe}?gotuj=2`);
    await expect(sheet(page).getByRole("heading", { name: "Ugotowane" })).toBeVisible();
    expect(await sheet(page).evaluate((dialog) => dialog.querySelector(".plan-sheet-body")!.scrollWidth - dialog.clientWidth)).toBeLessThanOrEqual(0);
    const small = await sheet(page).locator("button, a, select, label:has(input[type=checkbox]), input:not([type=hidden], [type=checkbox])")
      .evaluateAll((all) => all.filter((element) => element.getBoundingClientRect().height < 43.5).map((element) => element.outerHTML.slice(0, 120)));
    expect(small).toEqual([]);
    // All but the resting state are put on every element, so they come last on this page.
    for (const state of contrastStates) expect((await weakContrast(page, state)).map((line) => `${colorScheme} [${state}] ${line}`)).toEqual([]);
  }
});
