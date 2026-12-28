import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { mailLink } from "./mailpit";

// Runs in the "rejestracja-zamknieta" project: baseURL is the server without REGISTRATION_OPEN whose ADMIN_EMAILS holds
// PLAYWRIGHT_ADMIN_EMAIL. The administrator's account comes from the start link, as on a real instance.
const adminEmail = process.env.PLAYWRIGHT_ADMIN_EMAIL;
const openBaseURL = process.env.PLAYWRIGHT_OPEN_BASE_URL;
const startSubject = "Life OS — załóż konto";
const inviteSubject = "Life OS — zaproszenie do aplikacji";
const expiredLink = "Link jest nieprawidłowy, wygasł albo został już użyty.";

test.beforeAll(() => {
  if (!adminEmail || !openBaseURL) throw new Error("playwright.config.ts sets PLAYWRIGHT_ADMIN_EMAIL and PLAYWRIGHT_OPEN_BASE_URL");
});

async function expectNoAdminScreen(page: Page) {
  await page.goto("/gospodarstwo");
  await expect(page.getByRole("heading", { name: "Nowe gospodarstwo" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Zaproszenia do aplikacji" })).toHaveCount(0);
  const response = await page.goto("/aplikacja/zaproszenia");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Zaproszenia do aplikacji" })).toHaveCount(0);
}

test("administrator zaprasza do aplikacji, zaproszona osoba zakłada konto i własne gospodarstwo", async ({ page: admin, browser, request }) => {
  test.setTimeout(90_000);
  const invitedEmail = `nowa-${randomUUID()}@example.test`;
  const adminPassword = randomUUID();

  // The administrator's own account, from the start link.
  await admin.goto("/logowanie/pierwsze-konto");
  await admin.getByLabel("Adres e-mail").fill(adminEmail!);
  await admin.getByRole("button", { name: "Wyślij link do założenia konta" }).click();
  await expect(admin.getByRole("status")).toBeVisible();
  const start = await mailLink(request, adminEmail!, startSubject);
  await admin.goto(start.url);
  await admin.getByLabel("Imię").fill("Administrator");
  await admin.getByLabel("Hasło").fill(adminPassword);
  await admin.getByRole("button", { name: "Utwórz konto" }).click();
  await expect(admin).toHaveURL(/\/gospodarstwo/);

  await admin.getByRole("link", { name: "Zaproszenia do aplikacji" }).click();
  await expect(admin.getByRole("heading", { name: "Zaproszenia do aplikacji" })).toBeVisible();
  await expect(admin.getByRole("heading", { name: "Oczekujące zaproszenia" })).toBeVisible();

  // An address with an account: the administrator is told plainly.
  const emailField = admin.getByLabel("Adres e-mail osoby zapraszanej");
  await emailField.fill(adminEmail!.toUpperCase());
  await admin.getByRole("button", { name: "Wyślij zaproszenie" }).click();
  await expect(admin.getByText("Ten adres ma już konto w Life OS.", { exact: false })).toBeVisible();

  await emailField.fill(invitedEmail);
  await admin.getByRole("button", { name: "Wyślij zaproszenie" }).click();
  await expect(admin.getByRole("status").getByText("Wysłano zaproszenie.")).toBeVisible();
  const pending = admin.getByRole("list", { name: "Oczekujące zaproszenia" }).getByRole("listitem").filter({ hasText: invitedEmail });
  await expect(pending).toContainText("Ważne do");
  const first = await mailLink(request, invitedEmail, inviteSubject);
  expect(new URL(first.url).hash).toMatch(/^#klucz=/);

  // Resending replaces the link.
  await pending.getByRole("button", { name: `Wyślij ponownie — ${invitedEmail}` }).click();
  await expect(admin.getByText(`Wysłano zaproszenie ponownie na ${invitedEmail}.`)).toBeVisible();
  const second = await mailLink(request, invitedEmail, inviteSubject, first.id);
  expect(second.url).not.toBe(first.url);

  const invitedContext = await browser.newContext();
  try {
    const invited = await invitedContext.newPage();
    await invited.goto(first.url);
    await expect(invited.getByText(expiredLink)).toBeVisible();

    // The current link, in a browser of its own: the address comes from the invitation and the secret leaves the address bar.
    await invited.goto(second.url);
    const field = invited.getByLabel("Adres e-mail");
    await expect(field).toHaveValue(invitedEmail);
    await expect(field).not.toBeEditable();
    await expect(invited).toHaveURL(/\/logowanie\/zaproszenie$/);
    await invited.getByLabel("Imię").fill("Nowa osoba");
    await invited.getByLabel("Hasło").fill(randomUUID());
    await invited.getByRole("button", { name: "Utwórz konto" }).click();

    // Straight to creating a household of one's own; nothing of the administrator's is there.
    await expect(invited).toHaveURL(/\/gospodarstwo$/);
    await expect(invited.getByRole("heading", { name: "Twoje gospodarstwo" })).toBeVisible();
    await invited.getByLabel("Nazwa gospodarstwa").fill("Dom zaproszonej osoby");
    await invited.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
    await expect(invited).toHaveURL(/\/\?dom=/);
    await invited.goto("/gospodarstwo");
    await expect(invited.getByRole("heading", { name: "Dom zaproszonej osoby" })).toBeVisible();
    await expect(invited.getByText("Administrator")).toHaveCount(0);

    // The right came with the invitation; the administrator can take it back and give it again, the household stays.
    await admin.reload();
    const right = admin.getByRole("region", { name: "Kto może zakładać gospodarstwa" });
    await right.getByRole("button", { name: `Odbierz prawo — ${invitedEmail}` }).click();
    await expect(right.getByRole("status")).toContainText("Obecne działają dalej");
    await expect(right.getByRole("listitem").filter({ hasText: invitedEmail })).toHaveCount(0);
    await invited.reload();
    await expect(invited.getByRole("heading", { name: "Dom zaproszonej osoby" })).toBeVisible();
    await expect(invited.getByRole("button", { name: "Utwórz gospodarstwo" })).toHaveCount(0);
    await right.getByLabel("Adres e-mail konta").fill(invitedEmail);
    await right.getByRole("button", { name: "Pozwól zakładać gospodarstwa" }).click();
    await expect(right.getByRole("listitem").filter({ hasText: invitedEmail })).toBeVisible();
    await invited.reload();
    await expect(invited.getByRole("button", { name: "Utwórz gospodarstwo" })).toBeVisible();

    // A confirmed account, but not an administrator: no screen.
    await expectNoAdminScreen(invited);

    // The link worked once.
    const again = await browser.newContext();
    try {
      const page = await again.newPage();
      await page.goto(second.url);
      await expect(page.getByText(expiredLink)).toBeVisible();
    } finally {
      await again.close();
    }
  } finally {
    await invitedContext.close();
  }

  // A browser signed in to another account opening an invitation link: told who is signed in, with a way out.
  // After signing out the same link shows its form; the secret from the fragment waited in the tab.
  const laterEmail = `pozniej-${randomUUID()}@example.test`;
  await emailField.fill(laterEmail);
  await admin.getByRole("button", { name: "Wyślij zaproszenie" }).click();
  const later = await mailLink(request, laterEmail, inviteSubject);
  const signedInContext = await browser.newContext();
  try {
    const page = await signedInContext.newPage();
    await page.goto("/logowanie");
    await page.getByLabel("Adres e-mail").fill(adminEmail!);
    await page.getByLabel("Hasło").fill(adminPassword);
    await page.getByRole("button", { name: "Zaloguj się" }).click();
    await expect(page).not.toHaveURL(/\/logowanie/);
    await page.goto(later.url);
    await expect(page.getByText("Jesteś zalogowany jako Administrator", { exact: false })).toBeVisible();
    await expect(page).toHaveURL(/\/logowanie\/zaproszenie$/);
    await page.getByRole("button", { name: "Wyloguj" }).click();
    await expect(page.getByLabel("Adres e-mail")).toHaveValue(laterEmail);
    await expect(page).toHaveURL(/\/logowanie\/zaproszenie$/);
  } finally {
    await signedInContext.close();
  }

  // The used invitation left the list (instance-wide: other administrators' invitations may be there too); a canceled one does too.
  await admin.reload();
  await expect(admin.getByRole("region", { name: "Zaproś do Life OS" }).getByText(invitedEmail)).toHaveCount(0);
  const canceledEmail = `anulowana-${randomUUID()}@example.test`;
  await emailField.fill(canceledEmail);
  await admin.getByRole("button", { name: "Wyślij zaproszenie" }).click();
  await admin.getByRole("button", { name: `Anuluj — ${canceledEmail}` }).click();
  // The result stays above the list after the row is gone, and focus lands on the list's heading.
  await expect(admin.getByRole("status").filter({ hasText: `Anulowano zaproszenie dla ${canceledEmail}.` })).toBeVisible();
  await expect(admin.getByRole("heading", { name: "Oczekujące zaproszenia" })).toBeFocused();
  await expect(admin.getByRole("listitem").filter({ hasText: canceledEmail })).toHaveCount(0);
  await admin.reload();
  await expect(admin.getByRole("heading", { name: "Zaproszenia do aplikacji" })).toBeVisible();
  await expect(admin.getByText(canceledEmail)).toHaveCount(0);
});

test("konto spoza ADMIN_EMAILS nie widzi ekranu zaproszeń do aplikacji", async ({ browser }) => {
  const context = await browser.newContext({ baseURL: openBaseURL });
  try {
    const page = await context.newPage();
    await page.goto("/logowanie");
    await page.getByRole("button", { name: "Utwórz konto" }).click();
    await page.getByLabel("Imię").fill("Zwykłe konto");
    await page.getByLabel("Adres e-mail").fill(`zwykle-${randomUUID()}@example.test`);
    await page.getByLabel("Hasło").fill(randomUUID());
    await page.getByRole("button", { name: "Utwórz konto" }).click();
    await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
    await expectNoAdminScreen(page);
  } finally {
    await context.close();
  }
});
