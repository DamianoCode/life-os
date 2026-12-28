import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

async function signup(page: Page, name: string, email: string) {
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill(name);
  await page.getByLabel("Adres e-mail").fill(email);
  await page.getByLabel("Hasło").fill(randomUUID());
  await page.getByRole("button", { name: "Utwórz konto" }).click();
}

async function noHorizontalScroll(page: Page, width: number) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
}

async function createRecipe(page: Page, householdId: string, title: string, servings: number, ingredients: string, atHome?: string) {
  await page.goto(`/przepisy/nowy?dom=${householdId}`);
  const form = page.getByRole("form", { name: "Nowy przepis" });
  await form.getByLabel("Nazwa przepisu").fill(title);
  await form.getByLabel("Porcje").fill(String(servings));
  await form.getByLabel("Lista składników").fill(ingredients);
  await form.getByRole("button", { name: "Rozpoznaj i dodaj" }).click();
  if (atHome) await form.getByLabel(`zwykle w domu (${atHome})`).check();
  await form.getByLabel("Przygotowanie").fill("Ugotuj.");
  await form.getByRole("button", { name: "Zapisz przepis" }).click();
  await expect(page).toHaveURL(/\/przepisy\/[0-9a-f-]{36}/);
  return new URL(page.url()).pathname;
}

