import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import "dotenv/config";
import { Client } from "pg";
import { requiredEnv } from "../../src/lib/env";
import { expect, test, type Browser, type Page } from "./test";
import { mailLink } from "./mailpit";

const iPhone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";

async function signUp(page: Page) {
  const person = { email: `${randomUUID()}@example.test`, password: randomUUID() };
  await page.goto("/logowanie");
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill("Iga testowa");
  await page.getByLabel("Adres e-mail").fill(person.email);
  await page.getByLabel("Hasło").fill(person.password);
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
  return person;
}

async function phone(browser: Browser, { email, password }: { email: string; password: string }) {
  const page = await (await browser.newContext({ userAgent: iPhone, viewport: { width: 390, height: 844 } })).newPage();
  await page.goto("/logowanie");
  await page.getByLabel("Adres e-mail").fill(email);
  await page.getByLabel("Hasło", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Zaloguj się" }).click();
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
  return page;
}

/** The password form is folded until asked for. */
const openPassword = (page: Page) => page.locator(".account-password > summary").click();

const devices = (page: Page) => page.getByRole("region", { name: "Urządzenia" });

test("konto bez gospodarstwa: wejście z menu, imię i wylogowanie urządzeń", async ({ page, browser }) => {
  const person = await signUp(page);
  const first = await phone(browser, person);

  await page.locator(".shell-sidebar").getByRole("link", { name: "Konto Iga testowa" }).click();
  await expect(page).toHaveURL("/konto");
  await expect(page.getByRole("heading", { name: "Konto", exact: true })).toBeVisible();
  await expect(page.locator(".shell-sidebar .shell-account-link")).toHaveAttribute("aria-current", "page");
  await expect(page.getByText(person.email)).toBeVisible();

  await page.getByLabel("Imię").fill("Iga Nowa");
  await page.getByRole("button", { name: "Zapisz imię" }).click();
  await expect(page.getByText("Zapisano imię.")).toBeVisible();
  await expect(page.locator(".shell-sidebar").getByRole("link", { name: "Konto Iga Nowa" })).toBeVisible();
  await expect(page.getByLabel("Imię")).toHaveValue("Iga Nowa");

  const rows = devices(page).getByRole("listitem");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("To urządzenie");
  await expect(rows.nth(1)).toContainText("iPhone · Safari");
  await rows.nth(1).getByRole("button", { name: /^Wyloguj — iPhone · Safari/ }).click();
  await expect(devices(page).getByRole("status")).toHaveText("Wylogowano urządzenie.");
  await expect(rows).toHaveCount(1);
  await expect(devices(page).getByRole("button")).toHaveCount(0);
  await first.goto("/zadania");
  await expect(first).toHaveURL(/\/logowanie$/);

  const second = await phone(browser, person);
  // The phone reaches the screen from "Więcej", and nothing is wider than the phone.
  await second.locator(".shell-menu > summary").click();
  await second.locator(".shell-menu-panel").getByRole("link", { name: "Konto Iga Nowa" }).click();
  await expect(second.getByRole("heading", { name: "Konto", exact: true })).toBeVisible();
  expect(await second.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await devices(second).getByRole("button", { name: "Wyloguj pozostałe" }).click();
  await expect(devices(second).getByRole("status")).toHaveText("Wylogowano pozostałe urządzenia.");
  await page.reload();
  await expect(page).toHaveURL(/\/logowanie$/);
});

test("zmiana hasła: złe obecne hasło, wylogowanie innych urządzeń i mail", async ({ page, browser, request }) => {
  const person = await signUp(page);
  const other = await phone(browser, person);
  const next = randomUUID();
  await page.goto("/konto");
  const change = async (current: string, confirmation: string = next) => {
    await page.getByLabel("Obecne hasło").fill(current);
    await page.getByLabel("Nowe hasło", { exact: true }).fill(next);
    await page.getByLabel("Powtórz nowe hasło").fill(confirmation);
    await page.getByRole("button", { name: "Zapisz nowe hasło" }).click();
  };
  await expect(page.getByLabel("Obecne hasło")).toBeHidden();
  await openPassword(page);
  await expect(page.getByLabel("Wyloguj pozostałe urządzenia")).toBeChecked();
  await change("zupełnie-inne-hasło");
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("Obecne hasło jest nieprawidłowe.");
  await expect(page.getByLabel("Obecne hasło")).toBeFocused();
  await change(person.password, "inne-powtórzenie");
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("Hasła się różnią.");
  await other.reload();
  await expect(other.getByRole("heading", { name: "Na dziś" })).toBeVisible();

  await change(person.password);
  await expect(page.getByText("Zmieniono hasło. Pozostałe urządzenia są wylogowane.")).toBeVisible();
  // The form folds, so the focus moves to the answer.
  await expect(page.getByLabel("Obecne hasło")).toBeHidden();
  await expect(page.locator(".account-password-status")).toBeFocused();
  await expect(devices(page).getByRole("listitem")).toHaveCount(1);
  // This device got a new session with the answer.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Konto", exact: true })).toBeVisible();
  await other.reload();
  await expect(other).toHaveURL(/\/logowanie$/);

  const { url } = await mailLink(request, person.email, "Life OS — zmieniono hasło");
  expect(new URL(url).pathname + new URL(url).search).toBe("/logowanie/odzyskaj-haslo");
  await phone(browser, { ...person, password: next });
});

test("zmiana hasła i wylogowanie urządzeń proponują wyłączenie linku kalendarza", async ({ page, browser, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const person = await signUp(page);
  const makeLink = async () => {
    await page.goto("/kalendarz/subskrypcja");
    await page.getByRole("button", { name: "Utwórz link" }).click();
    return page.getByLabel("Adres kalendarza").inputValue();
  };
  await page.goto("/konto");
  await expect(page.getByLabel("Wyłącz też link kalendarza")).toHaveCount(0);

  const first = await makeLink();
  await phone(browser, person);
  await page.goto("/konto");
  const password = page.getByRole("region", { name: "Hasło" });
  const calendar = password.getByLabel("Wyłącz też link kalendarza");
  await openPassword(page);
  await expect(calendar).not.toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const next = randomUUID();
  const change = async (current: string, wanted: string) => {
    await page.getByLabel("Obecne hasło").fill(current);
    await page.getByLabel("Nowe hasło", { exact: true }).fill(wanted);
    await page.getByLabel("Powtórz nowe hasło").fill(wanted);
    await page.getByRole("button", { name: "Zapisz nowe hasło" }).click();
  };
  // Left as it is, the link goes on working.
  await change(person.password, next);
  await expect(page.getByText("Zmieniono hasło. Pozostałe urządzenia są wylogowane.", { exact: true })).toBeVisible();
  expect((await request.get(first)).status()).toBe(200);
  await openPassword(page);
  await calendar.check();
  await change(next, person.password);
  await expect(page.getByText("Link kalendarza jest wyłączony.", { exact: false })).toBeVisible();
  await expect(calendar).toHaveCount(0);
  expect((await request.get(first)).status()).toBe(404);

  const second = await makeLink();
  await phone(browser, person);
  await page.goto("/konto");
  const list = page.getByRole("region", { name: "Urządzenia" });
  await list.getByLabel("Wyłącz też link kalendarza").check();
  await list.getByRole("button", { name: "Wyloguj pozostałe" }).click();
  await expect(list.getByRole("status")).toHaveText("Wylogowano pozostałe urządzenia. Link kalendarza jest wyłączony.");
  expect((await request.get(second)).status()).toBe(404);
});

test("urządzenia: trzy ostatnie i „Pokaż wszystkie”; na szerokim ekranie dwie kolumny, na telefonie jedna", async ({ page, browser, baseURL }) => {
  const { email, password } = await signUp(page);
  for (let count = 0; count < 4; count++) {
    const other = await browser.newContext({ userAgent: iPhone });
    const answer = await other.request.post("/api/auth/sign-in/email", { data: { email, password }, headers: { origin: baseURL! } });
    expect(answer.ok()).toBe(true);
    await other.close();
  }
  await page.setViewportSize({ width: 1318, height: 900 });
  await page.goto("/konto");
  const rows = devices(page).getByRole("listitem");
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText("To urządzenie");
  await devices(page).getByText("Pokaż wszystkie (5)").click();
  await expect(rows).toHaveCount(5);
  await rows.last().getByRole("button", { name: /^Wyloguj — iPhone/ }).click();
  await expect(devices(page).getByRole("status")).toHaveText("Wylogowano urządzenie.");
  await expect(rows).toHaveCount(4);
  await devices(page).getByText("Pokaż mniej").click();
  await expect(rows).toHaveCount(3);

  const left = async (name: string) => (await page.getByRole("region", { name }).boundingBox())!.x;
  expect(await left("Powiadomienia")).toBeGreaterThan(await left("Dane"));
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await left("Powiadomienia")).toBe(await left("Dane"));
});

test("eksport danych: plik JSON, z JavaScriptem i bez, tylko z własnej strony", async ({ page, browser }) => {
  const person = await signUp(page);
  await page.goto("/konto");
  const [download] = await Promise.all([
    page.waitForEvent("download"), page.getByRole("button", { name: "Pobierz moje dane" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^life-os-eksport-\d{4}-\d\d-\d\d\.json$/);
  const data = JSON.parse(await readFile(await download.path(), "utf8"));
  expect(data).toMatchObject({ format: "life-os/eksport", version: 1, account: { email: person.email }, households: [] });
  await expect(page.getByText("Plik jest gotowy.")).toBeVisible();

  expect((await page.request.get("/konto/eksport")).status()).toBe(405);
  expect((await page.request.post("/konto/eksport", { headers: { origin: "https://obca.example" } })).status()).toBe(403);

  const plain = await (await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() })).newPage();
  await plain.goto("/konto");
  const [native] = await Promise.all([
    plain.waitForEvent("download"), plain.getByRole("button", { name: "Pobierz moje dane" }).click(),
  ]);
  expect(native.suggestedFilename()).toBe(download.suggestedFilename());
  // Changing the password works without JavaScript too, and the page after it is still signed in.
  const next = randomUUID();
  await openPassword(plain);
  await plain.getByLabel("Obecne hasło").fill("zupełnie-inne-hasło");
  await plain.getByLabel("Nowe hasło", { exact: true }).fill(next);
  await plain.getByLabel("Powtórz nowe hasło").fill(next);
  await plain.getByRole("button", { name: "Zapisz nowe hasło" }).click();
  // The answer is a new page, with the form still open.
  await expect(plain.getByText("Obecne hasło jest nieprawidłowe.")).toBeVisible();
  await plain.getByLabel("Obecne hasło").fill(person.password);
  await plain.getByLabel("Nowe hasło", { exact: true }).fill(next);
  await plain.getByLabel("Powtórz nowe hasło").fill(next);
  await plain.getByRole("button", { name: "Zapisz nowe hasło" }).click();
  await expect(plain.getByText("Zmieniono hasło. Pozostałe urządzenia są wylogowane.")).toBeVisible();
  await plain.goto("/konto");
  await expect(plain.getByRole("heading", { name: "Konto", exact: true })).toBeVisible();
});

test("otwarcie aplikacji przedłuża zalogowanie w przeglądarce na 60 dni", async ({ page, context }) => {
  const day = 24 * 60 * 60;
  const { email } = await signUp(page);

  // As if the person had signed in 59 days ago and last used the app 30 days ago.
  const sessionCookie = async () => (await context.cookies()).find(({ name }) => name.endsWith("session_token"))!;
  const now = Date.now() / 1000;
  await context.addCookies([{ ...await sessionCookie(), expires: now + day }]);
  const database = new Client({ connectionString: requiredEnv("AUTH_DATABASE_URL") });
  await database.connect();
  try {
    await database.query(`update session set expires_at = now() at time zone 'utc' + interval '30 days'
      where user_id = (select id from "user" where email = $1)`, [email]);
  } finally {
    await database.end();
  }

  await page.goto("/zadania");
  await expect.poll(async () => (await sessionCookie()).expires - now).toBeGreaterThan(59 * day);
});
