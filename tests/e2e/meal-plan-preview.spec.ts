import { contrastStates, weakContrast } from "./contrast";
import { signUpWithHousehold } from "./signup";
import { expect, test, type Page } from "./test";

const week = "2030-W10";
const drawer = (page: Page) => page.getByRole("dialog");
const dish = (page: Page) => page.locator(".plan-entry").getByRole("link", { name: "Placki z podglądu" });

const atHome = (page: Page) => page.locator(".recipe-ingredient-stock");

/** A household with flour and eggs at home and one recipe for 4, planned for Monday's lunch for 2; ends on that week. */
async function plannedDish(page: Page) {
  const household = await signUpWithHousehold(page);
  await page.goto(`/zapasy?dom=${household}`);
  const pantry = page.getByRole("form", { name: "Szybkie dodawanie do zapasów" });
  for (const text of ["mąka 250 g", "jajka 2 opak."]) {
    await pantry.getByLabel("Dodaj do zapasów", { exact: true }).fill(text);
    await page.keyboard.press("Enter");
    await expect(pantry.getByLabel("Dodaj do zapasów", { exact: true })).toHaveValue("");
  }
  await page.goto(`/przepisy/nowy?dom=${household}`);
  const form = page.getByRole("form", { name: "Nowy przepis" });
  await form.getByLabel("Nazwa przepisu").fill("Placki z podglądu");
  await form.getByLabel("Porcje").fill("4");
  await form.getByLabel("Lista składników").fill("400 g mąki\n2 jajka");
  await form.getByRole("button", { name: "Rozpoznaj i dodaj" }).click();
  await form.getByLabel("Przygotowanie").fill("Wymieszaj.\nUsmaż.");
  await form.getByRole("button", { name: "Zapisz przepis" }).click();
  await expect(page).toHaveURL(/\/przepisy\/[0-9a-f-]{36}/);
  // For the recipe's own 4 servings.
  await expect(atHome(page).first()).toHaveText("masz 250 g z 400 g");
  await page.goto(`/jadlospis?dom=${household}&tydzien=${week}`);
  await page.getByRole("button", { name: /^Dodaj danie/ }).first().click();
  await drawer(page).getByRole("button", { name: /Placki z podglądu/ }).click();
  await drawer(page).getByRole("radio", { name: "Poniedziałek, 4 marca" }).check();
  await drawer(page).getByRole("button", { name: "Mniej porcji" }).click();
  await drawer(page).getByRole("button", { name: "Mniej porcji" }).click();
  await drawer(page).getByRole("button", { name: "Dodaj do jadłospisu" }).click();
  await expect(dish(page)).toBeVisible();
  await expect(page.getByRole("group", { name: "Tydzień" })).not.toHaveAttribute("aria-busy", "true");
}

