import type { Locator } from "@playwright/test";
import { expect, test, type Page } from "./test";
import { boughtHeading, openList, tick } from "./shopping-list";
import { signUpWithHousehold } from "./signup";

const box = async (target: Locator) => (await target.boundingBox())!;
const noHorizontalScroll = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

/** The pantry counts days in Warsaw, so the test does too. */
function warsawDay(offset: number): string {
  const date = new Date(`${new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Warsaw" }).format(new Date())}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

async function addToPantry(page: Page, text: string, expiresOn = "") {
  const form = page.getByRole("form", { name: "Szybkie dodawanie do zapasów" });
  await form.getByLabel("Termin").fill(expiresOn);
  const field = form.getByLabel("Dodaj do zapasów", { exact: true });
  await field.fill(text);
  await field.press("Enter");
  await expect(field).toHaveValue("");
  await expect(form.getByLabel("Termin")).toHaveValue("");
}

test("Zakupy na szerokim ekranie: działy w dwóch kolumnach w kolejności sklepu, „Kupione” obok, na telefonie jedna kolumna", async ({ page, browserName }) => {
  test.slow();
  await page.setViewportSize({ width: 1733, height: 900 });
  await openList(page, ["pomidory 1 kg", "chleb", "mleko 2 l", "ryż 1 kg", "proszek do prania", "banany"]);
  await tick(page, "banany");
  await expect(boughtHeading(page, 1)).toBeVisible();
  const aisles = page.locator(".shopping-aisle");
  await expect(aisles.getByRole("heading")).toHaveText(["Warzywa i owoce", "Pieczywo", "Nabiał", "Produkty suche", "Chemia i dom"]);
  const boxes = async () => Promise.all((await aisles.all()).map(box));

  await test.step("Dwie kolumny: najpierw cała lewa, potem prawa", async () => {
    const places = await boxes();
    const columns = [...new Set(places.map(({ x }) => Math.round(x)))];
    expect(columns).toHaveLength(2);
    expect(columns[0]).toBeLessThan(columns[1]);
    for (const [index, place] of places.entries()) {
      const next = places[index + 1];
      if (next && Math.round(next.x) === Math.round(place.x)) expect(next.y).toBeGreaterThan(place.y);
      else if (next) expect(next.x).toBeGreaterThan(place.x);
      // The amount stays near its name.
      expect(place.width).toBeLessThan(704);
    }
    const [list, bought] = [await box(page.locator(".shopping-board")), await box(page.locator(".shopping-aside-bottom"))];
    expect(bought.x).toBeGreaterThan(list.x + list.width);
    expect(bought.y).toBeLessThan(list.y + list.height);
    await noHorizontalScroll(page);
  });

  await test.step("Otwarta edycja nie przenosi działów między kolumnami", async () => {
    const before = (await boxes()).map(({ x }) => Math.round(x));
    await page.getByRole("button", { name: "Edytuj: pomidory" }).click();
    await expect(page.getByRole("form", { name: "Edytuj pozycję pomidory" })).toBeVisible();
    expect((await boxes()).map(({ x }) => Math.round(x))).toEqual(before);
    await page.getByRole("button", { name: "Edytuj: pomidory" }).click();
  });

  // Safari's Tab key passes over buttons unless the person turns that on.
  if (browserName !== "webkit") {
    await test.step("Tab idzie działami, a nie wierszami w poprzek", async () => {
      await page.getByRole("button", { name: "pomidory, 1 kg", exact: true }).focus();
      for (const name of ["chleb", "mleko, 2 l", "ryż, 1 kg", "proszek do prania"]) {
        await page.keyboard.press("Tab");
        await page.keyboard.press("Tab");
        await expect(page.getByRole("button", { name, exact: true })).toBeFocused();
      }
    });
  }

  await test.step("Telefon: jedna kolumna, „Kupione” pod listą", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    expect(new Set((await boxes()).map(({ x }) => Math.round(x))).size).toBe(1);
    const [list, bought] = [await box(page.locator(".shopping-board")), await box(page.locator(".shopping-aside-bottom"))];
    expect(bought.y).toBeGreaterThanOrEqual(list.y + list.height);
    await noHorizontalScroll(page);
  });
});

test("Zapasy: na telefonie trzy kończące się i „Pokaż wszystkie”, w przeglądzie jednostka obok liczby", async ({ page }) => {
  test.slow();
  const householdId = await signUpWithHousehold(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/zapasy?dom=${householdId}`);
  for (const [index, text] of ["jogurt 3 szt", "śmietana 1 szt", "twaróg 300 g", "mleko 2 l"].entries()) await addToPantry(page, text, warsawDay(index + 1));
  await addToPantry(page, "makaron 2,5 opak. po 500 g");
  const expiring = page.getByRole("region", { name: "Termin się kończy" });

  await test.step("Trzy najpilniejsze, reszta po dotknięciu, a Lodówka na pierwszym ekranie", async () => {
    await expect(expiring.getByRole("listitem")).toHaveCount(3);
    expect((await box(page.getByRole("heading", { name: "Lodówka" }))).y).toBeLessThan(700);
    await expiring.getByRole("button", { name: "Pokaż wszystkie (4)" }).click();
    await expect(expiring.getByRole("listitem")).toHaveCount(4);
    const recipes = expiring.getByRole("link", { name: "Przepisy z tym produktem: mleko" });
    await expect(recipes).toHaveAttribute("href", /widok=z-zapasow&produkt=mleko/);
    const target = await box(recipes);
    expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(44);
    await expiring.getByRole("button", { name: "Pokaż mniej" }).click();
    await expect(expiring.getByRole("listitem")).toHaveCount(3);
    await noHorizontalScroll(page);
  });

  await test.step("Jedna partia bez zdania o kolejności partii", async () => {
    await page.getByRole("button", { name: /^makaron, / }).click();
    await expect(page.getByRole("list", { name: "Partie: makaron" })).toBeVisible();
    await expect(page.getByText("najpierw te z najbliższym terminem")).toHaveCount(0);
  });

  await test.step("Szeroki ekran: kończące się obok listy, wszystkie", async () => {
    await page.setViewportSize({ width: 1733, height: 900 });
    await expect(expiring.getByRole("listitem")).toHaveCount(4);
    const [list, side] = [await box(page.locator(".pantry-board")), await box(expiring)];
    expect(side.x).toBeGreaterThan(list.x + list.width);
  });

  await page.goto(`/zapasy/przeglad?dom=${householdId}`);
  for (const width of [1733, 390, 360]) {
    await test.step(`Przegląd ${width} px: „opak.” nie zasłania liczby`, async () => {
      await page.setViewportSize({ width, height: 844 });
      const field = page.getByLabel("Ilość: makaron");
      await expect(field).toHaveValue("2,5");
      const [input, unit] = [await box(field), await box(page.locator(".pantry-review-amount", { has: field }).getByText("opak."))];
      expect(unit.x).toBeGreaterThanOrEqual(input.x + input.width);
      await noHorizontalScroll(page);
    });
  }
  await page.setViewportSize({ width: 1318, height: 900 });
  await expect(page.getByRole("button", { name: "Zapisz przegląd" })).toBeInViewport();
});

