import { createHash, randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { requiredEnv } from "../../src/lib/env";
import { mailLink } from "./mailpit";

const resetSubject = "Life OS — zresetuj hasło";
const resetNotice = "Jeśli pod tym adresem istnieje konto, wyślemy link do ustawienia nowego hasła. Sprawdź skrzynkę odbiorczą i spam.";

async function submitLogin(page: Page, email: string, password: string) {
  await page.getByLabel("Adres e-mail").fill(email);
  await page.getByLabel("Hasło", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Zaloguj się" }).click();
}

async function requestLink(page: Page, email: string) {
  await page.getByLabel("Adres e-mail konta").fill(email);
  await page.getByRole("button", { name: "Wyślij link do resetu hasła" }).click();
  await expect(page.getByRole("status")).toHaveText(resetNotice);
}

async function expireResetLink(url: string) {
  const token = new URL(url).pathname.split("/").at(-1);
  if (!token) throw new Error("Missing reset token in Mailpit link");
  const identifier = createHash("sha256").update(`reset-password:${token}`).digest("base64url");
  const client = new Client({ connectionString: requiredEnv("AUTH_DATABASE_URL") });
  try {
    await client.connect();
    const result = await client.query(
      `update public.verification set expires_at = (now() at time zone 'UTC') - interval '1 minute'
       where identifier = $1 and expires_at > (now() at time zone 'UTC')`,
      [identifier],
    );
    expect(result.rowCount).toBe(1);
  } finally {
    await client.end();
  }
}

test("reset hasła wyłącza link kalendarza i mówi, że trzeba go dodać od nowa", async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const email = `kalendarz-${randomUUID()}@example.test`;
  const newPassword = randomUUID();
  await page.goto("/logowanie");
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill("Iga testowa");
  await page.getByLabel("Adres e-mail").fill(email);
  await page.getByLabel("Hasło").fill(randomUUID());
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
  await page.goto("/kalendarz/subskrypcja");
  await page.getByRole("button", { name: "Utwórz link" }).click();
  const address = await page.getByLabel("Adres kalendarza").inputValue();
  expect((await request.get(address)).status()).toBe(200);

  await page.context().clearCookies();
  await page.goto("/logowanie/odzyskaj-haslo");
  await requestLink(page, email);
  await page.goto((await mailLink(request, email, resetSubject)).url);
  await page.getByLabel("Nowe hasło", { exact: true }).fill(newPassword);
  await page.getByLabel("Powtórz nowe hasło").fill(newPassword);
  await page.getByRole("button", { name: "Zapisz nowe hasło" }).click();
  await expect(page.getByRole("heading", { name: "Hasło zmienione" })).toBeVisible();
  await expect(page.getByText("Link kalendarza też przestał działać.", { exact: false })).toBeVisible();
  expect((await request.get(address)).status()).toBe(404);
  // The first address in the mail is where the new link is made.
  expect((await mailLink(request, email, "Life OS — zmieniono hasło")).url).toMatch(/\/kalendarz\/subskrypcja$/);
});

test("odzyskanie konta przez Mailpit unieważnia sesje i wykorzystany lub wygasły link", async ({
  page: primary, browser, request,
}) => {
  const email = `odzyskanie-${randomUUID()}@example.test`;
  const oldPassword = randomUUID();
  const newPassword = randomUUID();
  const secondSession = await browser.newPage();
  const recovery = await browser.newPage({ viewport: { width: 390, height: 844 } });

  try {
    await primary.goto("/logowanie");
    await primary.getByRole("button", { name: "Utwórz konto" }).click();
    await primary.getByLabel("Imię").fill("Iga testowa");
    await primary.getByLabel("Adres e-mail").fill(email);
    await primary.getByLabel("Hasło").fill(oldPassword);
    await primary.getByRole("button", { name: "Utwórz konto" }).click();
    await expect(primary.getByRole("heading", { name: "Na dziś" })).toBeVisible();

    await secondSession.goto("/logowanie");
    await submitLogin(secondSession, email, oldPassword);
    await expect(secondSession.getByRole("heading", { name: "Na dziś" })).toBeVisible();

    await recovery.goto("/logowanie");
    await expect(recovery.locator("form")).toHaveAttribute("method", "post");
    await recovery.getByRole("link", { name: "Nie pamiętam hasła" }).click();
    await expect(recovery.locator("form")).toHaveAttribute("method", "post");
    await requestLink(recovery, `nieznany-${randomUUID()}@example.test`);
    await requestLink(recovery, email);
    const first = await mailLink(request, email, resetSubject);
    await recovery.goto(first.url);
    await expect(recovery.getByRole("heading", { name: "Ustaw nowe hasło" })).toBeVisible();
    await expect(recovery.locator("form")).toHaveAttribute("method", "post");
    expect(await recovery.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

    await recovery.getByLabel("Nowe hasło", { exact: true }).fill(newPassword);
    const confirmation = recovery.getByLabel("Powtórz nowe hasło");
    await confirmation.fill(oldPassword);
    await recovery.getByRole("button", { name: "Zapisz nowe hasło" }).click();
    await expect(confirmation).toBeFocused();
    await expect(confirmation).toHaveAccessibleDescription("Hasła się różnią.");
    await confirmation.fill(newPassword);
    await recovery.getByRole("button", { name: "Zapisz nowe hasło" }).click();
    await expect(recovery.getByRole("heading", { name: "Hasło zmienione" })).toBeVisible();
    await expect(recovery).toHaveURL(/\/logowanie\/nowe-haslo$/);
    // No calendar link, so nothing about it.
    await expect(recovery.getByText("Link kalendarza", { exact: false })).toHaveCount(0);

    for (const session of [primary, secondSession]) {
      await session.reload();
      await expect(session).toHaveURL(/\/logowanie$/);
    }

    await recovery.getByRole("link", { name: "Wróć do logowania" }).click();
    await submitLogin(recovery, email, oldPassword);
    await expect(recovery.getByRole("main").getByRole("alert")).toHaveText("Sprawdź adres e-mail i hasło.");
    await submitLogin(recovery, email, newPassword);
    await expect(recovery.getByRole("heading", { name: "Na dziś" })).toBeVisible();

    await recovery.goto(first.url);
    await expect(recovery.getByRole("heading", { name: "Link nie jest ważny" })).toBeVisible();
    await recovery.getByRole("link", { name: "Poproś o nowy link" }).click();
    await requestLink(recovery, email);
    const second = await mailLink(request, email, resetSubject, first.id);

    await recovery.goto(second.url);
    await expect(recovery.getByRole("heading", { name: "Ustaw nowe hasło" })).toBeVisible();
    await expireResetLink(second.url);
    await recovery.getByLabel("Nowe hasło", { exact: true }).fill(oldPassword);
    await recovery.getByLabel("Powtórz nowe hasło").fill(oldPassword);
    await recovery.getByRole("button", { name: "Zapisz nowe hasło" }).click();
    await expect(recovery.getByRole("heading", { name: "Link nie jest ważny" })).toBeVisible();
    await recovery.goto(second.url);
    await expect(recovery.getByRole("heading", { name: "Link nie jest ważny" })).toBeVisible();
    await recovery.goto("/zadania");
    await expect(recovery.getByRole("heading", { name: "Zadania" })).toBeVisible();
  } finally {
    await recovery.close();
    await secondSession.close();
  }
});
