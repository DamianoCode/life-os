import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

type MailSummary = { ID: string; Subject: string };
const mailpit = process.env.MAILPIT_API_URL ?? "http://127.0.0.1:8025";
const invitationSubject = "Life OS — zaproszenie do gospodarstwa";
const verificationSubject = "Life OS — potwierdź adres e-mail";

async function signup(page: Page, name: string, email: string) {
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill(name);
  await page.getByLabel("Adres e-mail").fill(email);
  await page.getByLabel("Hasło").fill(randomUUID());
  await page.getByRole("button", { name: "Utwórz konto" }).click();
}

async function addTask(page: Page, title: string, scope: "personal" | "household") {
  await page.getByLabel("Nazwa zadania").fill(title);
  await page.getByLabel("Widoczność").selectOption(scope);
  await page.getByRole("button", { name: "Dodaj zadanie" }).click();
  await expect(page.getByText(title, { exact: true })).toBeVisible();
}

async function mailLink(request: APIRequestContext, email: string, subject: string, previousId?: string) {
  let message: MailSummary | undefined;
  await expect.poll(async () => {
    const response = await request.get(`${mailpit}/api/v1/search`, { params: { query: `to:${email}` } });
    if (!response.ok()) throw new Error(`Mailpit search failed (${response.status()})`);
    const { messages } = await response.json() as { messages?: MailSummary[] };
    message = messages?.find(({ ID, Subject }) => ID !== previousId && Subject === subject);
    return Boolean(message);
  }, { message: `Mailpit should receive '${subject}' for ${email}`, timeout: 10_000 }).toBe(true);

  if (!message) throw new Error("Missing message");
  const response = await request.get(`${mailpit}/api/v1/message/${message.ID}`);
  expect(response.ok()).toBe(true);
  const { Text } = await response.json() as { Text: string };
  const url = Text.split(/\r?\n/).map((line) => line.trim()).find((line) => /^https?:\/\//.test(line));
  if (!url) throw new Error("Mail has no link");
  return { id: message.ID, url };
}

test("dwa konta: zaproszenie, weryfikacja adresu, prywatność, odebranie dostępu i anulowanie", async ({
  page: owner, browser, request,
}) => {
  test.setTimeout(60_000);
  const ownerEmail = `owner-${randomUUID()}@example.test`;
  const memberEmail = `member-${randomUUID()}@example.test`;
  const memberContext = await browser.newContext({ viewport: { width: 390, height: 844 } });

  try {
    await owner.goto("/logowanie");
    await signup(owner, "Iga testowa", ownerEmail);
    await expect(owner.getByRole("heading", { name: "Zadania" })).toBeVisible();
    await owner.getByText("Nowe gospodarstwo", { exact: true }).click();
    await owner.getByLabel("Nazwa gospodarstwa").fill("Nasz dom testowy");
    await owner.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
    await expect(owner.getByRole("region", { name: "Wspólne" })).toBeVisible();
    const houseUrl = owner.url();
    await addTask(owner, "Prywatne zadanie Igi", "personal");
    await addTask(owner, "Opłacić rachunek domowy", "household");
    await owner.getByText("Domownicy i zaproszenia", { exact: true }).click();
    const sendInvite = async () => {
      await owner.getByLabel("Adres e-mail domownika").fill(memberEmail);
      await owner.getByRole("button", { name: "Wyślij zaproszenie" }).click();
      await expect(owner.getByRole("status").getByText("Wysłano zaproszenie.")).toBeVisible();
    };
    await sendInvite();
    const first = await mailLink(request, memberEmail, invitationSubject);

    const wrongAccount = await owner.context().newPage();
    await wrongAccount.goto(first.url);
    await expect(wrongAccount.getByText(/Zaproszenie jest niedostępne/)).toBeVisible();
    await expect(wrongAccount.getByRole("button", { name: "Dołącz do gospodarstwa" })).toHaveCount(0);
    await wrongAccount.close();

    const member = await memberContext.newPage();
    await member.goto(first.url);
    await expect(member).toHaveURL(/\/logowanie\?zaproszenie=/);
    await signup(member, "Olek testowy", memberEmail);
    await expect(member).toHaveURL(first.url);
    await expect(member.getByRole("button", { name: "Dołącz do gospodarstwa" })).toHaveCount(0);
    await member.getByRole("button", { name: "Wyślij link potwierdzający" }).click();
    await expect(member.getByRole("status")).toContainText("Sprawdź pocztę");
    const verification = await mailLink(request, memberEmail, verificationSubject);
    await member.goto(verification.url);
    await expect(member).toHaveURL(first.url);
    await expect(member.getByText("Nasz dom testowy")).toBeVisible();
    expect(await member.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await member.getByRole("button", { name: "Dołącz do gospodarstwa" }).click();
    await expect(member).toHaveURL(houseUrl);
    await expect(member.getByText("Opłacić rachunek domowy")).toBeVisible();
    await expect(member.getByText("Prywatne zadanie Igi")).toHaveCount(0);
    await expect(member.getByText("Domownicy i zaproszenia")).toHaveCount(0);
    await addTask(member, "Prywatne zadanie Olka", "personal");

    await owner.reload();
    await expect(owner.getByText("Prywatne zadanie Olka")).toHaveCount(0);
    await expect(owner.getByText("Opłacić rachunek domowy")).toBeVisible();
    await owner.getByText("Domownicy i zaproszenia", { exact: true }).click();
    await owner.getByRole("button", { name: "Usuń domownika — Olek testowy" }).click();
    await expect(owner.getByText("Olek testowy")).toHaveCount(0);

    await member.reload();
    await expect(member.getByText("To gospodarstwo jest niedostępne.")).toBeVisible();
    await expect(member.getByText("Opłacić rachunek domowy")).toHaveCount(0);
    await expect(member.getByText("Prywatne zadanie Olka")).toBeVisible();
    await expect(member.getByRole("button", { name: "Wyloguj" })).toBeVisible();
    await member.goto(first.url);
    await expect(member.getByText(/Zaproszenie jest niedostępne/)).toBeVisible();

    await sendInvite();
    const second = await mailLink(request, memberEmail, invitationSubject, first.id);
    expect(second.url).not.toBe(first.url);
    await owner.getByRole("button", { name: `Anuluj zaproszenie — ${memberEmail}` }).click();
    await expect(owner.getByRole("heading", { name: "Oczekujące zaproszenia" })).toHaveCount(0);
    await member.goto(second.url);
    await expect(member.getByText(/Zaproszenie jest niedostępne/)).toBeVisible();
    await expect(member.getByRole("button", { name: "Dołącz do gospodarstwa" })).toHaveCount(0);
  } finally {
    await memberContext.close();
  }
});
