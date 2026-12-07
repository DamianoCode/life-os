import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { mailLink } from "./mailpit";

const invitationSubject = "Life OS — zaproszenie do gospodarstwa";
const verificationSubject = "Life OS — potwierdź adres e-mail";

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

function ingredientRow(page: Page, name: string) {
  return page.locator(".recipe-ingredient-list li").filter({ hasText: name });
}

test("przepisy: wklejanie składników, wyszukiwanie, porcje, edycja, drugi domownik i usuwanie", async ({ page, browser, request }) => {
  test.setTimeout(90_000);
  const ownerEmail = `recipes-${randomUUID()}@example.test`;
  const memberEmail = `recipes-member-${randomUUID()}@example.test`;

  await page.goto("/logowanie");
  await signup(page, "Iga testowa", ownerEmail);
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();

  await test.step("Bez gospodarstwa przepisy tylko zapraszają do jego utworzenia", async () => {
    await page.locator(".shell-sidebar").getByRole("link", { name: "Przepisy" }).click();
    await expect(page).toHaveURL("/przepisy");
    await expect(page.getByRole("heading", { name: "Przepisy są wspólne dla gospodarstwa" })).toBeVisible();
    await expect(page.getByRole("main").getByRole("link", { name: "Utwórz gospodarstwo" })).toHaveAttribute("href", "/gospodarstwo");
    await expect(page.getByRole("link", { name: "Dodaj przepis" })).toHaveCount(0);
    await expect(page.locator(".shell-sidebar").getByText("Zakupy")).toBeVisible();
    await expect(page.locator(".shell-sidebar").getByRole("link", { name: "Zakupy" })).toHaveCount(0);
    await page.goto("/przepisy/nowy");
    await expect(page.getByRole("heading", { name: "Przepisy są wspólne dla gospodarstwa" })).toBeVisible();
  });

  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Kuchnia testowa");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  const householdId = new URL(page.url()).searchParams.get("dom")!;
  const listUrl = `/przepisy?dom=${householdId}`;

  let recipeUrl = "";
  await test.step("Nowy przepis ze wklejonych składników", async () => {
    await page.goto(listUrl);
    await expect(page.getByRole("heading", { name: "Nie ma jeszcze przepisów" })).toBeVisible();
    await page.getByRole("link", { name: "Dodaj przepis" }).click();
    await expect(page).toHaveURL(`/przepisy/nowy?dom=${householdId}`);
    const form = page.getByRole("form", { name: "Nowy przepis" });
    await form.getByLabel("Nazwa przepisu").fill("Placki testowe");
    await form.getByLabel("Porcje").fill("4");
    await form.getByLabel("Czas").fill("30");
    await form.getByLabel("Lista składników").fill("200 g mąki\n2 łyżki oliwy\nsól do smaku");
    await form.getByRole("button", { name: "Rozpoznaj i dodaj" }).click();
    await expect(form.getByRole("status")).toHaveText("Dodano 3 składniki. Sprawdź je przed zapisaniem.");
    await expect(form.getByLabel("Ilość składnika 1")).toHaveValue("200");
    await expect(form.getByLabel("Jednostka składnika 1")).toHaveValue("g");
    await expect(form.getByLabel("Składnik 1", { exact: true })).toHaveValue("mąki");
    await expect(form.getByLabel("Jednostka składnika 2")).toHaveValue("lyzka");
    await expect(form.getByLabel("Ilość składnika 3")).toHaveValue("");
    await expect(form.getByLabel("Uwagi do składnika 3")).toHaveValue("do smaku");
    // Correct a row before saving: oil is usually at home, and salt goes first.
    await form.getByLabel("zwykle w domu (oliwy)").check();
    await form.getByRole("button", { name: "Przesuń wyżej: sól" }).click();
    await form.getByRole("button", { name: "Przesuń wyżej: sól" }).click();
    await expect(form.getByLabel("Składnik 1", { exact: true })).toHaveValue("sól");
    await form.getByRole("button", { name: "Przesuń niżej: sól" }).click();
    await form.getByRole("button", { name: "Przesuń niżej: sól" }).click();
    await form.getByLabel("Ilość składnika 1").fill("dużo");
    await form.getByLabel("Przygotowanie").fill("1. Wymieszaj mąkę z oliwą.\n2. Dopraw solą i smaż na złoto.");
    await form.getByRole("button", { name: "Zapisz przepis" }).click();
    await expect(form.getByText("Wpisz ilość liczbą")).toBeVisible();
    await expect(form.getByLabel("Ilość składnika 1")).toBeFocused();
    await form.getByLabel("Ilość składnika 1").fill("200");
    await form.getByRole("button", { name: "Zapisz przepis" }).click();
    await expect(page).toHaveURL(/\/przepisy\/[0-9a-f-]{36}/);
    recipeUrl = new URL(page.url()).pathname;
  });

  await test.step("Szczegóły: porcje przeliczają ilości, kroki są osobno", async () => {
    await expect(page.getByRole("heading", { name: "Placki testowe", level: 1 })).toBeVisible();
    await expect(page.getByRole("list", { name: "O przepisie" })).toContainText("4 porcje");
    await expect(page.getByRole("list", { name: "O przepisie" })).toContainText("30 min");
    await expect(ingredientRow(page, "mąki").locator(".recipe-ingredient-amount")).toHaveText("200 g");
    await expect(ingredientRow(page, "oliwy").locator(".recipe-ingredient-amount")).toHaveText("2 łyż.");
    await expect(ingredientRow(page, "oliwy").getByText("zwykle w domu")).toBeVisible();
    await expect(ingredientRow(page, "sól").locator(".recipe-ingredient-amount")).toHaveText("");
    await expect(ingredientRow(page, "sól")).toContainText("do smaku");
    const steps = page.locator(".recipe-step-list > li");
    await expect(steps).toHaveCount(2);
    await expect(steps.first()).toContainText("Wymieszaj mąkę z oliwą.");
    await expect(steps.first()).not.toContainText("1.");

    await page.getByRole("button", { name: "Więcej porcji" }).click();
    await page.getByRole("button", { name: "Więcej porcji" }).click();
    await expect(page.getByLabel("Porcje", { exact: true })).toHaveText("6 porcji");
    await expect(ingredientRow(page, "mąki").locator(".recipe-ingredient-amount")).toHaveText("300 g");
    await expect(ingredientRow(page, "oliwy").locator(".recipe-ingredient-amount")).toHaveText("3 łyż.");
    await expect(page.getByText("Przepis podaje ilości na 4 porcje.")).toBeVisible();
    await page.getByRole("button", { name: "Przywróć" }).click();
    await expect(ingredientRow(page, "mąki").locator(".recipe-ingredient-amount")).toHaveText("200 g");
  });

  await test.step("Lista i wyszukiwanie po nazwie oraz składniku", async () => {
    await page.getByRole("link", { name: "Przepisy", exact: true }).first().click();
    const card = page.getByRole("list", { name: "Przepisy" }).getByRole("link", { name: /Placki testowe/ });
    await expect(card).toContainText("4 porcje");
    await expect(card).toContainText("30 min");
    await expect(card).toContainText("3 składniki");
    const search = page.getByRole("searchbox", { name: "Szukaj przepisu lub składnika" });
    // An ingredient matches too, without case or Polish letters.
    await search.fill("OLIW");
    await page.getByRole("button", { name: "Szukaj" }).click();
    await expect(page).toHaveURL(/q=OLIW/);
    await expect(page.getByText("Wyniki dla „OLIW”: 1")).toBeVisible();
    await expect(page.getByRole("list", { name: "Przepisy" }).getByRole("link", { name: /Placki testowe/ })).toBeVisible();
    await search.fill("mąka");
    await search.press("Enter");
    await expect(page.getByRole("heading", { name: "Nic nie pasuje do „mąka”" })).toBeVisible();
    await search.fill("maki");
    await search.press("Enter");
    await expect(page.getByText("Wyniki dla „maki”: 1")).toBeVisible();
    await search.fill("pierogi");
    await search.press("Enter");
    await expect(page.getByRole("heading", { name: "Nic nie pasuje do „pierogi”" })).toBeVisible();
    await page.getByRole("link", { name: "Pokaż wszystkie przepisy" }).click();
    await expect(page).toHaveURL(listUrl);
  });

  await test.step("Edycja nazwy i składnika", async () => {
    await page.goto(recipeUrl);
    await page.getByRole("link", { name: "Edytuj" }).click();
    await expect(page).toHaveURL(`${recipeUrl}/edytuj`);
    const form = page.getByRole("form", { name: "Edytuj przepis" });
    await expect(form.getByLabel("Składnik 1", { exact: true })).toHaveValue("mąki");
    await expect(form.getByLabel("zwykle w domu (oliwy)")).toBeChecked();
    await form.getByLabel("Nazwa przepisu").fill("Placki z cukinii");
    await form.getByLabel("Ilość składnika 1").fill("250");
    await form.getByLabel("Składnik 1", { exact: true }).fill("mąki pszennej");
    await form.getByRole("button", { name: "Usuń składnik: sól" }).click();
    await form.getByRole("button", { name: "Dodaj składnik" }).click();
    await expect(form.getByLabel("Składnik 3", { exact: true })).toBeFocused();
    await form.getByLabel("Ilość składnika 3").fill("1,5");
    await form.getByLabel("Jednostka składnika 3").selectOption("szklanka");
    await form.getByLabel("Składnik 3", { exact: true }).fill("mleka");
    await form.getByRole("button", { name: "Zapisz zmiany" }).click();
    await expect(page).toHaveURL(new RegExp(`${recipeUrl}(\\?|$)`));
    await expect(page.getByRole("heading", { name: "Placki z cukinii", level: 1 })).toBeVisible();
    await expect(ingredientRow(page, "mąki pszennej").locator(".recipe-ingredient-amount")).toHaveText("250 g");
    await expect(ingredientRow(page, "mleka").locator(".recipe-ingredient-amount")).toHaveText("1½ szkl.");
    await expect(ingredientRow(page, "sól")).toHaveCount(0);
  });

  await test.step("Bez JavaScriptu formularz przyjmuje składniki jako tekst", async () => {
    const noScript = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() });
    try {
      const plain = await noScript.newPage();
      await plain.goto(`${recipeUrl}/edytuj`);
      const ingredientsText = plain.getByRole("textbox", { name: /^Składniki/ });
      await expect(ingredientsText).toHaveValue("250 g mąki pszennej\n2 łyż. oliwy\n1,5 szkl. mleka");
      await plain.goto(`/przepisy/nowy?dom=${householdId}`);
      await plain.getByLabel("Nazwa przepisu").fill("Jajecznica bez skryptów");
      await plain.getByLabel("Porcje").fill("2");
      await plain.getByRole("textbox", { name: /^Składniki/ }).fill("4 jajka\n1 łyżka masła");
      await plain.getByRole("button", { name: "Zapisz przepis" }).click();
      await expect(plain.getByRole("heading", { name: "Jajecznica bez skryptów", level: 1 })).toBeVisible();
      await expect(ingredientRow(plain, "jajka").locator(".recipe-ingredient-amount")).toHaveText("4");
      await expect(ingredientRow(plain, "masła").locator(".recipe-ingredient-amount")).toHaveText("1 łyż.");
    } finally {
      await noScript.close();
    }
  });

  await test.step("Drugi domownik widzi przepisy gospodarstwa na telefonie", async () => {
    await page.goto(`/gospodarstwo?dom=${householdId}`);
    await page.getByLabel("Adres e-mail domownika").fill(memberEmail);
    await page.getByRole("button", { name: "Wyślij zaproszenie" }).click();
    await expect(page.getByRole("status").getByText("Wysłano zaproszenie.")).toBeVisible();
    const invitation = await mailLink(request, memberEmail, invitationSubject);

    const memberContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    try {
      const member = await memberContext.newPage();
      await member.goto(invitation.url);
      await signup(member, "Olek testowy", memberEmail);
      await expect(member).toHaveURL(invitation.url);
      await member.getByRole("button", { name: "Wyślij link potwierdzający" }).click();
      const verification = await mailLink(request, memberEmail, verificationSubject);
      await member.goto(verification.url);
      await member.getByRole("button", { name: "Dołącz do gospodarstwa" }).click();
      await expect(member).not.toHaveURL(/zaproszenie/);

      await member.goto(listUrl);
      const card = member.getByRole("list", { name: "Przepisy" }).getByRole("link", { name: /Placki z cukinii/ });
      await expect(card).toBeVisible();
      await noHorizontalScroll(member, 390);
      await card.click();
      await expect(member.getByRole("heading", { name: "Placki z cukinii", level: 1 })).toBeVisible();
      await noHorizontalScroll(member, 390);
      await member.getByRole("link", { name: "Edytuj" }).click();
      await expect(member.getByRole("form", { name: "Edytuj przepis" }).getByLabel("Składnik 1", { exact: true })).toHaveValue("mąki pszennej");
      await noHorizontalScroll(member, 390);
      await member.setViewportSize({ width: 360, height: 780 });
      await noHorizontalScroll(member, 360);
      await member.goto(recipeUrl);
      await noHorizontalScroll(member, 360);
    } finally {
      await memberContext.close();
    }
  });

  await test.step("Usunięcie wymaga potwierdzenia", async () => {
    await page.goto(recipeUrl);
    await page.locator("summary", { hasText: "Usuń" }).click();
    const confirm = page.getByRole("form", { name: "Potwierdź usunięcie przepisu Placki z cukinii" });
    await confirm.getByRole("button", { name: "Anuluj" }).click();
    await expect(confirm).toBeHidden();
    await page.locator("summary", { hasText: "Usuń" }).click();
    await confirm.getByRole("button", { name: "Tak, usuń" }).click();
    await expect(page).toHaveURL(listUrl);
    await expect(page.getByRole("link", { name: /Placki z cukinii/ })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /Jajecznica bez skryptów/ })).toBeVisible();
    await page.goto(recipeUrl);
    await expect(page.getByText(/404|nie znaleziono|could not be found/i).first()).toBeVisible();
  });
});
