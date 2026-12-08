import { randomUUID } from "node:crypto";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const fixture = path.join(__dirname, "..", "fixtures", "jadlospis-przyklad.json");
const week = "2026-W51";
const weekName = "14–20 grudnia 2026";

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

const source = (page: Page) => page.getByRole("form", { name: "Plik jadłospisu" });
const preview = (page: Page) => page.getByRole("form", { name: "Podgląd importu" });
const previewMeal = (page: Page, title: string) => preview(page).locator(".import-meal").filter({ hasText: title });
const done = (page: Page) => page.getByRole("region", { name: "Import zakończony" });
const entries = (page: Page) => page.getByRole("group", { name: "Tydzień" }).locator(".plan-entry");
const cell = (page: Page, label: string) => page.getByRole("group", { name: label, exact: true });
const titles = (page: Page, label: string) => cell(page, label).locator(".plan-entry-title");

async function uploadFixture(page: Page, importUrl: string) {
  await page.goto(importUrl);
  await source(page).getByLabel("Plik JSON").setInputFiles(fixture);
  await source(page).getByRole("button", { name: "Pokaż podgląd" }).click();
  await expect(preview(page).getByRole("heading", { name: "Podgląd" })).toBeVisible();
}

test("import jadłospisu: błędy, podgląd, odznaczony przepis, powtórka, zastąpienie i bez JS", async ({ page, browser }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/logowanie");
  await signup(page, "Ola testowa", `meal-plan-import-${randomUUID()}@example.test`);
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();

  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Import tygodnia");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  const householdId = new URL(page.url()).searchParams.get("dom")!;
  const importUrl = `/jadlospis/import?dom=${householdId}`;
  const weekUrl = `/jadlospis?dom=${householdId}&tydzien=${week}`;

  await test.step("Przepis, który gospodarstwo już ma", async () => {
    await page.goto(`/przepisy/nowy?dom=${householdId}`);
    const form = page.getByRole("form", { name: "Nowy przepis" });
    await form.getByLabel("Nazwa przepisu").fill("Pieczony łosoś");
    await form.getByLabel("Porcje").fill("2");
    await form.getByLabel("Lista składników").fill("300 g łososia");
    await form.getByRole("button", { name: "Rozpoznaj i dodaj" }).click();
    await form.getByLabel("Przygotowanie").fill("Upiecz.");
    await form.getByRole("button", { name: "Zapisz przepis" }).click();
    await expect(page).toHaveURL(/\/przepisy\/[0-9a-f-]{36}/);
  });

  await test.step("„Importuj” w nagłówku jadłospisu prowadzi do importu", async () => {
    await page.goto(`/jadlospis?dom=${householdId}`);
    await page.getByRole("link", { name: "Importuj" }).click();
    await expect(page).toHaveURL(new RegExp(`/jadlospis/import\\?dom=${householdId}$`));
    await expect(page.getByRole("heading", { name: "Import jadłospisu" })).toBeVisible();
  });

  await test.step("Wklejony JSON z błędami pokazuje polskie komunikaty i zostaje w polu", async () => {
    const pasted = page.getByLabel("Wklej JSON");
    await pasted.fill('{ "format": "life-os/jadlospis", "version": 1, ');
    await source(page).getByRole("button", { name: "Pokaż podgląd" }).click();
    await expect(source(page).getByRole("alert")).toContainText("JSON ma nieprawidłową składnię.");

    const broken = JSON.stringify({
      format: "life-os/jadlospis", version: 1,
      days: [{ date: "2026-12-14", meals: [{ slot: "lunch", title: "Kanapki" }, { slot: "obiad", recipe: "Nieznany gulasz" }] }],
    });
    await pasted.fill(broken);
    await source(page).getByRole("button", { name: "Pokaż podgląd" }).click();
    const alert = source(page).getByRole("alert");
    await expect(alert).toContainText("Plik ma błędy");
    await expect(alert).toContainText("Dzień 2026-12-14, posiłek 1 (slot): Dozwolone wartości to sniadanie, obiad, kolacja i przekaska.");
    await expect(pasted).toHaveValue(broken);

    // References are checked once the file itself is valid.
    await pasted.fill(broken.replace('"lunch"', '"kolacja"'));
    await source(page).getByRole("button", { name: "Pokaż podgląd" }).click();
    await expect(alert).toContainText("Dzień 2026-12-14, posiłek 2: brak przepisu „Nieznany gulasz” w pliku i w książce przepisów.");
    await noHorizontalScroll(page, 1280);
  });

  let firstKey = "";
  await test.step("Podgląd pliku: dni, znaczniki przepisów i nowe przepisy", async () => {
    await uploadFixture(page, importUrl);
    await expect(preview(page)).toContainText("7 dni · 10 dań · 3 nowe przepisy");
    await expect(preview(page).getByRole("region", { name: `Tydzień ${weekName}` })).toBeVisible();
    await expect(previewMeal(page, "Zupa krem z dyni").first()).toContainText("nowy przepis");
    await expect(previewMeal(page, "Zupa krem z dyni").first()).toContainText("2 porcje");
    await expect(previewMeal(page, "Pieczony łosoś")).toContainText("z książki przepisów");
    await expect(previewMeal(page, "Grzanki z serem")).toContainText("bez przepisu");
    await expect(previewMeal(page, "Grzanki z serem")).toContainText("Upiecz razem z dynią");
    await expect(preview(page).locator(".import-day").filter({ hasText: "Piątek, 18 grudnia" })).toContainText("Bez dań");

    const recipes = preview(page).getByRole("group", { name: "Nowe przepisy" });
    await expect(recipes.getByRole("checkbox")).toHaveCount(3);
    await expect(recipes.getByRole("checkbox", { name: /Zupa krem z dyni.*4 składniki · 4 porcje/ })).toBeChecked();
    await expect(recipes).toContainText("Dania z odznaczonego przepisu zapiszą się jako same nazwy");
    await expect(recipes.getByRole("listitem").filter({ hasText: "Pieczony łosoś" })).toContainText("Jest już w książce przepisów; dania użyją tego przepisu.");
    await expect(preview(page).getByRole("radio")).toHaveCount(0);
    await noHorizontalScroll(page, 1280);

    await recipes.getByRole("checkbox", { name: /Makaron z pieczarkami/ }).uncheck();
    firstKey = await preview(page).locator('input[name="requestKey"]').inputValue();
    await preview(page).getByRole("button", { name: "Zatwierdź import" }).click();
    await expect(done(page).getByRole("status")).toContainText("Zaimportowano 10 dań");
  });

  await test.step("Tydzień na planszy; odznaczony przepis zostawił same nazwy", async () => {
    await done(page).getByRole("link", { name: `Otwórz tydzień ${weekName}` }).click();
    await expect(page).toHaveURL(new RegExp(`tydzien=${week}`));
    await expect(entries(page)).toHaveCount(10);
    await expect(titles(page, "Poniedziałek, obiad")).toHaveText(["Zupa krem z dyni", "Grzanki z serem"]);
    await expect(cell(page, "Poniedziałek, obiad").getByRole("link", { name: "Zupa krem z dyni" })).toBeVisible();
    await expect(cell(page, "Wtorek, obiad").getByRole("link", { name: "Pieczony łosoś" })).toBeVisible();
    const pasta = cell(page, "Środa, obiad");
    await expect(pasta.locator(".plan-entry-title")).toHaveText(["Makaron z pieczarkami"]);
    await expect(pasta.getByRole("link", { name: "Makaron z pieczarkami" })).toHaveCount(0);

    await page.goto(`/przepisy?dom=${householdId}`);
    await expect(page.getByRole("link", { name: /Zupa krem z dyni/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Owsianka z jabłkiem/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Makaron z pieczarkami/ })).toHaveCount(0);
  });

  await test.step("Powtórne zatwierdzenie tego samego podglądu nie dubluje dań", async () => {
    await uploadFixture(page, importUrl);
    await expect(preview(page).getByRole("group", { name: "W tych dniach są już dania" })).toContainText("Poniedziałek, 14 grudnia: 3 dania");
    await preview(page).locator('input[name="requestKey"]').evaluate((input: HTMLInputElement, key) => { input.value = key; }, firstKey);
    await preview(page).getByRole("button", { name: "Zatwierdź import" }).click();
    await expect(done(page).getByRole("status")).toHaveText("Ten import był już zapisany.");
    await done(page).getByRole("link", { name: "Otwórz jadłospis" }).click();
    await page.goto(weekUrl);
    await expect(entries(page)).toHaveCount(10);
  });

  await test.step("„Zastąp dania w tych dniach” podmienia plan; telefon 360 px bez przewijania w bok", async () => {
    await page.setViewportSize({ width: 360, height: 800 });
    await uploadFixture(page, importUrl);
    await noHorizontalScroll(page, 360);
    const recipes = preview(page).getByRole("group", { name: "Nowe przepisy" });
    await expect(recipes.getByRole("checkbox")).toHaveCount(1);
    await expect(recipes.getByRole("checkbox", { name: /Makaron z pieczarkami/ })).toBeChecked();
    await expect(previewMeal(page, "Zupa krem z dyni").first()).toContainText("z książki przepisów");
    await preview(page).getByRole("radio", { name: "Zastąp dania w tych dniach" }).check();
    await preview(page).getByRole("button", { name: "Zatwierdź import" }).click();
    await expect(done(page).getByRole("status")).toContainText("Zaimportowano 10 dań");
    await noHorizontalScroll(page, 360);

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(weekUrl);
    await expect(entries(page)).toHaveCount(10);
    await expect(titles(page, "Poniedziałek, obiad")).toHaveText(["Zupa krem z dyni", "Grzanki z serem"]);
    await expect(cell(page, "Środa, obiad").getByRole("link", { name: "Makaron z pieczarkami" })).toBeVisible();
  });

  await test.step("Bez JavaScriptu: plik → podgląd → dopisanie", async () => {
    const noScript = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() });
    const plain = await noScript.newPage();
    await uploadFixture(plain, importUrl);
    await expect(previewMeal(plain, "Pieczony łosoś")).toContainText("z książki przepisów");
    await expect(preview(plain).getByRole("radio", { name: "Dopisz do istniejących dań" })).toBeChecked();
    await preview(plain).getByRole("button", { name: "Zatwierdź import" }).click();
    await expect(done(plain).getByRole("status")).toContainText("Zaimportowano 10 dań");
    await done(plain).getByRole("link", { name: `Otwórz tydzień ${weekName}` }).click();
    await expect(entries(plain)).toHaveCount(20);
    await expect(titles(plain, "Poniedziałek, obiad")).toHaveText(["Zupa krem z dyni", "Grzanki z serem", "Zupa krem z dyni", "Grzanki z serem"]);
    await noScript.close();
  });
});
