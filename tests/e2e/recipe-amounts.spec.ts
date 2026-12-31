import { signUpWithHousehold } from "./signup";
import { expect, test, type Page } from "./test";
import { allSent } from "./shopping-list";

async function noHorizontalScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => window.innerWidth));
}

async function addToPantry(page: Page, text: string) {
  const form = page.getByRole("form", { name: "Szybkie dodawanie do zapasów" });
  const field = form.getByLabel("Dodaj do zapasów", { exact: true });
  await field.fill(text);
  await field.press("Enter");
  await expect(form.getByRole("status")).toHaveText("Dodano do zapasów.");
  await expect(field).toHaveValue("");
}

const ingredient = (page: Page, name: string) => page.locator(".recipe-ingredient-list > li").filter({ hasText: name });

test("miary przepisu a zapasy: opakowania, litry, szklanki, wielkość opakowania i braki na listę", async ({ page }) => {
  test.setTimeout(150_000);
  const householdId = await signUpWithHousehold(page);
  const pantryUrl = `/zapasy?dom=${householdId}`;

  await test.step("Szybkie dodawanie rozumie opakowania", async () => {
    await page.goto(pantryUrl);
    await addToPantry(page, "ryż 2 opak. po 500 g");
    await addToPantry(page, "mleko 2x1l");
    await addToPantry(page, "mąka 200 g");
    await addToPantry(page, "kasza bulgur 2 opak.");
    await expect(page.getByRole("button", { name: "ryż, 2 opak. po 500 g, razem 1 kg", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "mleko, 2 opak. po 1 l, razem 2 l", exact: true })).toBeVisible();
    // Another size is another batch of the same product.
    await addToPantry(page, "ryż 1 opak. po 1 kg");
    await page.getByRole("button", { name: "ryż, 3 opak., razem 2 kg", exact: true }).click();
    const batches = page.getByRole("list", { name: "Partie: ryż" }).getByRole("listitem");
    await expect(batches).toHaveCount(2);
    await batches.filter({ hasText: "po 1 kg" }).getByRole("button", { name: /^Edytuj partię/ }).click();
    await page.getByText("Usuń partię", { exact: true }).click();
    await page.getByRole("button", { name: "Tak, usuń" }).click();
    await expect(page.getByRole("button", { name: "ryż, 2 opak. po 500 g, razem 1 kg", exact: true })).toBeVisible();
  });

  let recipeUrl = "";
  await test.step("Strona przepisu mówi, co jest w domu, dla wybranej liczby porcji", async () => {
    await page.goto(`/przepisy/nowy?dom=${householdId}`);
    const form = page.getByRole("form", { name: "Nowy przepis" });
    await form.getByLabel("Nazwa przepisu").fill("Zapiekanka z kaszą");
    await form.getByLabel("Porcje").fill("2");
    await form.getByLabel("Lista składników").fill("300 g ryżu\n500 ml mleka\n2 szklanki mąki\n200 g kaszy bulgur\n100 g sera\n1 cebula");
    await form.getByRole("button", { name: "Rozpoznaj i dodaj" }).click();
    await form.getByRole("button", { name: "Zapisz przepis" }).click();
    await expect(page).toHaveURL(/\/przepisy\/[0-9a-f-]{36}/);
    recipeUrl = page.url();

    await expect(ingredient(page, "ryżu")).toContainText("w domu 2 opak. po 500 g");
    await expect(ingredient(page, "mleka")).toContainText("w domu 2 opak. po 1 l");
    await expect(ingredient(page, "mąki")).toContainText("masz ok. 1¼ szkl. z 2 szkl.");
    await expect(ingredient(page, "kaszy")).toContainText("w domu 2 opak., nie wiadomo, ile w środku");
    await expect(ingredient(page, "sera")).toContainText("brak w zapasach");

    const more = page.getByRole("group", { name: "Liczba porcji" }).getByRole("button", { name: "Więcej porcji" });
    for (let servings = 2; servings < 8; servings += 1) await more.click();
    await expect(ingredient(page, "ryżu")).toContainText("masz 1000 g z 1200 g");
    await page.setViewportSize({ width: 390, height: 844 });
    await noHorizontalScroll(page);
    await page.setViewportSize({ width: 1280, height: 900 });
  });

  await test.step("Podana wielkość opakowania odpowiada na pytanie", async () => {
    await page.reload();
    await ingredient(page, "kaszy").getByRole("link", { name: "Podaj wielkość opakowania (kaszy bulgur)" }).click();
    await expect(page).toHaveURL(new RegExp(`/zapasy\\?dom=${householdId}`));
    const row = page.getByRole("button", { name: "kasza bulgur, 2 opak.", exact: true });
    if (await row.getAttribute("aria-expanded") !== "true") await row.click();
    await page.getByRole("button", { name: /^Edytuj partię: kasza bulgur/ }).click();
    const editor = page.getByRole("form", { name: "Edytuj partię: kasza bulgur" });
    await editor.getByLabel("Ile ma opakowanie").fill("400");
    await editor.getByLabel("Jednostka opakowania").selectOption("g");
    await editor.getByRole("button", { name: "Zapisz" }).click();
    await expect(page.getByRole("button", { name: "kasza bulgur, 2 opak. po 400 g, razem 800 g", exact: true })).toBeVisible();
    await page.goto(recipeUrl);
    await expect(ingredient(page, "kaszy")).toContainText("w domu 2 opak. po 400 g");
  });

  await test.step("„Z tego, co mam” porównuje ilości, a arkusz zaznacza to, czego nie ma dość", async () => {
    await page.goto(`/przepisy?dom=${householdId}&widok=z-zapasow`);
    const card = page.getByRole("article", { name: "Zapiekanka z kaszą" });
    await expect(card).toContainText("Masz w domu 3 z 6 składników");
    await expect(card).toContainText("Brakuje: sera, cebula");
    await expect(card).toContainText("Za mało: mąki (masz ok. 1¼ szkl. z 2 szkl.)");
    await card.getByRole("link", { name: /^Dodaj braki do listy zakupów/ }).click();
    const sheet = page.getByRole("form", { name: "Dodaj do listy zakupów" });
    for (const name of ["ryżu", "mleka", "kaszy bulgur"]) await expect(sheet.getByLabel(`Kup: ${name}`)).not.toBeChecked();
    for (const name of ["mąki", "sera", "cebula"]) await expect(sheet.getByLabel(`Kup: ${name}`)).toBeChecked();
    // Only what is missing, as one buys it.
    await expect(sheet.getByRole("listitem").filter({ hasText: "ok. 1¼ szkl." }).locator(".list-sheet-amount")).toHaveText("1 szkl.");
    await sheet.getByRole("button", { name: "Dodaj 3 pozycje do listy" }).click();
    await expect(sheet.getByText("Dodano 3 pozycje z przepisu „Zapiekanka z kaszą”.")).toBeVisible();
  });

  await test.step("„Tydzień na listę” odejmuje opakowania i proponuje całe sztuki", async () => {
    await page.goto(`/jadlospis?dom=${householdId}`);
    await page.getByRole("button", { name: "Dodaj danie" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: /Zapiekanka z kaszą/ }).click();
    await dialog.getByRole("radio", { name: "Obiad" }).check();
    await dialog.getByRole("button", { name: "Więcej porcji" }).click();
    await dialog.getByRole("button", { name: "Dodaj do jadłospisu" }).click();
    await expect(dialog).toHaveCount(0);
    // The week shows the dish before it is saved.
    await expect(page.locator(".plan-entry")).toBeVisible();
    await expect(page.getByRole("group", { name: "Tydzień" })).not.toHaveAttribute("aria-busy", "true");
    await page.reload();
    await page.getByText("Do listy zakupów", { exact: true }).click();
    const sheet = page.getByRole("form", { name: "Tydzień do listy zakupów" });
    const row = (name: string) => sheet.locator(".week-list-row").filter({ has: page.getByLabel(`Kup: ${name}`, { exact: true }) });
    await expect(row("ryż")).toContainText("potrzeba 450 g · w zapasach 1000 g");
    await expect(sheet.getByLabel("Kup: ryż")).not.toBeChecked();
    // One and a half are needed, two are bought.
    await expect(sheet.getByLabel("Kup: cebula")).toBeChecked();
    await expect(sheet.getByLabel("Ilość: cebula")).toHaveValue("2");
  });

  await test.step("Przeniesienie z listy podpowiada ostatnią wielkość opakowania", async () => {
    await page.goto(`/zakupy?dom=${householdId}`);
    const field = page.getByRole("form", { name: "Dodaj do listy zakupów" }).getByRole("textbox");
    await field.fill("kasza bulgur 1 opak.");
    await field.press("Enter");
    await page.getByRole("button", { name: "kasza bulgur, 1 opak.", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Kupione (1)" })).toBeVisible();
    await allSent(page);
    await page.reload();
    await page.getByRole("heading", { name: "Kupione (1)" }).click();
    await page.getByText("Przenieś do zapasów", { exact: true }).click();
    const sheet = page.getByRole("form", { name: "Przenieś do zapasów" });
    await expect(sheet.getByLabel("Ile ma opakowanie: kasza bulgur")).toHaveValue("400");
    await expect(sheet.getByLabel("Jednostka opakowania: kasza bulgur")).toHaveValue("g");
    // Kilograms come in no packages.
    await sheet.getByLabel("Jednostka: kasza bulgur").selectOption("kg");
    await expect(sheet.getByLabel("Ile ma opakowanie: kasza bulgur")).toHaveCount(0);
    await sheet.getByLabel("Jednostka: kasza bulgur").selectOption("opak");
    await sheet.getByRole("button", { name: "Przenieś 1 pozycję" }).click();
    await expect(page.getByText("Przeniesiono 1 pozycję do zapasów.")).toBeVisible();
    await page.goto(pantryUrl);
    await expect(page.getByRole("button", { name: "kasza bulgur, 3 opak. po 400 g, razem 1,2 kg", exact: true })).toBeVisible();
  });
});
