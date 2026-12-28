import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

// "Udostępnij → Life OS": the manifest, its icons, the share handler and when "Nowy przepis" reads `?link=` on its own.
// The read itself is answered here (like tests/e2e/recipe-link.spec.ts): no real page is opened and no AI is asked.
// Chromium sends `Sec-Fetch-Site: none` for `page.goto` (like the share sheet) and `cross-site` for a link clicked
// on the fake foreign page (checked against a plain HTTP server; Playwright's request object does not list these
// headers). Every value is covered by the unit tests of `autoReadAllowed`.

const linkPath = "**/przepisy/import/link";
const foreignSite = "https://obca-strona.example";

async function signUpWithHousehold(page: Page) {
  const email = `recipe-share-${randomUUID()}@example.test`;
  const password = randomUUID();
  await page.goto("/logowanie");
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill("Ola testowa");
  await page.getByLabel("Adres e-mail").fill(email);
  await page.getByLabel("Hasło").fill(password);
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Mieszkanie udostępnień");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  return { email, password, householdId: new URL(page.url()).searchParams.get("dom") ?? "" };
}

/** Answers the "Wczytaj" route with a made-up recipe and records what the page sent. */
async function fakeRead(page: Page, title: string) {
  const sent: unknown[] = [];
  await page.route(linkPath, async (route) => {
    sent.push(route.request().postDataJSON());
    await route.fulfill({
      status: 200, contentType: "application/json", headers: { "cache-control": "no-store" },
      body: JSON.stringify({
        ok: true,
        recipe: {
          title, servings: 2, prepMinutes: 20, sourceUrl: "https://example.test/x", sourceBook: null, sourcePage: null,
          instructions: "Usmaż.", ingredients: [{ quantity: 2, unit: null, name: "jajka", note: null, usuallyAtHome: false }],
        },
        warnings: [], existing: {},
      }),
    });
  });
  return sent;
}

function pngSize(body: Buffer) {
  expect(body.subarray(1, 4).toString("ascii")).toBe("PNG");
  return { width: body.readUInt32BE(16), height: body.readUInt32BE(20) };
}

test("manifest, ikony i udostępnianie są dostępne bez logowania", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  const { request } = context;
  const manifestResponse = await request.get("/manifest.webmanifest", { maxRedirects: 0 });
  expect(manifestResponse.status()).toBe(200);
  const manifest = await manifestResponse.json();
  expect(manifest).toMatchObject({
    name: "Life OS", start_url: "/", scope: "/", display: "standalone", theme_color: "#1c3a30", background_color: "#f3f4ef",
    share_target: { action: "/przepisy/udostepnij", method: "GET", params: { title: "title", text: "text", url: "url" } },
  });
  const icons = manifest.icons as { src: string; sizes: string; type: string; purpose: string }[];
  expect(icons.map(({ sizes, purpose }) => `${sizes} ${purpose}`).sort()).toEqual(["192x192 any", "512x512 any", "512x512 maskable"]);
  for (const icon of icons) {
    const response = await request.get(icon.src, { maxRedirects: 0 });
    expect(response.status(), icon.src).toBe(200);
    expect(response.headers()["content-type"]).toBe("image/png");
    const size = Number(icon.sizes.split("x")[0]);
    expect(pngSize(await response.body())).toEqual({ width: size, height: size });
  }
  expect((await request.get("/ikony/inna.png", { maxRedirects: 0 })).status()).toBe(404);

  // The head of any page links the manifest, the iOS icon and the full-screen mode on the home screen.
  const page = await context.newPage();
  await page.goto("/logowanie");
  const head = page.locator("head");
  await expect(head.locator('link[rel="manifest"]')).toHaveAttribute("href", "/manifest.webmanifest");
  // Without a chosen theme the browser picks by the system (theme.spec.ts).
  await expect(head.locator('meta[name="theme-color"][media*="light"]')).toHaveAttribute("content", "#1c3a30");
  await expect(head.locator('meta[name="theme-color"][media*="dark"]')).toHaveAttribute("content", "#11291f");
  await expect(head.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute("content", "Life OS");
  await expect(head.locator('meta[name="mobile-web-app-capable"]')).toHaveAttribute("content", "yes");
  for (const [selector, size] of [['link[rel="apple-touch-icon"]', 180], ['link[rel="icon"][type="image/png"]', 64]] as const) {
    const href = await head.locator(selector).getAttribute("href");
    const response = await request.get(href ?? "", { maxRedirects: 0 });
    expect(response.status(), selector).toBe(200);
    expect(pngSize(await response.body())).toEqual({ width: size, height: size });
  }

  // The share handler only redirects (303), signed in or not; signing in is "Nowy przepis"'s job.
  const shared = await request.get("/przepisy/udostepnij?title=Nale%C5%9Bniki&text=Nale%C5%9Bniki%20https://example.test/x", { maxRedirects: 0 });
  expect(shared.status()).toBe(303);
  expect(shared.headers().location).toBe("/przepisy/nowy?link=https%3A%2F%2Fexample.test%2Fx");
  const noLink = await request.get("/przepisy/udostepnij?text=Tylko%20tekst", { maxRedirects: 0 });
  expect(noLink.status()).toBe(303);
  expect(noLink.headers().location).toBe("/przepisy/nowy?bez-linku=1");
  await context.close();
});