test("formularz przepisu na telefonie: składnik to jedna linia, pola po dotknięciu, błędna ilość otwiera wiersz", async ({ page }) => {
  const householdId = await signUpWithHousehold(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/przepisy/nowy?dom=${householdId}`);
  const form = page.getByRole("form", { name: "Nowy przepis" });
  await form.getByLabel("Nazwa przepisu").fill("Zupa dyniowa");
  await form.getByLabel(/^Lista składników/).fill("400 ml mleka kokosowego\n1 kg dyni\nsól (do smaku)");
  await form.getByRole("button", { name: "Rozpoznaj i dodaj" }).click();

  const milk = form.getByRole("button", { name: "400 ml mleka kokosowego" });
  await expect(milk).toHaveAttribute("aria-expanded", "false");
  await expect(form.getByLabel("Ilość składnika 1")).toBeHidden();
  for (const row of await form.locator(".ingredient-row").all()) expect((await box(row)).height).toBeLessThan(70);

  await milk.click();
  await form.getByLabel("Ilość składnika 1").fill("dużo");
  await form.getByRole("button", { name: "dużo ml mleka kokosowego" }).click();
  await expect(form.getByLabel("Ilość składnika 1")).toBeHidden();
  await page.getByRole("button", { name: "Zapisz przepis" }).click();
  await expect(form.getByLabel("Ilość składnika 1")).toBeFocused();
  await form.getByLabel("Ilość składnika 1").fill("200");

  await form.getByRole("button", { name: "Dodaj składnik" }).click();
  await expect(form.getByLabel("Składnik 4", { exact: true })).toBeFocused();
  await form.getByLabel("Składnik 4", { exact: true }).fill("imbir");
  await noHorizontalScroll(page);
  await page.getByRole("button", { name: "Zapisz przepis" }).click();
  await expect(page.getByRole("heading", { name: "Zupa dyniowa" })).toBeVisible();
  await expect(page.getByText("imbir", { exact: true })).toBeVisible();

  await page.goto(`/przepisy?dom=${householdId}`);
  for (const width of [390, 1024, 1318]) {
    await page.setViewportSize({ width, height: 844 });
    const title = await box(page.getByRole("heading", { name: "Przepisy", exact: true }));
    // On a phone "Dodaj przepis" floats above the bar.
    for (const name of ["Dodaj z linku", ...(width > 832 ? ["Dodaj przepis"] : [])]) {
      const action = await box(page.getByRole("main").getByRole("link", { name, exact: true }));
      expect(action.y, `${name}, ${width} px`).toBeLessThan(title.y + title.height);
    }
    await noHorizontalScroll(page);
  }
});
