import { expect, test, type Page } from "./test";
import { signUpWithHousehold } from "./signup";
import { syntheticPng, withExifOrientation } from "./synthetic-image";
import { watchViolations } from "./violations";

const png = (width: number, height: number) => ({ name: "danie.png", mimeType: "image/png", buffer: syntheticPng(width, height) });
/** The picker itself is the browser's; the hidden field behind the button takes the file. */
const choose = (page: Page, file: { name: string; mimeType: string; buffer: Buffer }) => page.locator("[data-photo-input]").setInputFiles(file);
const photo = (page: Page) => page.getByRole("img", { name: /^Zdjęcie dania/ });
const natural = (page: Page, selector: string) => page.locator(selector).first().evaluate(async (image: HTMLImageElement) => {
  await image.decode();
  return { width: image.naturalWidth, height: image.naturalHeight };
});
const addressOf = async (page: Page) => (await photo(page).getAttribute("src"))!;

async function addRecipe(page: Page, household: string, title: string) {
  await page.goto(`/przepisy/nowy?dom=${household}`);
  await page.getByLabel("Nazwa przepisu").fill(title);
  await page.getByRole("button", { name: "Zapisz przepis" }).click();
  await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
  return new URL(page.url()).pathname;
}

test("zdjęcie w formularzu: dodanie, widok w listach i jadłospisie, zamiana i usunięcie, bez naruszeń CSP", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const violations = await watchViolations(page);
  const household = await signUpWithHousehold(page);
  const dom = `dom=${encodeURIComponent(household)}`;

  await page.goto(`/przepisy/nowy?${dom}`);
  await page.getByLabel("Nazwa przepisu").fill("Zupa ze zdjęciem");
  const field = page.getByRole("group", { name: /^Zdjęcie/ });
  await choose(page, png(2400, 1800));
  await expect(field.getByRole("img", { name: "Podgląd wybranego zdjęcia" })).toBeVisible();
  // Changed one's mind, then chose again.
  await field.getByRole("button", { name: "Usuń zdjęcie" }).click();
  await expect(field.getByRole("img")).toHaveCount(0);
  await expect(field.getByRole("button", { name: "Dodaj zdjęcie" })).toBeFocused();
  await choose(page, png(2400, 1800));
  await expect(field.getByText("Zdjęcie zapisze się razem z przepisem.")).toBeVisible();
  await page.getByRole("button", { name: "Zapisz przepis" }).click();
  await expect(page.getByRole("heading", { name: "Zupa ze zdjęciem", level: 1 })).toBeVisible();
  const recipe = new URL(page.url()).pathname;
  expect(await natural(page, ".recipe-photo")).toEqual({ width: 1200, height: 900 });
  await expect(photo(page)).toHaveAttribute("alt", "Zdjęcie dania: Zupa ze zdjęciem");
  const first = await addressOf(page);

  await test.step("miniatura na liście, w „Z tego, co mam”, w jadłospisie i na Pulpicie", async () => {
    await page.goto(`/przepisy?${dom}`);
    expect(await natural(page, ".recipe-card img")).toEqual({ width: 320, height: 240 });
    await expect(page.locator(".recipe-card img")).toHaveAttribute("alt", "");
    await page.goto(`/jadlospis?${dom}`);
    expect(await natural(page, ".plan-recipe img")).toEqual({ width: 320, height: 240 });
    await page.getByRole("button", { name: "Dodaj do…: Zupa ze zdjęciem" }).click();
    await page.getByRole("button", { name: "Dodaj do jadłospisu" }).click();
    await expect(page.locator(".plan-entry:not([data-pending]) img")).toBeVisible();
    expect(await natural(page, ".plan-entry img")).toEqual({ width: 320, height: 240 });
    await page.goto(`/?${dom}`);
    await page.getByRole("main").getByText("Dostosuj", { exact: true }).click();
    await page.getByRole("checkbox", { name: /^Dziś w jadłospisie/ }).check();
    await page.getByRole("button", { name: /^Zapisz/ }).click();
    await expect(page.locator(".pulpit-meals img")).toBeVisible();
    expect(await natural(page, ".pulpit-meals img")).toEqual({ width: 320, height: 240 });
  });

  await test.step("obcy i niezalogowany dostają 404, domownik zdjęcie do zachowania na tydzień", async () => {
    const own = await page.request.get(first);
    expect(own.status()).toBe(200);
    expect(own.headers()).toMatchObject({
      "content-type": "image/jpeg", "cache-control": "private, max-age=604800, immutable", "cross-origin-resource-policy": "same-origin", "x-content-type-options": "nosniff",
    });
    expect(own.headers()).not.toHaveProperty("content-security-policy");
    const context = await browser.newContext();
    try {
      const other = await context.newPage();
      expect((await other.request.get(first)).status()).toBe(404);
      await signUpWithHousehold(other);
      for (const address of [first, first.replace("/duze", "/male")]) expect((await other.request.get(address)).status()).toBe(404);
    } finally {
      await context.close();
    }
  });

  await test.step("edycja bez ruszania zdjęcia, zamiana, przywrócenie i usunięcie", async () => {
    await page.goto(`${recipe}/edytuj`);
    await expect(field.getByRole("img", { name: "Obecne zdjęcie przepisu" })).toBeVisible();
    await page.getByLabel("Porcje").fill("6");
    await page.getByRole("button", { name: "Zapisz zmiany" }).click();
    await expect(photo(page)).toBeVisible();
    expect(await addressOf(page)).toBe(first);

    await page.goto(`${recipe}/edytuj`);
    // On a phone the preview is as wide as the fields and shows the large photo; the buttons fit a finger.
    const size = page.viewportSize()!;
    await page.setViewportSize({ width: 390, height: 844 });
    const [preview, title] = [await field.getByRole("img").boundingBox(), await page.getByLabel("Nazwa przepisu").boundingBox()];
    expect(Math.abs(preview!.width - title!.width)).toBeLessThanOrEqual(1);
    expect(preview!.width / preview!.height).toBeCloseTo(4 / 3, 1);
    expect(await natural(page, ".recipe-photo-preview img")).toEqual({ width: 1200, height: 900 });
    for (const name of ["Zmień zdjęcie", "Usuń zdjęcie"]) expect((await field.getByRole("button", { name }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await choose(page, png(900, 1600));
    // Another shape of photo, the same place.
    await expect(field.getByRole("img", { name: "Podgląd wybranego zdjęcia" })).toBeVisible();
    expect(await field.getByRole("img").boundingBox()).toMatchObject({ width: preview!.width, height: preview!.height });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.setViewportSize(size);
    await page.getByRole("button", { name: "Zapisz zmiany" }).click();
    await expect(photo(page)).toHaveAttribute("height", "1200");
    expect(await natural(page, ".recipe-photo")).toEqual({ width: 675, height: 1200 });
    expect((await page.request.get(first)).status()).toBe(404);

    await page.goto(`${recipe}/edytuj`);
    await field.getByRole("button", { name: "Usuń zdjęcie" }).click();
    await expect(field.getByText("Zdjęcie zniknie po zapisaniu przepisu.")).toBeVisible();
    await field.getByRole("button", { name: "Przywróć poprzednie" }).click();
    await expect(field.getByRole("img", { name: "Obecne zdjęcie przepisu" })).toBeVisible();
    await field.getByRole("button", { name: "Usuń zdjęcie" }).click();
    await page.getByRole("button", { name: "Zapisz zmiany" }).click();
    await expect(page.getByRole("button", { name: "Dodaj zdjęcie" })).toBeVisible();
    await expect(photo(page)).toHaveCount(0);
  });
  expect(violations).toEqual([]);
});

test("„Dodaj zdjęcie” na stronie przepisu zapisuje od razu, na telefonie i obrócone jak trzeba", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const violations = await watchViolations(page);
  const household = await signUpWithHousehold(page);
  await addRecipe(page, household, "Kotlety");
  const add = page.getByRole("button", { name: "Dodaj zdjęcie" });
  await expect(add).toBeEnabled();
  expect((await add.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  // Something that is not a picture says so and can be tried again.
  await choose(page, { name: "notatka.jpg", mimeType: "image/jpeg", buffer: Buffer.from("to nie jest zdjęcie") });
  await expect(page.locator("main").getByRole("alert")).toContainText("Nie udało się otworzyć tego pliku");

  // As phones store it: sideways, with a note which way to turn it.
  const sideways = Buffer.from(await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [1600, 1200];
    canvas.getContext("2d")!.fillRect(0, 0, 800, 1200);
    return canvas.toDataURL("image/jpeg").split(",")[1];
  }), "base64");
  await choose(page, { name: "kotlety.jpg", mimeType: "image/jpeg", buffer: withExifOrientation(sideways, 6) });
  await expect(photo(page)).toBeVisible();
  expect(await natural(page, ".recipe-photo")).toEqual({ width: 900, height: 1200 });
  expect((await page.request.get(await addressOf(page))).ok()).toBe(true);
  expect(await (await page.request.get(await addressOf(page))).body().then((bytes) => bytes.includes("Exif"))).toBe(false);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.reload();
  await expect(photo(page)).toBeVisible();
  expect(violations).toEqual([]);
});

test("nieudany zapis zostawia wpisany przepis i wybrane zdjęcie", async ({ page }) => {
  const household = await signUpWithHousehold(page);
  await page.goto(`/przepisy/nowy?dom=${household}`);
  await page.getByLabel("Nazwa przepisu").fill("Gulasz");
  await page.getByLabel("Przygotowanie").fill("Duś długo.");
  await choose(page, png(1600, 1200));
  const preview = page.getByRole("img", { name: "Podgląd wybranego zdjęcia" });
  await expect(preview).toBeVisible();

  const save = page.getByRole("button", { name: "Zapisz przepis" });
  const alert = page.getByRole("form", { name: "Nowy przepis" }).getByRole("alert");
  const failing = (answer: "abort" | 500) => page.route("**/przepisy/nowy**", (route) => route.request().method() !== "POST" ? route.fallback()
    : answer === "abort" ? route.abort() : route.fulfill({ status: 500, contentType: "text/plain", body: "awaria" }));
  for (const answer of ["abort", 500] as const) {
    await failing(answer);
    await save.click();
    await expect(alert.filter({ hasText: "Nie udało się zapisać." })).toBeVisible();
    await page.unroute("**/przepisy/nowy**");
    await expect(page.getByLabel("Nazwa przepisu")).toHaveValue("Gulasz");
    await expect(page.getByLabel("Przygotowanie")).toHaveValue("Duś długo.");
    await expect(preview).toBeVisible();
  }
  // Refused by the server because of a field.
  await page.getByLabel("Porcje").fill("0");
  await save.click();
  await expect(page.getByText("Podaj liczbę porcji od 1 do 50.")).toBeVisible();
  await expect(preview).toBeVisible();
  await page.getByLabel("Porcje").fill("2");
  await save.click();
  await expect(photo(page)).toBeVisible();
});

test("bez JavaScriptu przepis zapisuje się jak dotąd, a edycja zostawia zdjęcie", async ({ page, browser }) => {
  const household = await signUpWithHousehold(page);
  const recipe = await addRecipe(page, household, "Placki");
  await expect(page.getByRole("button", { name: "Dodaj zdjęcie" })).toBeEnabled();
  await choose(page, png(1200, 900));
  await expect(photo(page)).toBeVisible();
  const address = await addressOf(page);
  const context = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() });
  try {
    const plain = await context.newPage();
    await plain.goto(`${recipe}/edytuj`);
    await expect(plain.getByRole("group", { name: /^Zdjęcie/ })).toBeHidden();
    await plain.getByLabel("Nazwa przepisu").fill("Placki bez skryptów");
    await plain.getByRole("button", { name: "Zapisz zmiany" }).click();
    await expect(plain.getByRole("heading", { name: "Placki bez skryptów", level: 1 })).toBeVisible();
    expect(await addressOf(plain)).toBe(address);
  } finally {
    await context.close();
  }
});
