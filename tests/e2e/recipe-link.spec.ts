import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

// "Przepis z linku" in a real browser. The app server cannot reach a test page: it opens only public addresses
// and has no switch to turn that off. So the browser's request to `/przepisy/import/link` is answered here with
// what the route sends (the route itself is covered by tests/integration/recipe-link.test.ts). The recipe is made up.

const linkPath = "**/przepisy/import/link";
// RECIPE_LINK_SHOTS=<folder> also saves screenshots (390 and 1280 px) for review.
const shots = process.env.RECIPE_LINK_SHOTS;

async function shoot(page: Page, name: string) {
  if (!shots) return;
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({ path: `${shots}/${name}-${width}.png`, fullPage: true });
  }
}

async function signUpWithHousehold(page: Page) {
  await page.goto("/logowanie");
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill("Ewa testowa");
  await page.getByLabel("Adres e-mail").fill(`recipe-link-${randomUUID()}@example.test`);
  await page.getByLabel("Hasło").fill(randomUUID());
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Mieszkanie testowe");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  return new URL(page.url()).searchParams.get("dom") ?? "";
}

test("przepis z linku przez HTTP: ta sama strona, sesja i tylko publiczne adresy", async ({ page, baseURL }) => {
  const anonymous = await page.request.post("/przepisy/import/link", { data: { householdId: "dom", url: "https://przepisy.example/" }, headers: { origin: baseURL ?? "" } });
  expect(anonymous.status()).toBe(401);
  expect(anonymous.headers()["cache-control"]).toBe("no-store");
  const householdId = await signUpWithHousehold(page);
  const post = (url: string, origin = baseURL ?? "") => page.request.post("/przepisy/import/link", { data: { householdId, url }, headers: { origin } });
  expect((await post("https://przepisy.example/", "https://zly.example")).status()).toBe(403);
  // The real route and the system resolver: an IP written in the link, and a name that resolves to loopback.
  for (const url of ["http://127.0.0.1/", "http://[::1]/", "http://localhost/", `http://localhost:${new URL(baseURL ?? "http://localhost").port}/`]) {
    const refused = await post(url);
    expect(refused.status(), url).toBe(400);
    expect(await refused.json(), url).toEqual({ ok: false, error: "Tego adresu nie mogę otworzyć. Wklej link do publicznej strony z przepisem.", code: "blocked_address" });
  }
  const invalid = await post("file:///etc/passwd");
  expect(invalid.status()).toBe(400);
  expect((await invalid.json()).code).toBe("invalid_url");
});