test("udostępniony link: wejście z systemu wczytuje sam, link z obcej strony tylko wypełnia pole", async ({ page, baseURL }) => {
  test.setTimeout(60_000);
  const { householdId } = await signUpWithHousehold(page);
  const title = `Jajecznica udostępniona ${randomUUID().slice(0, 6)}`;
  const sent = await fakeRead(page, title);
  const link = page.getByLabel("Link do przepisu");

  // A second household, later in the alphabet: "Nowy przepis" without `dom` opens the first one.
  await page.goto("/gospodarstwo");
  const create = page.locator("#nowe-gospodarstwo");
  await create.getByLabel("Nazwa gospodarstwa").fill("Zapasowe mieszkanie");
  await create.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  const secondId = new URL(page.url()).searchParams.get("dom") ?? "";

  await test.step("Wejście jak z „Udostępnij”: przekierowanie i automatyczne wczytanie", async () => {
    // `page.goto` is a navigation the browser makes on its own, like the share sheet or an iOS shortcut.
    await page.goto("/przepisy/udostepnij?text=Jajecznica%20https://example.test/x");
    await expect(page).toHaveURL(/\/przepisy\/nowy\?link=https%3A%2F%2Fexample\.test%2Fx$/);
    await expect(link).toHaveValue("https://example.test/x");
    await expect(page.getByRole("status").filter({ hasText: "Wypełniono pola z linku" })).toBeVisible();
    await expect(page.getByLabel("Nazwa przepisu")).toHaveValue(title);
    expect(sent).toEqual([{ householdId, url: "https://example.test/x" }]);
  });

  await test.step("Zmiana gospodarstwa zostawia link i formularz, bez drugiego wczytania", async () => {
    const switcher = page.locator(".shell-household:visible");
    await switcher.locator("summary").click();
    await switcher.getByRole("link", { name: "Zapasowe mieszkanie" }).click();
    await expect(page).toHaveURL(`${baseURL}/przepisy/nowy?dom=${encodeURIComponent(secondId)}&link=https%3A%2F%2Fexample.test%2Fx`);
    await expect(page.locator(".page-title")).toContainText("Zapasowe mieszkanie");
    await expect(link).toHaveValue("https://example.test/x");
    await expect(page.getByLabel("Nazwa przepisu")).toHaveValue(title);
    await page.waitForTimeout(500);
    expect(sent).toHaveLength(1);
  });

  await test.step("Powrót przyciskiem „Wstecz” nie wczytuje drugi raz", async () => {
    await page.getByRole("link", { name: "Przepisy", exact: true }).first().click();
    await expect(page).toHaveURL(/\/przepisy\?dom=/);
    await page.goBack();
    await expect(page).toHaveURL(/\/przepisy\/nowy\?dom=/);
    await expect(link).toHaveValue("https://example.test/x");
    await page.goBack();
    await expect(page).toHaveURL(/\/przepisy\/nowy\?link=/);
    await expect(link).toHaveValue("https://example.test/x");
    await page.waitForTimeout(500);
    expect(sent).toHaveLength(1);
  });

  await test.step("Udostępnienie bez linku pokazuje komunikat", async () => {
    await page.goto("/przepisy/udostepnij?title=Co%C5%9B&text=bez%20adresu");
    await expect(page).toHaveURL(/\/przepisy\/nowy\?bez-linku=1$/);
    await expect(page.getByRole("alert").filter({ hasText: "Nie znalazłem linku w udostępnionej treści" })).toBeVisible();
    await expect(link).toHaveValue("");
    expect(sent).toHaveLength(1);
  });

  await test.step("Link na obcej stronie: pole wypełnione, wczytanie dopiero po kliknięciu", async () => {
    const target = `${baseURL}/przepisy/nowy?dom=${encodeURIComponent(householdId)}&link=${encodeURIComponent("https://example.test/obcy?a=1&b=2")}`;
    await page.route(`${foreignSite}/**`, (route) => route.fulfill({
      contentType: "text/html", body: `<!doctype html><a href="${target.replaceAll("&", "&amp;")}">Przepis</a>`,
    }));
    await page.goto(`${foreignSite}/`);
    await page.getByRole("link", { name: "Przepis" }).click();
    await expect(page).toHaveURL(/\/przepisy\/nowy\?/);
    await expect(link).toHaveValue("https://example.test/obcy?a=1&b=2");
    await expect(page.getByRole("button", { name: "Wczytaj" })).toBeEnabled();
    // Give a wrongly started read time to show up.
    await page.waitForTimeout(500);
    expect(sent).toHaveLength(1);
    await expect(page.getByLabel("Nazwa przepisu")).toHaveValue("");
    await page.getByRole("button", { name: "Wczytaj" }).click();
    await expect(page.getByLabel("Nazwa przepisu")).toHaveValue(title);
    expect(sent).toEqual([{ householdId, url: "https://example.test/x" }, { householdId, url: "https://example.test/obcy?a=1&b=2" }]);
  });
});

