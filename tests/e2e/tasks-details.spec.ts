import "dotenv/config";
import { randomUUID } from "node:crypto";
import { expect, test, type Browser, type Page } from "./test";
import { addButton } from "./add-button";
import { Client } from "pg";
import { requiredEnv } from "../../src/lib/env";
import { timeInWarsaw, todayInWarsaw } from "../../src/lib/warsaw-date";
import { addDays } from "../../src/modules/tasks/grouping";
import { signUpWithHousehold } from "./signup";

const phone = { width: 390, height: 844 };
const row = (page: Page, title: string) => page.locator(".task-group:not(.task-group-done) .task-row").filter({ hasText: title });
const step = (page: Page, name: string) => page.getByRole("checkbox", { name, exact: true });
const fits = async (page: Page, width: number) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

/** A second member, added straight to the household: the invitation has its own tests. */
async function joinHousehold(browser: Browser, household: string, name: string) {
  const context = await browser.newContext({ viewport: phone });
  const page = await context.newPage();
  const email = `${randomUUID()}@example.test`;
  await page.goto("/logowanie");
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill(name);
  await page.getByLabel("Adres e-mail").fill(email);
  await page.getByLabel("Hasło").fill(randomUUID());
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
  const database = new Client({ connectionString: requiredEnv("AUTH_DATABASE_URL") });
  await database.connect();
  try {
    await database.query(`insert into public.member (id, organization_id, user_id, role, created_at)
      select $1, $2, id, 'member', now() from public."user" where email = $3`, [randomUUID(), household, email]);
  } finally {
    await database.end();
  }
  return { page, context };
}

async function openAdd(page: Page, title: string) {
  await addButton(page, "zadanie").click();
  const form = page.getByRole("form", { name: "Dodaj zadanie" });
  await form.getByLabel("Nazwa zadania").fill(title);
  return form;
}

async function save(form: ReturnType<Page["getByRole"]>) {
  await form.getByRole("button", { name: "Zapisz zadanie" }).click();
  await expect(form.getByRole("status")).toHaveText("Dodano zadanie.");
  await form.getByRole("button", { name: "Zamknij" }).click();
}

