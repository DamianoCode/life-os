import { once } from "node:events";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { httpRelay } from "./extra-server";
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

const focused = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement).innerText || document.activeElement!.getAttribute("aria-label") || document.activeElement!.tagName);
const place = (page: Page) => page.getByRole("group", { name: "Zdjęcie przepisu" });
/**
 * The app behind a connection that can break under the next save: before the request arrives, or after the server has done
 * its work, when only the answer is lost. A real one, because WebKit sends an intercepted upload on without its files.
 */
async function weakConnection(target: string) {
  const relay = Object.assign(await httpRelay(), { next: null as "lost request" | "lost answer" | null, finished: 0 });
  relay.target = target;
  relay.answer = async (request, response) => {
    // A new connection each time: on a used one that breaks, Chromium sends the request again by itself.
    request.headers.connection = "close";
    if (request.method !== "POST" || !request.headers["next-action"] || !relay.next) return false;
    const how = relay.next;
    relay.next = null;
    if (how === "lost answer") {
      const { hostname, port } = new URL(target);
      const upstream = httpRequest({ hostname, port, path: request.url, method: "POST", headers: request.headers });
      request.pipe(upstream);
      const [answer] = await once(upstream, "response") as [IncomingMessage];
      answer.resume();
      await once(answer, "end");
      relay.finished += 1;
    }
    response.destroy();
    return true;
  };
  return relay;
}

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
    await page.getByRole("button", { name: "Przepisy", exact: true }).click();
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

