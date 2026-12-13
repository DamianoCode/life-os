import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { mailLink } from "./mailpit";

// Runs only in the "rejestracja-zamknieta" project: baseURL is a server without REGISTRATION_OPEN.
// The inviting owner signs up on the open server; both servers share the database.
const openBaseURL = process.env.PLAYWRIGHT_OPEN_BASE_URL;
const invitationSubject = "Life OS — zaproszenie do gospodarstwa";
const verificationSubject = "Life OS — potwierdź adres e-mail";
const signupNote = "Konto zakłada się z linku w zaproszeniu od domownika.";
const deniedMessage = /Nie można założyć konta na ten adres/;

/** Sign-up straight against the API from the page, as a script would, with the page's origin. */
async function apiSignUp(page: Page, email: string) {
  return page.evaluate(async (address) => {
    const response = await fetch("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Obcy", email: address, password: "haslo-testowe-12345" }),
    });
    return { status: response.status, body: await response.json() as { code?: string; message?: string } };
  }, email);
}

async function signUpOwnerWithHousehold(page: Page) {
  const email = `owner-${randomUUID()}@example.test`;
  const password = randomUUID();
  await page.goto("/logowanie");
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill("Iga testowa");
  await page.getByLabel("Adres e-mail").fill(email);
  await page.getByLabel("Hasło").fill(password);
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Dom z zaproszeniem");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  const householdId = new URL(page.url()).searchParams.get("dom");
  await page.goto(`/gospodarstwo?dom=${householdId}`);
  return { email, password };
}

/** The mail links to the open server (its BETTER_AUTH_URL); the invitee uses the same path on the closed one. */
function onClosedServer(url: string, closedBaseURL: string) {
  const { pathname, search } = new URL(url);
  return new URL(`${pathname}${search}`, closedBaseURL).href;
}

test.beforeAll(() => {
  if (!openBaseURL) throw new Error("PLAYWRIGHT_OPEN_BASE_URL is set by playwright.config.ts");
});

test("zamknięta rejestracja: bez zaproszenia nie ma „Utwórz konto”, a serwer odmawia jednakowo", async ({ page, browser }) => {
  const ownerContext = await browser.newContext({ baseURL: openBaseURL });
  try {
    const owner = await ownerContext.newPage();
    const { email: existingEmail, password } = await signUpOwnerWithHousehold(owner);

    await page.goto("/logowanie");
    await expect(page.getByRole("heading", { name: "Zaloguj się" })).toBeVisible();
    await expect(page.getByText(signupNote)).toBeVisible();
    await expect(page.getByRole("button", { name: "Utwórz konto" })).toHaveCount(0);

    const stranger = await apiSignUp(page, `obcy-${randomUUID()}@example.test`);
    const existing = await apiSignUp(page, existingEmail.toUpperCase());
    expect(stranger.status).toBe(403);
    expect(stranger.body.code).toBe("REGISTRATION_NOT_ALLOWED");
    // An address that already has an account gets exactly the same answer.
    expect(existing).toEqual(stranger);

    // The existing account still logs in on the closed server.
    await page.getByLabel("Adres e-mail").fill(existingEmail);
    await page.getByLabel("Hasło").fill(password);
    await page.getByRole("button", { name: "Zaloguj się" }).click();
    await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
  } finally {
    await ownerContext.close();
  }
});

test("zamknięta rejestracja: zaproszenie → konto → potwierdzenie e-mail → dołączenie", async ({ page: member, browser, request, baseURL }) => {
  test.setTimeout(60_000);
  const memberEmail = `member-${randomUUID()}@example.test`;
  const ownerContext = await browser.newContext({ baseURL: openBaseURL });
  try {
    const owner = await ownerContext.newPage();
    await signUpOwnerWithHousehold(owner);
    await owner.getByLabel("Adres e-mail domownika").fill(memberEmail);
    await owner.getByRole("button", { name: "Wyślij zaproszenie" }).click();
    await expect(owner.getByRole("status").getByText("Wysłano zaproszenie.")).toBeVisible();
    const invitation = await mailLink(request, memberEmail, invitationSubject);
    const invitationUrl = onClosedServer(invitation.url, baseURL!);

    await member.goto(invitationUrl);
    await expect(member).toHaveURL(/\/logowanie\?zaproszenie=/);
    await expect(member.getByText(signupNote)).toHaveCount(0);
    await member.getByRole("button", { name: "Utwórz konto" }).click();
    const emailField = member.getByLabel("Adres e-mail");
    await expect(emailField).toHaveValue(memberEmail);

    // Another address with the same link is refused with a readable message.
    await member.getByLabel("Imię").fill("Olek testowy");
    await emailField.fill(`ktos-inny-${randomUUID()}@example.test`);
    await member.getByLabel("Hasło").fill(randomUUID());
    await member.getByRole("button", { name: "Utwórz konto" }).click();
    await expect(member.getByText(deniedMessage)).toBeVisible();

    await emailField.fill(memberEmail.toUpperCase());
    await member.getByRole("button", { name: "Utwórz konto" }).click();
    await expect(member).toHaveURL(invitationUrl);
    await member.getByRole("button", { name: "Wyślij link potwierdzający" }).click();
    await expect(member.getByRole("status")).toContainText("Sprawdź pocztę");
    const verification = await mailLink(request, memberEmail, verificationSubject);
    const verificationUrl = onClosedServer(verification.url, baseURL!);

    // Opened in a browser without this account's session (say, by someone else who reads the mailbox):
    // nothing is verified, so whoever created the account cannot accept on the strength of that click.
    const elsewhere = await browser.newContext();
    try {
      const other = await elsewhere.newPage();
      await other.goto(verificationUrl);
      await expect(other).toHaveURL(/\/logowanie\?zaproszenie=/);
    } finally {
      await elsewhere.close();
    }
    await member.reload();
    await expect(member.getByRole("button", { name: "Dołącz do gospodarstwa" })).toHaveCount(0);

    await member.goto(verificationUrl);
    await expect(member).toHaveURL(invitationUrl);
    await expect(member.getByText("Dom z zaproszeniem")).toBeVisible();
    await member.getByRole("button", { name: "Dołącz do gospodarstwa" }).click();
    await expect(member).toHaveURL(/[?&]dom=/);
    await expect(member.getByRole("button", { name: "Dołącz do gospodarstwa" })).toHaveCount(0);

    // The accepted invitation no longer opens registration, not even with its link.
    const used = await browser.newContext();
    try {
      const again = await used.newPage();
      await again.goto(invitationUrl);
      await expect(again.getByText(signupNote)).toBeVisible();
      expect(await apiSignUp(again, memberEmail)).toMatchObject({ status: 403, body: { code: "REGISTRATION_NOT_ALLOWED" } });
    } finally {
      await used.close();
    }
  } finally {
    await ownerContext.close();
  }
});