test("godzina, notatka i podpunkty na telefonie, także na Pulpicie i w Kalendarzu", async ({ page }) => {
  await page.setViewportSize(phone);
  const today = todayInWarsaw();
  const tomorrow = addDays(today, 1);
  const household = await signUpWithHousehold(page);
  await page.goto(`/zadania?dom=${household}`);

  // The quick way stays quick: the note and the steps are folded.
  const plain = await openAdd(page, "Bez godziny");
  await expect(plain.getByLabel("Notatka")).toBeHidden();
  await plain.getByLabel("Zaplanowany dzień").fill(tomorrow);
  await save(plain);

  const form = await openAdd(page, "Generalne porządki");
  await form.getByLabel("Godzina").fill("17:30");
  await form.getByRole("button", { name: "Zapisz zadanie" }).click();
  await expect(form.getByRole("alert")).toHaveText("Wybierz też dzień. Godzina bez dnia nie działa.");
  await form.getByLabel("Zaplanowany dzień").fill(tomorrow);
  await form.getByText("Notatka i podpunkty", { exact: true }).click();
  await form.getByLabel("Notatka", { exact: true }).fill("Środki są w szafce.\nLista: https://example.com/lista. <b>nie HTML</b>");
  await form.getByLabel("Podpunkty").fill("Kuchnia\nŁazienka");
  await save(form);

  // The time puts it first although it is in the same day; the row says what is inside.
  const rows = page.getByRole("region", { name: "Jutro" }).locator(".task-row");
  await expect(rows.first()).toContainText("Generalne porządki");
  const task = row(page, "Generalne porządki");
  await expect(task.locator("time")).toHaveText("17:30");
  await expect(task.locator("time")).toHaveAttribute("datetime", `${tomorrow}T17:30`);
  await expect(task.locator(".task-row-meta")).toContainText("0/2");

  // Reading and ticking need no edit.
  await task.getByText("Generalne porządki", { exact: true }).click();
  await expect(task.locator(".task-note")).toHaveText("Środki są w szafce.\nLista: https://example.com/lista. <b>nie HTML</b>");
  const link = task.getByRole("link", { name: "https://example.com/lista" });
  await expect(link).toHaveAttribute("href", "https://example.com/lista");
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", /noopener noreferrer/);
  await expect(task.getByRole("form", { name: "Edytuj zadanie Generalne porządki" })).toBeHidden();
  await step(page, "Kuchnia").click();
  await expect(step(page, "Kuchnia")).toBeChecked();
  await expect(task.locator(".task-row-meta")).toContainText("1/2");

  // Enter adds and keeps the field ready; a pasted list becomes many steps.
  const field = task.getByLabel("Nowy podpunkt");
  await field.fill("Balkon");
  await field.press("Enter");
  await expect(step(page, "Balkon")).toBeVisible();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("");
  await field.fill("- Okna\n- Podłogi\n\n- Kurze");
  await field.press("Enter");
  await expect(task.getByRole("checkbox")).toHaveText(["Kuchnia", "Łazienka", "Balkon", "Okna", "Podłogi", "Kurze"]);
  await field.fill("a".repeat(161));
  await field.press("Enter");
  await expect(task.getByRole("alert")).toHaveText("Podpunkt może mieć do 160 znaków.");
  await expect(field).toHaveValue("a".repeat(161));
  await field.fill("");

  // Renaming, moving from the keyboard and deleting.
  await task.getByText("Zmień podpunkty", { exact: true }).click();
  await expect(step(page, "Kuchnia")).toBeHidden();
  await task.getByLabel("Nazwa podpunktu 1").fill("Kuchnia i spiżarnia");
  await task.getByLabel("Nazwa podpunktu 1").press("Enter");
  const down = task.getByRole("button", { name: "Kuchnia i spiżarnia: w dół" });
  await down.focus();
  await down.press("Enter");
  await expect(task.getByLabel("Nazwa podpunktu 2")).toHaveValue("Kuchnia i spiżarnia");
  await expect(down).toBeFocused();
  await task.getByRole("button", { name: "Usuń podpunkt Kurze" }).click();
  await expect(task.locator(".task-steps-edit li")).toHaveCount(5);
  await fits(page, phone.width);
  await task.getByText("Gotowe", { exact: true }).click();
  await expect(task.getByRole("checkbox")).toHaveText(["Łazienka", "Kuchnia i spiżarnia", "Balkon", "Okna", "Podłogi"]);
  await expect(step(page, "Kuchnia i spiżarnia")).toBeChecked();

  // Ticking everything does not complete the task.
  for (const name of ["Łazienka", "Balkon", "Okna", "Podłogi"]) await step(page, name).click();
  await expect(task.locator(".task-row-meta")).toContainText("5/5");
  await expect(task.locator(".task-steps")).toHaveAttribute("aria-busy", "false");
  await page.reload();
  await expect(task.locator(".task-row-meta")).toContainText("5/5");
  await expect(page.getByRole("button", { name: "Ukończ zadanie Generalne porządki" })).toBeVisible();

  await page.goto(`/kalendarz?dom=${household}&panel=${tomorrow}`);
  const entries = page.getByRole("dialog").locator('.cal-entry[data-kind="task"]');
  await expect(entries.first()).toContainText("Generalne porządki");
  await expect(entries.first()).toContainText("17:30");

  // Today's task after its time is still today's.
  await page.goto(`/zadania?dom=${household}`);
  const early = await openAdd(page, "O północy");
  await early.getByLabel("Zaplanowany dzień").fill(today);
  await early.getByLabel("Godzina").fill("00:00");
  await save(early);
  await page.goto(`/?dom=${household}`);
  const agenda = page.getByRole("region", { name: "Na dziś" }).locator(".task-row").filter({ hasText: "O północy" });
  await expect(agenda.locator("time")).toContainText("00:00");
  if (timeInWarsaw() > "00:01") await expect(agenda.locator("time")).toHaveClass("task-row-late");
  await page.goto(`/zadania?dom=${household}`);
  await expect(page.getByRole("region", { name: "Dziś" })).toContainText("O północy");
  await expect(page.getByRole("region", { name: "Zaległe" })).toHaveCount(0);
});

