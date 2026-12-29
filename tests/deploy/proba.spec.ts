import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

process.env.MAILPIT_API_URL ??= `http://127.0.0.1:${process.env.PROBA_MAIL_PORT ?? "18025"}`;

// Runs one stage at a time (--grep), between the steps of deploy/proba/proba.sh; what the next stage needs is in a file.
type State = { password: string; householdId: string; feed: string };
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

  await page.goto(`/kalendarz/subskrypcja?dom=${householdId}`);
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Utwórz link" }).click();
  const address = page.getByLabel("Adres kalendarza");
  await expect(address).toHaveValue(/^https:\/\/life\.test\/kalendarz\/ics\//);
  await writeFile(stateFile, JSON.stringify({ password, householdId, feed: await address.inputValue() } satisfies State), { mode: 0o600 });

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

test("4. po odtworzeniu działa hasło, dane z kopii i link kalendarza", async ({ page }) => {
  const { password, householdId, feed } = await readState();
  await signIn(page, password);
  await page.goto(`/zakupy?dom=${householdId}`);
  await expect(onList(page, "mleko")).toBeVisible();
  await expect(onList(page, "chleb")).toHaveCount(0);
  const calendar = await page.evaluate(async (url) => {
    const response = await fetch(url, { credentials: "omit" });
    return { status: response.status, type: response.headers.get("content-type") };
  }, feed);
  expect(calendar).toMatchObject({ status: 200, type: expect.stringContaining("text/calendar") as unknown });
  await addToList(page, householdId, "jajka");
});