test("niezalogowany wraca po zalogowaniu do „Nowy przepis” z linkiem", async ({ browser, baseURL }) => {
  test.setTimeout(60_000);
  const owner = await browser.newContext({ baseURL });
  const { email, password, householdId } = await signUpWithHousehold(await owner.newPage());
  await owner.close();

  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  const sent = await fakeRead(page, "Nieużywany");
  const shared = "https://example.test/zupa?a=1&b=2";
  await page.goto(`/przepisy/udostepnij?text=${encodeURIComponent(`Zupa ${shared}`)}`);
  await expect(page).toHaveURL(/\/logowanie\?powrot=/);
  expect(new URL(page.url()).searchParams.get("powrot")).toBe(`/przepisy/nowy?link=${encodeURIComponent(shared)}`);
  await page.getByLabel("Adres e-mail").fill(email);
  await page.getByLabel("Hasło").fill(password);
  await page.getByRole("button", { name: "Zaloguj się" }).click();
  await expect(page).toHaveURL(`${baseURL}/przepisy/nowy?link=${encodeURIComponent(shared)}`);
  await expect(page.getByLabel("Link do przepisu")).toHaveValue(shared);
  await expect(page.getByText("Mieszkanie udostępnień").first()).toBeVisible();
  // Back from signing in is a navigation inside the app, which a foreign link could also start: no read on its own.
  await page.waitForTimeout(500);
  expect(sent).toEqual([]);
  await page.getByRole("button", { name: "Wczytaj" }).click();
  await expect.poll(() => sent).toEqual([{ householdId, url: shared }]);

  // A return address outside the list goes to the dashboard, never to another site.
  await page.goto("/");
  await context.clearCookies();
  for (const powrot of ["//obca-strona.example/", "/gospodarstwo"]) {
    await page.goto(`/logowanie?powrot=${encodeURIComponent(powrot)}`);
    await page.getByLabel("Adres e-mail").fill(email);
    await page.getByLabel("Hasło").fill(password);
    await page.getByRole("button", { name: "Zaloguj się" }).click();
    await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
    expect(new URL(page.url()).origin).toBe(baseURL);
    expect(new URL(page.url()).pathname).toBe("/");
    await context.clearCookies();
  }
  await context.close();
});
