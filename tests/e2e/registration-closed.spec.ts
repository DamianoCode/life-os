import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { mailLink } from "./mailpit";

// Runs only in the "rejestracja-zamknieta" project: baseURL is a server without REGISTRATION_OPEN,
// whose ADMIN_EMAILS holds PLAYWRIGHT_START_EMAIL. The inviting owner signs up on the open server; both share the database.
const openBaseURL = process.env.PLAYWRIGHT_OPEN_BASE_URL;
const startEmail = process.env.PLAYWRIGHT_START_EMAIL;
const mailpit = process.env.MAILPIT_API_URL ?? "http://127.0.0.1:8025";
const invitationSubject = "Life OS — zaproszenie do gospodarstwa";
const startSubject = "Life OS — załóż konto";
const signupNote = "Konto zakłada się z linku w zaproszeniu.";
const startNotice = "Jeśli ten adres może założyć pierwsze konto, wyślemy na niego link. Sprawdź skrzynkę odbiorczą i spam.";
const denied = { status: 403, body: { code: "REGISTRATION_NOT_ALLOWED", message: "Registration requires an invitation link" } };

/** Sign-up straight against the public API from the page, as a script would, with the page's origin. */
async function apiSignUp(page: Page, body: Record<string, unknown>) {
  return page.evaluate(async (payload) => {
    const response = await fetch("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    return { status: response.status, body: await response.json() as unknown };
  }, body);
}

async function mailCount(request: APIRequestContext, email: string) {
  const response = await request.get(`${mailpit}/api/v1/search`, { params: { query: `to:${email}` } });
  return ((await response.json()) as { messages?: unknown[] }).messages?.length ?? 0;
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

async function inviteFrom(owner: Page, email: string) {
  await owner.getByLabel("Adres e-mail domownika").fill(email);
  await owner.getByRole("button", { name: "Wyślij zaproszenie" }).click();
  await expect(owner.getByRole("status").getByText("Wysłano zaproszenie.")).toBeVisible();
}

/** The mail links to the server that sent it; the invitee uses the same path (and fragment) on the closed one. */
function onClosedServer(url: string, closedBaseURL: string) {
  const { pathname, search, hash } = new URL(url);
  return new URL(`${pathname}${search}${hash}`, closedBaseURL).href;
}

function invitationPageOn(mailUrl: string, closedBaseURL: string) {
  return new URL(`/zaproszenie/${new URL(mailUrl).searchParams.get("zaproszenie")}`, closedBaseURL).href;
}

test.beforeAll(() => {
  if (!openBaseURL || !startEmail) throw new Error("playwright.config.ts sets PLAYWRIGHT_OPEN_BASE_URL and PLAYWRIGHT_START_EMAIL");
});

test("zamknięta rejestracja: bez linku nie ma „Utwórz konto”, a API odmawia każdemu tak samo", async ({ page, browser, request }) => {
  const ownerContext = await browser.newContext({ baseURL: openBaseURL });
  try {
    const owner = await ownerContext.newPage();
    const { email: existingEmail, password } = await signUpOwnerWithHousehold(owner);
    const invitedEmail = `member-${randomUUID()}@example.test`;
    await inviteFrom(owner, invitedEmail);
    await mailLink(request, invitedEmail, invitationSubject);

    // Without ADMIN_EMAILS the start-link page does not exist at all.
    expect((await request.get(`${openBaseURL}/logowanie/pierwsze-konto`)).status()).toBe(404);

    await page.goto("/logowanie");
    await expect(page.getByRole("heading", { name: "Zaloguj się" })).toBeVisible();
    await expect(page.getByText(signupNote)).toBeVisible();
    await expect(page.getByRole("button", { name: "Utwórz konto" })).toHaveCount(0);

    // Without the link nothing tells an invited address, a start-list address, an account and a stranger apart.
    for (const email of [invitedEmail, startEmail!, existingEmail, `obcy-${randomUUID()}@example.test`]) {
      expect(await apiSignUp(page, { name: "Obcy", email, password: "haslo-testowe-12345" }), email).toEqual(denied);
      expect(await apiSignUp(page, { name: "Obcy", email, password: "krotkie" }), email).toEqual(denied);
    }

    // Existing accounts still log in on the closed server.
    await page.getByLabel("Adres e-mail").fill(existingEmail);
    await page.getByLabel("Hasło").fill(password);
    await page.getByRole("button", { name: "Zaloguj się" }).click();
    await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
  } finally {
    await ownerContext.close();
  }
});

test("zamknięta rejestracja: konto z linku w zaproszeniu, przyjęcie w innej przeglądarce", async ({ page: member, browser, request, baseURL }) => {
  test.setTimeout(60_000);
  const memberEmail = `member-${randomUUID()}@example.test`;
  const password = randomUUID();
  const ownerContext = await browser.newContext({ baseURL: openBaseURL });
  const phoneContext = await browser.newContext();
  try {
    const owner = await ownerContext.newPage();
    await signUpOwnerWithHousehold(owner);
    await inviteFrom(owner, memberEmail);
    const invitation = await mailLink(request, memberEmail, invitationSubject);
    const invitationUrl = onClosedServer(invitation.url, baseURL!);
    const invitationPage = invitationPageOn(invitation.url, baseURL!);
    expect(new URL(invitationUrl).hash).toMatch(/^#klucz=/);

    // The invitation id alone (what the owner sees) offers no registration.
    const idOnly = await browser.newContext();
    try {
      const page = await idOnly.newPage();
      await page.goto(invitationUrl.split("#")[0]);
      await expect(page.getByText("Użyj adresu e-mail, na który wysłano zaproszenie.")).toBeVisible();
      await expect(page.getByText(signupNote)).toBeVisible();
      await expect(page.getByRole("button", { name: "Utwórz konto" })).toHaveCount(0);
    } finally {
      await idOnly.close();
    }

    // Registration from the e-mailed link: the address comes from the invitation and cannot be changed.
    await member.goto(invitationUrl);
    await expect(member).toHaveURL(/\/logowanie\?zaproszenie=[^#]+$/);
    await member.getByRole("button", { name: "Utwórz konto" }).click();
    const emailField = member.getByLabel("Adres e-mail");
    await expect(emailField).toHaveValue(memberEmail);
    await expect(emailField).not.toBeEditable();
    await member.getByLabel("Imię").fill("Olek testowy");
    await member.getByLabel("Hasło").fill(password);
    await member.getByRole("button", { name: "Utwórz konto" }).click();
    await expect(member).toHaveURL(invitationPage);
    await expect(member.getByRole("button", { name: "Dołącz do gospodarstwa" })).toBeVisible();

    // Before joining: no household and no right to start one. No button that would refuse, and the private part works.
    await member.setViewportSize({ width: 390, height: 844 });
    await member.goto("/zakupy");
    await expect(member.getByText("Dołącz do gospodarstwa, a domownicy zobaczą", { exact: false })).toBeVisible();
    await expect(member.getByText("Utwórz gospodarstwo")).toHaveCount(0);
    await member.getByRole("main").getByRole("link", { name: "Jak dołączyć do gospodarstwa" }).click();
    await expect(member).toHaveURL(/\/gospodarstwo$/);
    const help = member.getByRole("region", { name: "Jak dołączyć do gospodarstwa" });
    await expect(help).toContainText(memberEmail);
    await expect(member.getByLabel("Nazwa gospodarstwa")).toHaveCount(0);
    expect(await member.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await help.getByRole("link", { name: "zadania" }).click();
    await expect(member.getByRole("heading", { name: "Zadania", level: 1 })).toBeVisible();
    await member.goto("/kalendarz");
    await expect(member.getByRole("note").getByRole("link", { name: "Jak dołączyć do gospodarstwa" })).toBeVisible();
    // The API itself refuses too.
    expect(await member.evaluate(async () => (await fetch("/api/auth/organization/create", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Własny dom", slug: `dom-${crypto.randomUUID()}` }),
    })).status)).toBe(403);

    // Accepted later in another browser (say, the phone that has the e-mail): log in there and join.
    const phone = await phoneContext.newPage();
    await phone.goto(invitationUrl);
    await expect(phone).toHaveURL(/\/logowanie\?zaproszenie=/);
    await phone.getByLabel("Hasło").fill(password);
    await phone.getByRole("button", { name: "Zaloguj się" }).click();
    await expect(phone).toHaveURL(invitationPage);
    await expect(phone.getByText("Dom z zaproszeniem")).toBeVisible();
    await phone.getByRole("button", { name: "Dołącz do gospodarstwa" }).click();
    await expect(phone).toHaveURL(/[?&]dom=/);
    // A member still cannot start another one.
    await phone.goto("/gospodarstwo");
    await expect(phone.getByText("Nowe gospodarstwo założysz, gdy pozwoli Ci na to administrator aplikacji.")).toBeVisible();
    await expect(phone.getByRole("button", { name: "Utwórz gospodarstwo" })).toHaveCount(0);

    // The accepted invitation no longer offers registration, not even with its e-mailed link.
    const used = await browser.newContext();
    try {
      const again = await used.newPage();
      await again.goto(invitationUrl);
      await expect(again.getByText("To zaproszenie wygasło albo nie jest już aktywne. Poproś domownika o nowy link.", { exact: false })).toBeVisible();
      await expect(again.getByRole("button", { name: "Utwórz konto" })).toHaveCount(0);
    } finally {
      await used.close();
    }
  } finally {
    await ownerContext.close();
    await phoneContext.close();
  }
});

test("zamknięta rejestracja: pierwsze konto z jednorazowego linku na adres z ADMIN_EMAILS", async ({ page, browser, request, baseURL }) => {
  const stranger = `obcy-${randomUUID()}@example.test`;
  await page.goto("/logowanie");
  await page.getByRole("link", { name: "Pierwsze konto na tej instancji" }).click();
  await expect(page).toHaveURL(/\/logowanie\/pierwsze-konto$/);

  for (const email of [stranger, startEmail!.toUpperCase()]) {
    await page.getByLabel("Adres e-mail").fill(email);
    await page.getByRole("button", { name: "Wyślij link do założenia konta" }).click();
    await expect(page.getByRole("status")).toHaveText(startNotice);
  }
  const start = await mailLink(request, startEmail!, startSubject);
  expect(await mailCount(request, stranger)).toBe(0);
  const startUrl = onClosedServer(start.url, baseURL!);

  // Opened on another device; showing the form (or a mail preview fetching it) does not spend the link.
  const device = await browser.newContext();
  try {
    const owner = await device.newPage();
    await owner.goto(startUrl);
    await owner.reload();
    await expect(owner.getByLabel("Adres e-mail")).toHaveValue(startEmail!);
    await owner.getByLabel("Imię").fill("Właściciel");
    await owner.getByLabel("Hasło").fill(randomUUID());
    await owner.getByRole("button", { name: "Utwórz konto" }).click();
    await expect(owner).toHaveURL(/\/gospodarstwo/);
    await expect(owner.getByLabel("Nazwa gospodarstwa")).toBeVisible();
  } finally {
    await device.close();
  }

  await page.goto(startUrl);
  await expect(page.getByText("Link jest nieprawidłowy, wygasł albo został już użyty.")).toBeVisible();
});