test("na zmianę: dwie osoby, kolej po ukończeniu, cofnięcie i konflikt notatki", async ({ page, browser }) => {
  await page.setViewportSize(phone);
  const household = await signUpWithHousehold(page);
  const other = await joinHousehold(browser, household, "Olek testowy");
  await page.goto(`/zadania?dom=${household}&widok=wspolne`);

  const form = await openAdd(page, "Odkurzanie");
  await form.getByLabel("Osoba").selectOption({ label: "Na zmianę" });
  await expect(form.getByText("To działa w zadaniu, które się powtarza.", { exact: false })).toBeVisible();
  await form.getByRole("button", { name: "Zapisz zadanie" }).click();
  await expect(form.getByRole("alert")).toContainText("działa tylko w zadaniu, które się powtarza");
  await expect(form.getByLabel("Po wykonaniu", { exact: false }).first()).toBeVisible();
  await form.getByLabel("Według kalendarza").check();
  await form.getByLabel("Jak często").selectOption("daily");
  await form.getByRole("button", { name: "Olek testowy: wcześniej" }).click();
  await expect(form.getByRole("button", { name: "Olek testowy: później" })).toBeFocused();
  await save(form);

  const task = row(page, "Odkurzanie");
  await expect(task).toContainText("Kolej: Olek testowy");
  // Iga does it on Olek's turn: it is Iga's now. An undo gives the turn back.
  await page.getByRole("button", { name: "Ukończ zadanie Odkurzanie" }).click();
  await expect(task.locator(".task-turn")).toHaveText("Kolej: Iga testowa");
  await page.locator("details.task-group-done > summary").click();
  await page.getByRole("button", { name: "Przywróć zadanie Odkurzanie" }).click();
  await expect(task.locator(".task-turn")).toHaveText("Kolej: Olek testowy");

  await task.getByText("Odkurzanie", { exact: true }).click();
  await expect(task.getByText("Kolej: Olek testowy → Iga testowa")).toBeVisible();
  await task.getByText("Edytuj zadanie", { exact: true }).click();
  const edit = page.getByRole("form", { name: "Edytuj zadanie Odkurzanie" });
  await expect(edit.locator(".task-turns li").first()).toContainText("Olek testowy teraz");
  await expect(edit.locator(".task-turns li").last()).toContainText("Iga testowa następnie");

  // Olek writes a note while Iga is writing hers.
  await other.page.goto(`/zadania?dom=${household}&widok=wspolne`);
  await row(other.page, "Odkurzanie").getByText("Odkurzanie", { exact: true }).click();
  await row(other.page, "Odkurzanie").getByText("Edytuj zadanie", { exact: true }).click();
  const otherEdit = other.page.getByRole("form", { name: "Edytuj zadanie Odkurzanie" });
  await otherEdit.getByLabel("Notatka").fill("Worki są w szafie.");
  await otherEdit.getByRole("button", { name: "Zapisz zmiany" }).click();
  await expect(row(other.page, "Odkurzanie").locator(".task-note")).toHaveText("Worki są w szafie.");

  await edit.getByLabel("Notatka").fill("Tylko salon.");
  // A step added on the way refreshes the page and leaves the typed note alone.
  await task.getByLabel("Nowy podpunkt").fill("Dywan");
  await task.getByLabel("Nowy podpunkt").press("Enter");
  await expect(step(page, "Dywan")).toBeVisible();
  await expect(edit.getByLabel("Notatka")).toHaveValue("Tylko salon.");
  await edit.getByRole("button", { name: "Zapisz zmiany" }).click();
  await expect(edit.getByRole("alert")).toContainText("Ktoś w międzyczasie zmienił notatkę.");
  await expect(edit.getByText("Worki są w szafie.")).toBeVisible();
  await expect(edit.getByLabel("Notatka")).toHaveValue("Tylko salon.");
  await fits(page, phone.width);
  await edit.getByLabel("Notatka").fill("Tylko salon. Worki są w szafie.");
  await edit.getByRole("button", { name: "Zapisz zmiany" }).click();
  await expect(edit).toBeHidden();
  await expect(task.locator(".task-note")).toHaveText("Tylko salon. Worki są w szafie.");

  // Both tick different steps from pages opened before either did.
  await task.getByLabel("Nowy podpunkt").fill("Schody");
  await task.getByLabel("Nowy podpunkt").press("Enter");
  await expect(step(page, "Schody")).toBeVisible();
  await other.page.reload();
  await row(other.page, "Odkurzanie").getByText("Odkurzanie", { exact: true }).click();
  await Promise.all([step(page, "Dywan").click(), step(other.page, "Schody").click()]);
  await expect(step(page, "Dywan")).toBeChecked();
  await expect(step(other.page, "Schody")).toBeChecked();
  // A tick shows at once; reload only when both are saved.
  for (const each of [page, other.page]) await expect(row(each, "Odkurzanie").locator(".task-steps")).toHaveAttribute("aria-busy", "false");
  await page.reload();
  await expect(task.locator(".task-row-meta")).toContainText("2/2");
  await other.context.close();
});