test("„Dodaj zdjęcie” sprzed wdrożenia proponuje odświeżenie strony, nie ponowienie", async ({ page }) => {
  const household = await signUpWithHousehold(page);
  await addRecipe(page, household, "Kluski");
  await page.route("**/przepisy/**", (route) => route.request().method() !== "POST" ? route.fallback()
    : route.continue({ headers: { ...route.request().headers(), "next-action": `40${"0".repeat(40)}` } }), { times: 1 });
  await choose(page, png(1600, 1200));
  await expect(place(page).getByRole("alert")).toContainText("Aplikacja została zaktualizowana.");
  await expect(page.getByRole("img", { name: "Podgląd wybranego zdjęcia" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Spróbuj ponownie" })).toHaveCount(0);
  await page.getByRole("button", { name: "Odśwież stronę" }).click();
  await expect(page.getByRole("button", { name: "Dodaj zdjęcie" })).toBeEnabled();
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

test("nieudane „Dodaj zdjęcie” zostawia zdjęcie do ponowienia, a po zapisie mówi o tym i nie gubi fokusu", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const household = await signUpWithHousehold(page);
  const recipe = await addRecipe(page, household, "Leczo");
  const relay = await weakConnection(baseURL!);
  try {
    await page.goto(`${relay.url}${recipe}`);
    const preview = page.getByRole("img", { name: "Podgląd wybranego zdjęcia" });
    for (const how of ["lost request", "lost answer"] as const) {
      relay.next = how;
      if (how === "lost request") {
        await place(page).getByRole("button", { name: "Dodaj zdjęcie" }).focus();
        await choose(page, png(1600, 1200));
      } else await page.getByRole("button", { name: "Spróbuj ponownie" }).click();
      await expect(place(page).getByRole("alert")).toContainText("Nie udało się zapisać zdjęcia.");
      await expect(preview).toBeVisible();
      await expect.poll(() => focused(page)).toBe("Spróbuj ponownie");
    }
    await expect(page.getByRole("button", { name: "Wybierz inne" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    // The second try was saved, so the third one finds this very photo there and is a success.
    await page.getByRole("button", { name: "Spróbuj ponownie" }).click();
    await expect(photo(page)).toBeVisible();
    await expect(place(page).getByRole("status").filter({ hasText: "Dodano zdjęcie." })).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe("Zdjęcie przepisu");
    expect(relay.finished).toBe(1);
    await page.goto(recipe);
    expect(await natural(page, ".recipe-photo")).toEqual({ width: 1200, height: 900 });
  } finally {
    relay.close();
  }
});

test("zdjęcie dodane w tym samym czasie przez kogoś innego zostaje, a druga osoba dowiaduje się o tym", async ({ page, context }) => {
  const household = await signUpWithHousehold(page);
  const recipe = await addRecipe(page, household, "Bigos");
  // Another device; for the recipe it is all the same whose.
  const other = await context.newPage();
  await other.goto(recipe);
  await expect(other.getByRole("button", { name: "Dodaj zdjęcie" })).toBeEnabled();
  await choose(page, png(1200, 900));
  await expect(photo(page)).toBeVisible();
  await choose(other, png(900, 1200));
  await expect(place(other).getByRole("alert")).toContainText("Ktoś właśnie dodał zdjęcie");
  await expect(photo(other)).toHaveAttribute("height", "900");
  expect(await addressOf(other)).toBe(await addressOf(page));
});

test("zgubiona odpowiedź nie robi drugiego przepisu, a „Wstecz” zaczyna nowy", async ({ page, baseURL }) => {
  const household = await signUpWithHousehold(page);
  const relay = await weakConnection(baseURL!);
  try {
    await page.goto(`${relay.url}/przepisy?dom=${household}`);
    await page.getByRole("link", { name: "Dodaj przepis" }).first().click();
    await page.getByLabel("Nazwa przepisu").fill("Rosół");
    await choose(page, png(1200, 900));
    await expect(page.getByRole("img", { name: "Podgląd wybranego zdjęcia" })).toBeVisible();
    relay.next = "lost answer";
    const save = page.getByRole("button", { name: "Zapisz przepis" });
    await save.click();
    await expect(page.getByRole("alert").filter({ hasText: "Nie udało się zapisać." })).toBeVisible();
    expect(relay.finished).toBe(1);
    await page.getByLabel("Nazwa przepisu").fill("Rosół poprawiony");
    await save.click();
    await expect(page.getByText("Ten przepis zapisał się już poprzednim razem.")).toBeVisible();
    await expect(page.getByLabel("Nazwa przepisu")).toHaveValue("Rosół poprawiony");
    const saved = page.getByRole("link", { name: "Otwórz zapisany przepis" });
    expect((await saved.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await saved.click();
    await expect(page.getByRole("heading", { name: "Rosół", level: 1, exact: true })).toBeVisible();
    await expect(photo(page)).toBeVisible();

    await page.goBack();
    await expect(save).toBeEnabled();
    await page.getByLabel("Nazwa przepisu").fill("Barszcz");
    await save.click();
    await expect(page.getByRole("heading", { name: "Barszcz", level: 1 })).toBeVisible();
    await page.goBack();
    await expect(save).toBeEnabled();
    await page.getByLabel("Nazwa przepisu").fill("Chłodnik");
    await save.click();
    await expect(page.getByRole("heading", { name: "Chłodnik", level: 1 })).toBeVisible();
    await page.goto(`/przepisy?dom=${household}`);
    await expect(page.locator(".recipe-card-title")).toHaveText(["Barszcz", "Chłodnik", "Rosół"]);
  } finally {
    relay.close();
  }
});

test("formularz: fokus po wyborze zdjęcia, stary błąd zdjęcia znika, wygasła sesja i nowe wdrożenie nie gubią pracy", async ({ page, context }) => {
  const household = await signUpWithHousehold(page);
  await page.goto(`/przepisy/nowy?dom=${household}`);
  await page.getByLabel("Nazwa przepisu").fill("Żurek");
  await page.getByRole("button", { name: "Dodaj zdjęcie" }).focus();
  await choose(page, png(1200, 900));
  await expect.poll(() => focused(page)).toBe("Zmień zdjęcie");
  const save = page.getByRole("button", { name: "Zapisz przepis" });
  const preview = page.getByRole("img", { name: "Podgląd wybranego zdjęcia" });

  await test.step("serwer nie przyjął zdjęcia, a inne nie dostaje jego błędu", async () => {
    // The browser makes good photos, so the bytes are damaged on the way.
    await page.route("**/przepisy/nowy**", (route) => {
      const body = Buffer.from(route.request().postDataBuffer()!);
      for (let at = body.indexOf(Buffer.from([0xff, 0xd8, 0xff])); at >= 0; at = body.indexOf(Buffer.from([0xff, 0xd8, 0xff]), at + 1)) body[at + 1] = 0;
      return route.continue({ postData: body });
    }, { times: 1 });
    await save.click();
    const refused = page.getByText("Nie udało się odczytać zdjęcia.");
    await expect(refused).toBeVisible();
    await choose(page, png(1000, 750));
    await expect(refused).toHaveCount(0);
  });

  await test.step("strona sprzed wdrożenia", async () => {
    await page.route("**/przepisy/nowy**", (route) => route.continue({ headers: { ...route.request().headers(), "next-action": `40${"0".repeat(40)}` } }), { times: 1 });
    await save.click();
    await expect(page.getByRole("alert").filter({ hasText: "Aplikacja została zaktualizowana." })).toBeVisible();
    await expect(page.getByLabel("Nazwa przepisu")).toHaveValue("Żurek");
  });

  await test.step("wygasła sesja: logowanie w nowej karcie, zapis w tej", async () => {
    const cookies = await context.cookies();
    await context.clearCookies();
    await save.click();
    await expect(page.getByRole("alert").filter({ hasText: "Sesja wygasła." })).toBeVisible();
    await expect(page.getByLabel("Nazwa przepisu")).toHaveValue("Żurek");
    await expect(preview).toBeVisible();
    const [signIn] = await Promise.all([context.waitForEvent("page"), page.getByRole("link", { name: "Zaloguj się" }).click()]);
    await expect(signIn).toHaveURL(/\/logowanie/);
    await context.addCookies(cookies);
    await signIn.close();
    await save.click();
    await expect(page.getByRole("heading", { name: "Żurek", level: 1 })).toBeVisible();
    await expect(photo(page)).toBeVisible();
  });
});