test("podgląd przepisu: składniki na porcje z planu, zmiana porcji, przeniesienie, fokus i zwykły link", async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1600, height: 900 });
  await plannedDish(page);
  const address = (await dish(page).getAttribute("href"))!;

  await test.step("klawiatura otwiera, Escape oddaje fokus daniu", async () => {
    await dish(page).focus();
    await page.keyboard.press("Enter");
    await expect(drawer(page).getByRole("heading", { name: "Placki z podglądu" })).toBeVisible();
    await expect(drawer(page).getByText("na 2 porcje")).toBeVisible();
    await expect(drawer(page).locator(".recipe-ingredient-amount")).toHaveText(["200 g", "1"]);
    await expect(atHome(page)).toHaveText(["w domu 250 g", /^w domu 2 opak\., nie wiadomo, ile w środku/]);
    await expect(drawer(page).getByRole("link", { name: /^Podaj wielkość opakowania/ })).toHaveAttribute("href", /^\/zapasy\?dom=.+#/);
    await expect(drawer(page).locator(".recipe-step-list > li")).toHaveCount(2);
    await expect(drawer(page).getByRole("link", { name: "Otwórz przepis" })).toHaveAttribute("href", address);
    expect((await drawer(page).boundingBox())!.width).toBeGreaterThanOrEqual(640);
    await page.keyboard.press("Escape");
    await expect(drawer(page)).toHaveCount(0);
    await expect(dish(page)).toBeFocused();
  });

  await test.step("porcje wracają do przepisu z nowymi ilościami", async () => {
    // Anywhere on the card, not only its title.
    await page.locator(".plan-entry-meta").click({ position: { x: 5, y: 5 } });
    await drawer(page).getByRole("button", { name: "Zmień porcje" }).click();
    await expect(drawer(page).getByRole("heading", { name: "Porcje" })).toBeFocused();
    await drawer(page).getByRole("button", { name: "Więcej porcji" }).click();
    await drawer(page).getByRole("button", { name: "Zapisz porcje" }).click();
    await expect(drawer(page).getByText("na 3 porcje")).toBeVisible();
    await expect(drawer(page).locator(".recipe-ingredient-amount").first()).toHaveText("300 g");
    await expect(atHome(page).first()).toHaveText("masz 250 g z 300 g");
  });

  await test.step("przeniesienie", async () => {
    await drawer(page).getByRole("button", { name: "Przenieś" }).click();
    await drawer(page).getByRole("radio", { name: "Środa, 6 marca" }).check();
    await drawer(page).getByRole("button", { name: "Przenieś: środa, obiad" }).click();
    await expect(page.getByRole("group", { name: "Środa, obiad", exact: true }).locator(".plan-entry")).toContainText("3 porcje");
    await expect(page.getByRole("button", { name: "Opcje: Placki z podglądu" })).toBeFocused();
    await expect(page.getByRole("group", { name: "Tydzień" })).not.toHaveAttribute("aria-busy", "true");
  });

  await test.step("zwinięty panel zostaje zwinięty po odświeżeniu", async () => {
    const panel = page.getByRole("complementary", { name: "Przepisy" });
    const before = (await page.locator(".plan-week").boundingBox())!.width;
    await panel.getByRole("button", { name: "Zwiń przepisy" }).click();
    await expect(panel).toBeHidden();
    await expect(page.getByRole("button", { name: "Przepisy", exact: true })).toBeFocused();
    expect((await page.locator(".plan-week").boundingBox())!.width).toBeGreaterThan(before + 200);
    await page.reload();
    await expect(panel).toBeHidden();
    await page.getByRole("button", { name: "Przepisy", exact: true }).click();
    await expect(panel).toBeVisible();
  });

  await test.step("nowa karta i strona bez JavaScriptu prowadzą do pełnego przepisu", async () => {
    const [tab] = await Promise.all([page.context().waitForEvent("page"), dish(page).click({ modifiers: ["ControlOrMeta"] })]);
    await expect(tab).toHaveURL(address);
    await tab.close();
    await expect(drawer(page)).toHaveCount(0);
    const context = await browser.newContext({ baseURL, javaScriptEnabled: false, storageState: await page.context().storageState() });
    const plain = await context.newPage();
    await plain.goto(page.url());
    await dish(plain).click();
    await expect(plain).toHaveURL(address);
    await expect(plain.getByRole("heading", { name: "Placki z podglądu", level: 1 })).toBeVisible();
    await context.close();
  });
});

test("podgląd na telefonie: ładowanie, błąd z ponowieniem, usunięty przepis i kontrast", async ({ page }) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await plannedDish(page);

  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/podglad", async (route) => { await held; await route.abort(); }, { times: 1 });
  await dish(page).click();
  await expect(drawer(page).getByRole("status")).toHaveText("Wczytuję przepis…");
  release();
  await expect(drawer(page).getByRole("alert")).toContainText("Nie udało się wczytać przepisu.");
  await drawer(page).getByRole("button", { name: "Spróbuj ponownie" }).click();
  await expect(drawer(page).locator(".recipe-ingredient-amount")).toHaveText(["200 g", "1"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  await drawer(page).getByRole("button", { name: "Zamknij" }).click();
  await page.route("**/podglad", (route) => route.fulfill({ status: 404, json: {} }), { times: 1 });
  await dish(page).click();
  await expect(drawer(page).getByRole("alert")).toContainText("Tego przepisu już nie ma");

  await drawer(page).getByRole("button", { name: "Zamknij" }).click();
  await dish(page).click();
  await expect(drawer(page).locator(".recipe-step-list")).toBeVisible();
  // Last: measuring the disabled state leaves the buttons disabled.
  const weak: string[] = [];
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    for (const state of contrastStates) weak.push(...(await weakContrast(page, state)).map((line) => `${colorScheme} [${state}] ${line}`));
  }
  expect(weak).toEqual([]);
});