test("bez JavaScriptu: dodanie ze szczegółami, odhaczanie i zmiana podpunktów, edycja notatki", async ({ page, browser }) => {
  const today = todayInWarsaw();
  const household = await signUpWithHousehold(page);
  const context = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState(), viewport: phone });
  const plain = await context.newPage();
  await plain.goto(`/zadania?dom=${household}`);
  await plain.locator(".task-add > summary").click();
  const form = plain.getByRole("form", { name: "Dodaj zadanie" });
  await form.getByLabel("Nazwa zadania").fill("Pakowanie");
  await form.getByLabel("Godzina").fill("23:59");
  await form.getByText("Notatka i podpunkty", { exact: true }).click();
  await form.getByLabel("Podpunkty").fill("Bilety\nŁadowarka");
  await form.getByRole("button", { name: "Zapisz zadanie" }).click();
  // The refused form comes back as typed.
  await expect(form.getByRole("alert")).toHaveText("Wybierz też dzień. Godzina bez dnia nie działa.");
  await expect(form.getByLabel("Podpunkty")).toHaveValue("Bilety\nŁadowarka");
  await form.getByLabel("Zaplanowany dzień").fill(today);
  await form.getByRole("button", { name: "Zapisz zadanie" }).click();
  // Saved: Safari drops a form still being sent when another page is opened.
  await expect(form.getByRole("alert")).toHaveCount(0);
  await plain.goto(`/zadania?dom=${household}`);

  const task = row(plain, "Pakowanie");
  await expect(task.locator("time")).toHaveText("23:59");
  await task.getByText("Pakowanie", { exact: true }).click();
  await step(plain, "Bilety").click();
  // The row stays open, so the next one is at hand.
  await expect(step(plain, "Bilety")).toBeChecked();
  await task.getByLabel("Nowy podpunkt").fill("Paszport\nKlucze");
  await task.getByRole("button", { name: "Dodaj", exact: true }).click();
  await expect(task.getByRole("checkbox")).toHaveText(["Bilety", "Ładowarka", "Paszport", "Klucze"]);
  await task.getByText("Zmień podpunkty", { exact: true }).click();
  await task.getByLabel("Nazwa podpunktu 4").fill("Klucze i portfel");
  await task.getByRole("form", { name: "Podpunkt Klucze" }).getByRole("button", { name: "Zapisz" }).click();
  await expect(step(plain, "Klucze i portfel")).toBeVisible();
  await task.getByText("Edytuj zadanie", { exact: true }).click();
  const edit = plain.getByRole("form", { name: "Edytuj zadanie Pakowanie" });
  await edit.getByLabel("Notatka").fill("Pociąg o 6:10\nPeron 3");
  await edit.getByRole("button", { name: "Zapisz zmiany" }).click();
  await task.getByText("Pakowanie", { exact: true }).click();
  await expect(task.locator(".task-note")).toHaveText("Pociąg o 6:10\nPeron 3");
  await context.close();
});