/** Plans a recipe for today (the add sheet starts on today in the current week). */
async function planToday(page: Page, recipe: string, slot: string, servings: string, steps: number) {
  await page.getByRole("button", { name: "Dodaj danie" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: new RegExp(recipe) }).click();
  await dialog.getByRole("radio", { name: slot }).check();
  const button = dialog.getByRole("button", { name: steps < 0 ? "Mniej porcji" : "Więcej porcji" });
  for (let step = 0; step < Math.abs(steps); step += 1) await button.click();
  await expect(dialog.getByLabel("Porcje", { exact: true })).toHaveText(servings);
  await dialog.getByRole("button", { name: "Dodaj do jadłospisu" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Tydzień" })).not.toHaveAttribute("aria-busy", "true");
}

const weekSheet = (page: Page) => page.getByRole("form", { name: "Tydzień do listy zakupów" });
const row = (page: Page, name: string) => weekSheet(page).locator(".week-list-row").filter({ has: page.getByLabel(`Kup: ${name}`) });
const entry = (page: Page, title: string) => page.locator(".plan-entry").filter({ hasText: title });

async function openSheet(page: Page) {
  await page.getByText("Do listy zakupów", { exact: true }).click();
  await expect(weekSheet(page).getByRole("heading", { name: "Tydzień na listę" })).toBeVisible();
}

test("jadłospis → zakupy: tydzień na listę ze scaleniem, zapasami, odmową powtórki, bez JS i karta na Pulpicie", async ({ page, browser }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/logowanie");
  await signup(page, "Ewa testowa", `meal-plan-shopping-${randomUUID()}@example.test`);
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();

  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Kuchnia na tydzień");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  const householdId = new URL(page.url()).searchParams.get("dom")!;
  const planUrl = `/jadlospis?dom=${householdId}`;
  const listUrl = `/zakupy?dom=${householdId}`;

  await test.step("Pusty tydzień nie ma czego dodać", async () => {
    await page.goto(planUrl);
    await openSheet(page);
    await expect(weekSheet(page)).toContainText("W tym tygodniu nie ma dań z przepisów.");
    await expect(weekSheet(page).getByRole("button", { name: "Zaznacz składniki" })).toBeDisabled();
    await weekSheet(page).getByRole("button", { name: "Zamknij" }).click();
  });

  await test.step("Przepisy z dynią; zupa pamięta, że „dyni” kupuje się jako „dynia”", async () => {
    const soupUrl = await createRecipe(page, householdId, "Zupa krem z dyni", 4, "800 g dyni\n1 łyżka soli", "soli");
    await createRecipe(page, householdId, "Curry z dynią", 2, "300 g dynia\n200 ml mleczka kokosowego");

    // The shopping name is remembered from a recipe's own "Dodaj do listy zakupów"; that item then leaves the list.
    await page.goto(soupUrl);
    await page.getByText("Dodaj do listy zakupów", { exact: true }).click();
    const recipeSheet = page.getByRole("form", { name: "Dodaj do listy zakupów" });
    await recipeSheet.getByLabel("Nazwa na liście: dyni").fill("dynia");
    await expect(recipeSheet.getByLabel("zapamiętaj nazwę (dyni)")).toBeChecked();
    await recipeSheet.getByRole("button", { name: "Dodaj 1 pozycję do listy" }).click();
    await expect(recipeSheet.locator(".list-sheet-notice")).toBeVisible();
    await page.goto(listUrl);
    await page.getByRole("button", { name: "Edytuj: dynia" }).click();
    await page.getByRole("button", { name: "Usuń z listy" }).click();
    await expect(page.getByRole("heading", { name: "Lista jest pusta" })).toBeVisible();
  });

  await test.step("W zapasach jest pół kilo dyni", async () => {
    await page.goto(`/zapasy?dom=${householdId}`);
    const form = page.getByRole("form", { name: "Szybkie dodawanie do zapasów" });
    const field = form.getByLabel("Dodaj do zapasów", { exact: true });
    await field.fill("dynia 500 g");
    await field.press("Enter");
    await expect(form.getByRole("status")).toHaveText("Dodano do zapasów.");
  });

  await test.step("Dziś: zupa na 2 porcje i curry na 4", async () => {
    await page.goto(planUrl);
    await planToday(page, "Zupa krem z dyni", "Obiad", "2 porcje", -2);
    await planToday(page, "Curry z dynią", "Kolacja", "4 porcje", 2);
  });

  // A second tab opened before the add: it still shows the week as not yet on the list.
  const stale = await page.context().newPage();
  await stale.setViewportSize({ width: 1280, height: 900 });
  await stale.goto(planUrl);
  await openSheet(stale);

  await test.step("Arkusz: jedna scalona dynia, zapasy odjęte, sól zwykle w domu", async () => {
    await page.reload();
    await openSheet(page);
    const sheet = weekSheet(page);
    await expect(sheet.getByLabel("Uwzględnij zapasy")).toBeChecked();
    await expect(sheet.getByLabel("Uwzględnij już dodane")).not.toBeChecked();
    await expect(sheet.locator(".week-list-row")).toHaveCount(3);
    await expect(sheet.getByLabel(/^Kup: dyni$/)).toHaveCount(0);
    // 800 g for 4 → 400 g for 2, plus 300 g for 2 → 600 g for 4: 1000 g, of which 500 g is at home.
    await expect(sheet.getByLabel("Kup: dynia")).toBeChecked();
    await expect(sheet.getByLabel("Ilość: dynia")).toHaveValue("500");
    await expect(sheet.getByLabel("Jednostka: dynia")).toHaveValue("g");
    await expect(row(page, "dynia")).toContainText("potrzeba 1000 g · w zapasach 500 g");
    await expect(row(page, "dynia")).toContainText("z: Zupa krem z dyni, Curry z dynią");
    await expect(sheet.getByLabel("Kup: sól")).not.toBeChecked();
    await expect(row(page, "sól")).toContainText("zwykle w domu");
    await expect(sheet.getByLabel("Ilość: mleczka kokosowego")).toHaveValue("400");
    await expect(row(page, "mleczka kokosowego")).toContainText("z: Curry z dynią");
    await expect(sheet.getByText("Zaznaczone: 2")).toBeVisible();

    // Without the pantry the whole amount is proposed; back on, the shortfall again.
    await sheet.getByLabel("Uwzględnij zapasy").uncheck();
    await expect(sheet.getByLabel("Ilość: dynia")).toHaveValue("1");
    await expect(sheet.getByLabel("Jednostka: dynia")).toHaveValue("kg");
    await expect(row(page, "dynia")).not.toContainText("w zapasach");
    await sheet.getByLabel("Uwzględnij zapasy").check();
    await expect(sheet.getByLabel("Ilość: dynia")).toHaveValue("500");

    await sheet.getByRole("button", { name: "Dodaj 2 pozycje do listy" }).click();
    await expect(sheet.getByRole("status")).toContainText("Dodano 2 pozycje do listy zakupów.");
    await expect(sheet.getByRole("link", { name: "Przejdź do listy" })).toHaveAttribute("href", listUrl);
    // Everything planned is on the list now: nothing new to offer.
    await expect(sheet).toContainText("Dania z tego tygodnia są już na liście zakupów.");
    await sheet.getByRole("button", { name: "Zamknij" }).click();
    await expect(entry(page, "Zupa krem z dyni").getByText("na liście")).toBeVisible();
    await expect(entry(page, "Curry z dynią").getByText("na liście")).toBeVisible();

    await page.goto(listUrl);
    await expect(page.getByRole("button", { name: "dynia, 500 g" })).toBeVisible();
    await expect(page.getByRole("button", { name: "mleczka kokosowego, 400 ml" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^sól/ })).toHaveCount(0);
  });

  await test.step("Ponowne dodanie tego samego tygodnia jest odrzucane, chyba że zaznaczono „Uwzględnij już dodane”", async () => {
    const sheet = weekSheet(stale);
    await sheet.getByRole("button", { name: "Dodaj 2 pozycje do listy" }).click();
    await expect(sheet.getByRole("alert")).toContainText(
      "Ten tydzień jest już na liście zakupów. Zaznacz „Uwzględnij już dodane”, aby dodać ponownie.");
    await stale.close();
    await page.reload();
    await expect(page.getByRole("button", { name: "dynia, 500 g" })).toBeVisible();
    await expect(page.getByRole("button", { name: "mleczka kokosowego, 400 ml" })).toBeVisible();

    await page.goto(planUrl);
    await openSheet(page);
    const fresh = weekSheet(page);
    await expect(fresh).toContainText("Dania z tego tygodnia są już na liście zakupów.");
    await fresh.getByLabel("Uwzględnij już dodane").check();
    await expect(fresh.getByLabel("Ilość: dynia")).toHaveValue("500");
    await fresh.getByRole("button", { name: "Dodaj 2 pozycje do listy" }).click();
    await expect(fresh.getByRole("status")).toContainText("Dodano 2 pozycje do listy zakupów.");
    await page.goto(listUrl);
    await expect(page.getByRole("button", { name: "dynia, 1000 g" })).toBeVisible();
    await expect(page.getByRole("button", { name: "mleczka kokosowego, 800 ml" })).toBeVisible();
  });

  await test.step("Bez JavaScriptu dodaje domyślny wybór: tylko nowe danie", async () => {
    await page.goto(planUrl);
    await planToday(page, "Curry z dynią", "Śniadanie", "2 porcje", 0);
    const noScript = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() });
    try {
      const plain = await noScript.newPage();
      await plain.goto(planUrl);
      await plain.getByText("Do listy zakupów", { exact: true }).click();
      const sheet = weekSheet(plain);
      // 300 g of pumpkin is covered by the pantry, so only the coconut milk is ticked.
      await expect(sheet.getByLabel("Kup: dynia")).not.toBeChecked();
      // Covered by the pantry: ticking it would buy what the meal needs, not 0.
      await expect(sheet.getByLabel("Ilość: dynia")).toHaveValue("300");
      await expect(sheet.getByLabel("Kup: mleczka kokosowego")).toBeChecked();
      await sheet.getByRole("button", { name: "Dodaj 1 pozycję do listy" }).click();
      await expect(plain.locator(".week-list-outcome")).toContainText("Dodano 1 pozycję do listy zakupów.");
      await plain.goto(listUrl);
      await expect(plain.getByRole("button", { name: "mleczka kokosowego, 1000 ml" })).toBeVisible();
      await expect(plain.getByRole("button", { name: "dynia, 1000 g" })).toBeVisible();
    } finally {
      await noScript.close();
    }
  });

  await test.step("Telefon 360 px: arkusz bez przewijania w bok", async () => {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto(planUrl);
    await noHorizontalScroll(page, 360);
    await openSheet(page);
    await weekSheet(page).getByLabel("Uwzględnij już dodane").check();
    await expect(row(page, "dynia")).toContainText("w zapasach 500 g");
    await noHorizontalScroll(page, 360);
    await weekSheet(page).getByRole("button", { name: "Zamknij" }).click();
  });

  await test.step("Pulpit: karta „Dziś w jadłospisie”", async () => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/?dom=${householdId}`);
    const main = page.getByRole("main");
    await main.getByText("Dostosuj", { exact: true }).click();
    const editor = page.getByRole("form", { name: "Dostosuj Pulpit" });
    await editor.getByRole("checkbox", { name: "Dziś w jadłospisie" }).check();
    await editor.getByRole("button", { name: "Zapisz układ" }).click();
    await expect(editor.getByRole("status")).toHaveText("Zapisano układ Pulpitu.");
    await editor.getByRole("button", { name: "Zamknij" }).click();

    const widget = page.getByRole("region", { name: "Dziś w jadłospisie" });
    await expect(widget.getByRole("heading", { level: 3 })).toHaveText(["Śniadanie", "Obiad", "Kolacja"]);
    await expect(widget.getByRole("link", { name: "Zupa krem z dyni" })).toHaveAttribute("href", /\/przepisy\/[0-9a-f-]{36}$/);
    await expect(widget.locator("li").filter({ hasText: "Zupa krem z dyni" })).toContainText("2 porcje");
    await expect(widget.locator("li").filter({ hasText: "Zupa krem z dyni" })).toContainText("na liście");
    await expect(widget.getByRole("link", { name: /Cały tydzień/ })).toHaveAttribute("href", planUrl);
  });
});