test("przepis z linku: wypełnia formularz, zostawia pola zmienione ręcznie, pokazuje uwagi i duplikat", async ({ page, browser }) => {
  test.setTimeout(60_000);
  const householdId = await signUpWithHousehold(page);
  const tag = randomUUID().slice(0, 6);
  const title = `Gulasz próbny ${tag}`;
  const source = `https://przepisy.example/gulasz-${tag}`;

  await page.goto(`/przepisy?dom=${encodeURIComponent(householdId)}`);
  await page.getByRole("link", { name: "Dodaj z linku" }).click();
  await expect(page).toHaveURL(/\/przepisy\/nowy\?dom=.*#link$/);
  const link = page.getByLabel("Link do przepisu");
  await expect(link).toBeFocused();

  const sent: unknown[] = [];
  let answer: { status: number; body: unknown } = {
    status: 200,
    body: {
      ok: true,
      recipe: {
        title, servings: 3, prepMinutes: 95, sourceUrl: source, sourceBook: null, sourcePage: null,
        instructions: "Pokrój mięso.\nDuś półtorej godziny.",
        ingredients: [
          { quantity: 500, unit: "g", name: "wołowiny", note: null, usuallyAtHome: false },
          { quantity: 2, unit: null, name: "cebule", note: "pokrojone", usuallyAtHome: false },
        ],
      },
      warnings: ["Strona nie podaje liczby porcji — przyjęto 4. Sprawdź."],
      existing: {},
    },
  };
  await page.route(linkPath, async (route) => {
    sent.push(route.request().postDataJSON());
    await route.fulfill({ status: answer.status, contentType: "application/json", headers: { "cache-control": "no-store" }, body: JSON.stringify(answer.body) });
  });

  await test.step("Pola zmienione ręcznie zostają, reszta się wypełnia", async () => {
    await page.getByLabel("Przygotowanie").fill("Mój własny sposób.");
    await link.fill(source);
    await page.getByRole("button", { name: "Wczytaj" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Wypełniono pola z linku" }))
      .toHaveText("Wypełniono pola z linku. Sprawdź je i uwagi przed zapisem. Pola zmienione przez Ciebie zostały bez zmian: przygotowanie.");
    expect(sent).toEqual([{ householdId, url: source }]);
    await expect(page.getByLabel("Nazwa przepisu")).toHaveValue(title);
    await expect(page.getByLabel("Nazwa przepisu")).toBeFocused();
    await expect(page.getByLabel("Porcje")).toHaveValue("3");
    await expect(page.getByLabel(/^Czas/)).toHaveValue("95");
    await expect(page.getByLabel(/^Źródło/)).toHaveValue(source);
    await expect(page.getByLabel("Przygotowanie")).toHaveValue("Mój własny sposób.");
    await expect(page.getByLabel("Składnik 1", { exact: true })).toHaveValue("wołowiny");
    await expect(page.getByLabel("Uwagi do składnika 2")).toHaveValue("pokrojone");
    await expect(page.getByText("Strona nie podaje liczby porcji — przyjęto 4. Sprawdź.")).toBeVisible();
    await shoot(page, "wypelniony");
  });

  await test.step("Błąd odczytu pokazuje komunikat i nie zmienia formularza", async () => {
    answer = { status: 422, body: { ok: false, error: "Na tej stronie nie znalazłem przepisu w formacie, który umiem odczytać. Dodaj go ręcznie.", code: "no_recipe" } };
    await link.fill("https://przepisy.example/o-mnie");
    await page.getByRole("button", { name: "Wczytaj" }).click();
    await expect(page.locator(".recipe-link").getByRole("alert")).toHaveText("Na tej stronie nie znalazłem przepisu w formacie, który umiem odczytać. Dodaj go ręcznie.");
    await expect(page.getByLabel("Nazwa przepisu")).toHaveValue(title);
  });

  await test.step("Zapis zwykłym formularzem", async () => {
    await page.getByRole("button", { name: "Zapisz przepis" }).click();
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await expect(page.getByText("wołowiny", { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: /przepisy\.example/ })).toHaveAttribute("href", source);
  });

  await test.step("Drugi odczyt tego samego linku podpowiada duplikat", async () => {
    const recipeUrl = page.url();
    await page.goto(`/przepisy/nowy?dom=${encodeURIComponent(householdId)}`);
    answer = { status: 200, body: { ...(answer.body as object), ok: true, recipe: { title, servings: 3, prepMinutes: null, sourceUrl: source, sourceBook: null, sourcePage: null, instructions: "", ingredients: [] }, warnings: [], existing: { byUrl: { id: new URL(recipeUrl).pathname.split("/").pop(), title } } } };
    await page.getByLabel("Link do przepisu").fill(source);
    await page.getByRole("button", { name: "Wczytaj" }).click();
    const hint = page.getByText("Ten przepis już masz:");
    await expect(hint).toBeVisible();
    await expect(hint.getByRole("link", { name: title })).toHaveAttribute("href", new URL(recipeUrl).pathname);
  });

  await test.step("Bez JavaScriptu nie ma pola linku, formularz działa jak dawniej", async () => {
    const context = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() });
    const plain = await context.newPage();
    await plain.goto(`/przepisy/nowy?dom=${encodeURIComponent(householdId)}`);
    await expect(plain.getByLabel("Nazwa przepisu")).toBeVisible();
    await expect(plain.getByLabel("Link do przepisu")).toHaveCount(0);
    await plain.goto(`/przepisy?dom=${encodeURIComponent(householdId)}`);
    await expect(plain.getByRole("link", { name: "Dodaj z linku" })).toHaveCount(0);
    await context.close();
  });
});

test("przepis z linku przez AI: komunikat o dłuższym odczycie, uwaga o AI i nazwy zakupowe w zapisie", async ({ page }) => {
  test.setTimeout(60_000);
  const householdId = await signUpWithHousehold(page);
  const tag = randomUUID().slice(0, 6);
  const title = `Placki próbne ${tag}`;
  const aiWarning = "Przepis odczytało AI z treści strony. Sprawdź nazwę, składniki i kroki przed zapisem — AI może się pomylić.";
  // The app runs with the fake AI provider configured (playwright.config.ts), so the screen expects slow reads.
  // The answer waits until the test has seen the "AI" notice, so nothing depends on timing.
  let answer = () => {};
  const answered = new Promise<void>((resolve) => { answer = resolve; });
  await page.route(linkPath, async (route) => {
    await answered;
    await route.fulfill({
      status: 200, contentType: "application/json", headers: { "cache-control": "no-store" },
      body: JSON.stringify({
        ok: true,
        recipe: {
          title, servings: 4, prepMinutes: null, sourceUrl: `https://przepisy.example/placki-${tag}`, sourceBook: null, sourcePage: null,
          instructions: "Wymieszaj.\nSmaż.",
          ingredients: [
            { quantity: 100, unit: "g", name: "masła", note: null, usuallyAtHome: false, shoppingName: "masło" },
            { quantity: 1, unit: null, name: "cebuli", note: null, usuallyAtHome: false, shoppingName: "cebula" },
          ],
        },
        warnings: [aiWarning],
        existing: {},
      }),
    });
  });

  await page.goto(`/przepisy/nowy?dom=${encodeURIComponent(householdId)}`);
  await page.getByLabel("Link do przepisu").fill(`https://przepisy.example/placki-${tag}`);
  await page.getByRole("button", { name: "Wczytaj" }).click();
  const status = page.locator(".recipe-link-status");
  await expect(status).toHaveText("Wczytuję przepis…");
  await expect(status).toHaveText("Czytam stronę przez AI… To może potrwać do minuty.", { timeout: 10_000 });
  answer();
  await expect(status).toHaveText("Wypełniono pola z linku. Sprawdź je i uwagi przed zapisem.");
  await expect(page.locator(".recipe-link-warnings")).toContainText(aiWarning);
  await shoot(page, "ai");

  // A renamed row loses the shopping name it was read with: it would belong to another product.
  await page.getByLabel("Składnik 2", { exact: true }).fill("cebuli czerwonej");
  await page.getByRole("button", { name: "Zapisz przepis" }).click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await page.getByText("Dodaj do listy zakupów", { exact: true }).click();
  const sheet = page.getByRole("form", { name: "Dodaj do listy zakupów" });
  await expect(sheet.getByLabel("Nazwa na liście: masła")).toHaveValue("masło");
  await expect(sheet.getByLabel("Nazwa na liście: cebuli czerwonej")).toHaveValue("cebuli czerwonej");
});
