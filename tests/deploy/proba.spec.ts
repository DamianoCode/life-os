import { createHash, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

process.env.MAILPIT_API_URL ??= `http://127.0.0.1:${process.env.PROBA_MAIL_PORT ?? "18025"}`;

// Runs one stage at a time (--grep), between the steps of deploy/proba/proba.sh; what the next stage needs is in a file.
type State = { password: string; householdId: string; feed: string; recipe: string; photo: { address: string; hash: string } };
const email = "admin@example.test";
const stateFile = process.env.PROBA_STATE ?? join(tmpdir(), "life-os-proba.json");
const readState = async () => JSON.parse(await readFile(stateFile, "utf8")) as State;

const onList = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function addToList(page: Page, householdId: string, name: string) {
  await page.goto(`/zakupy?dom=${householdId}`);
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Dodaj do listy", { exact: true }).fill(name);
  await page.getByLabel("Dodaj do listy", { exact: true }).press("Enter");
  await expect(onList(page, name)).toBeVisible();
  // From the server, not only on this screen.
  await expect.poll(async () => {
    await page.reload();
    return onList(page, name).count();
  }).toBe(1);
}

/** Where the open recipe's photo is and the hash of its bytes, as the browser got them. */
async function photoOnPage(page: Page) {
  const image = page.getByRole("img", { name: /^Zdjęcie dania/ });
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0);
  const { address, bytes } = await image.evaluate(async (element: HTMLImageElement) => ({
    address: new URL(element.src).pathname,
    bytes: [...new Uint8Array(await (await fetch(element.src, { cache: "no-store" })).arrayBuffer())],
  }));
  return { address, hash: createHash("sha256").update(Buffer.from(bytes)).digest("hex") };
}

async function signIn(page: Page, password: string) {
  await page.goto("/logowanie");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Adres e-mail").fill(email);
  await page.getByLabel("Hasło").fill(password);
  await page.getByRole("button", { name: "Zaloguj się" }).click();
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
}

test("1. pierwsze konto z maila, gospodarstwo, dane i link kalendarza", async ({ page, request }) => {
  const { mailLink } = await import("../e2e/mailpit");
  const password = randomUUID();
  await page.goto("/logowanie/pierwsze-konto");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Adres e-mail").fill(email);
  await page.getByRole("button", { name: "Wyślij link do założenia konta" }).click();
  const { url } = await mailLink(request, email, "Life OS — załóż konto");
  expect(url).toMatch(/^https:\/\/life\.test\//);
  await page.goto(url);
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Imię").fill("Iga testowa");
  await page.getByLabel("Hasło").fill(password);
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await expect(page).toHaveURL(/\/gospodarstwo/);
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Nazwa gospodarstwa").fill("Dom próbny");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  const householdId = new URL(page.url()).searchParams.get("dom")!;
  await addToList(page, householdId, "mleko");

  const { syntheticPng } = await import("../e2e/synthetic-image");
  await page.goto(`/przepisy/nowy?dom=${householdId}`);
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Nazwa przepisu").fill("Zupa próbna");
  await page.locator("[data-photo-input]").setInputFiles({ name: "zupa.png", mimeType: "image/png", buffer: syntheticPng(1600, 1200) });
  await expect(page.getByRole("img", { name: "Podgląd wybranego zdjęcia" })).toBeVisible();
  await page.getByRole("button", { name: "Zapisz przepis" }).click();
  await expect(page.getByRole("heading", { name: "Zupa próbna", level: 1 })).toBeVisible();
  const recipe = new URL(page.url()).pathname;
  const photo = await photoOnPage(page);

  await page.goto(`/kalendarz/subskrypcja?dom=${householdId}`);
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Utwórz link" }).click();
  const address = page.getByLabel("Adres kalendarza");
  await expect(address).toHaveValue(/^https:\/\/life\.test\/kalendarz\/ics\//);
  await writeFile(stateFile, JSON.stringify({ password, householdId, feed: await address.inputValue(), recipe, photo } satisfies State), { mode: 0o600 });

  const session = (await page.context().cookies()).find(({ name }) => name.includes("session_token"));
  expect(session).toMatchObject({ secure: true, httpOnly: true });
});

test("2. zmiana po kopii", async ({ page }) => {
  const { password, householdId } = await readState();
  await signIn(page, password);
  await addToList(page, householdId, "chleb");
});

test("3. pusty serwer nie zna konta", async ({ page }) => {
  const { password } = await readState();
  await page.goto("/logowanie");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Adres e-mail").fill(email);
  await page.getByLabel("Hasło").fill(password);
  await page.getByRole("button", { name: "Zaloguj się" }).click();
  await expect(page.locator("main").getByRole("alert")).toBeVisible();
});

test("4. po odtworzeniu działa hasło, dane z kopii ze zdjęciem i link kalendarza", async ({ page }) => {
  const { password, householdId, feed, recipe, photo } = await readState();
  await signIn(page, password);
  await page.goto(`/zakupy?dom=${householdId}`);
  await expect(onList(page, "mleko")).toBeVisible();
  await expect(onList(page, "chleb")).toHaveCount(0);
  await page.goto(recipe);
  expect(await photoOnPage(page)).toEqual(photo);
  const calendar = await page.evaluate(async (url) => {
    const response = await fetch(url, { credentials: "omit" });
    return { status: response.status, type: response.headers.get("content-type") };
  }, feed);
  expect(calendar).toMatchObject({ status: 200, type: expect.stringContaining("text/calendar") as unknown });
  await addToList(page, householdId, "jajka");
});
