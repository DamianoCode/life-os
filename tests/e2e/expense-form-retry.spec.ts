import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { openExpenseSheet } from "./expense-sheet";
import { mailLink } from "./mailpit";

const invitationSubject = "Life OS — zaproszenie do gospodarstwa";
const verificationSubject = "Life OS — potwierdź adres e-mail";

async function signup(page: Page, name: string, email: string) {
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill(name);
  await page.getByLabel("Adres e-mail").fill(email);
  await page.getByLabel("Hasło").fill(randomUUID());
  await page.getByRole("button", { name: "Utwórz konto" }).click();
}

// React resets a form after each action, also a refused one; the expense form must still send what it shows.
test("Dodaj wydatek po odmowie zapisu wysyła wybranego płatnika i kategorię", async ({ page, browser, request }) => {
  test.setTimeout(90_000);
  await page.goto("/logowanie");
  await signup(page, "Iga testowa", `retry-${randomUUID()}@example.test`);
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Dom formularza");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  const householdId = new URL(page.url()).searchParams.get("dom") ?? "";

  // A second member, so the payer can differ from the default (the person filling the form).
  const memberEmail = `retry-member-${randomUUID()}@example.test`;
  const memberContext = await browser.newContext();
  try {
    const member = await memberContext.newPage();
    await page.goto(`/gospodarstwo?dom=${householdId}`);
    await page.getByLabel("Adres e-mail domownika").fill(memberEmail);
    await page.getByRole("button", { name: "Wyślij zaproszenie" }).click();
    await expect(page.getByRole("status").getByText("Wysłano zaproszenie.")).toBeVisible();
    const invitation = await mailLink(request, memberEmail, invitationSubject);
    await member.goto(invitation.url);
    await signup(member, "Olek testowy", memberEmail);
    await expect(member).toHaveURL(invitation.url);
    await member.getByRole("button", { name: "Wyślij link potwierdzający" }).click();
    const verification = await mailLink(request, memberEmail, verificationSubject);
    await member.goto(verification.url);
    await member.getByRole("button", { name: "Dołącz do gospodarstwa" }).click();
    await expect(member).not.toHaveURL(/zaproszenie/);
  } finally {
    await memberContext.close();
  }

  await page.goto(`/budzet?dom=${encodeURIComponent(householdId)}`);
  const form = await openExpenseSheet(page.getByRole("navigation", { name: "Sekcje budżetu" }).getByRole("button", { name: "Dodaj wydatek" }));
  await form.getByLabel("Opis wydatku").fill("Bilet miesięczny");
  await form.getByLabel("Kategoria", { exact: true }).selectOption("transport");
  await form.getByLabel("Płatnik").selectOption({ label: "Olek testowy" });
  // Refused by the server: the amount must be above zero.
  await form.getByLabel("Kwota w PLN").fill("0");
  await form.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(form.getByLabel("Kwota w PLN")).toHaveAccessibleDescription(/Podaj kwotę większą od zera/);
  await expect(form.getByLabel("Kategoria", { exact: true })).toHaveValue("transport");
  await expect(form.getByLabel("Płatnik")).toHaveValue(/.+/);
  await expect(form.getByLabel("Płatnik").locator("option:checked")).toHaveText("Olek testowy");

  await form.getByLabel("Kwota w PLN").fill("119");
  await form.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(form.getByRole("status")).toHaveText("Zapisano wydatek.");
  await page.goto(`/budzet?dom=${encodeURIComponent(householdId)}&widok=wydatki`);
  const row = page.locator(".expense-row").filter({ hasText: "Bilet miesięczny" });
  await expect(row).toContainText("Transport");
  await expect(row).toContainText("Olek testowy");
});
