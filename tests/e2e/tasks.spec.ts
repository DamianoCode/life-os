import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { todayInWarsaw } from "../../src/lib/warsaw-date";
import { addDays } from "../../src/modules/tasks/grouping";

async function addTask(page: Page, { title, date, scope, assignee }: {
  title: string;
  date?: string;
  scope?: "personal" | "household";
  assignee?: string;
}) {
  await page.getByText("Dodaj zadanie", { exact: true }).click();
  const form = page.getByRole("form", { name: "Dodaj zadanie" });
  await form.getByLabel("Nazwa zadania").fill(title);
  if (date) await form.getByLabel("Zaplanowany dzień").fill(date);
  if (scope) await form.getByLabel("Widoczność").selectOption(scope);
  if (assignee) await form.getByLabel("Osoba").selectOption({ label: assignee });
  await form.getByRole("button", { name: "Zapisz zadanie" }).click();
  await expect(form.getByRole("status")).toHaveText("Dodano zadanie.");
  await form.getByRole("button", { name: "Zamknij" }).click();
  await expect(form).toBeHidden();
}

function group(page: Page, name: string) {
  return page.getByRole("region", { name });
}

test("rejestracja, grupy, przypisanie, edycja, usuwanie, trwałość oraz widok mobilny", async ({ page }) => {
  const email = `${randomUUID()}@example.test`;
  const password = randomUUID();
  const today = todayInWarsaw();

  await page.goto("/zadania");
  await expect(page).toHaveURL(/\/logowanie$/);
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill("Iga testowa");
  await page.getByLabel("Adres e-mail").fill(email);
  await page.getByLabel("Hasło").fill(password);
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
  await page.goto("/zadania");
  await expect(page.getByRole("heading", { name: "Zadania" })).toBeVisible();
  await expect(page.getByText("Tu pojawią się zadania widoczne tylko dla Ciebie.")).toBeVisible();

  // A task planned for yesterday is overdue.
  await addTask(page, { title: "Odebrać paczkę", date: addDays(today, -1) });
  await expect(group(page, "Zaległe").getByText("Odebrać paczkę", { exact: true })).toBeVisible();
  await expect(group(page, "Zaległe").getByText("wczoraj", { exact: true })).toBeVisible();

  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Mieszkanie testowe");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  await page.goto(`/zadania?dom=${new URL(page.url()).searchParams.get("dom")}`);
  const scopes = page.getByRole("navigation", { name: "Widok zadań" });
  await expect(scopes.getByRole("link", { name: "Wszystkie" })).toHaveAttribute("aria-current", "page");

  // Shared task with an assignee, planned for today.
  await addTask(page, { title: "Zapłacić rachunek", date: today, scope: "household", assignee: "Iga testowa" });
  const billRow = group(page, "Dziś").getByRole("listitem").filter({ hasText: "Zapłacić rachunek" });
  await expect(billRow.getByText("Wspólne", { exact: true })).toBeVisible();
  await expect(billRow.getByText("Przypisane: Iga testowa")).toBeAttached();
  await expect(billRow.locator(".person-badge")).toHaveText("IT");

  await scopes.getByRole("link", { name: "Prywatne" }).click();
  await expect(page).toHaveURL(/\/zadania\?dom=[^&]+&widok=prywatne$/);
  const legacyQuery = new URL(page.url()).searchParams;
  legacyQuery.append("tag", "zażółć");
  legacyQuery.append("tag", "");
  await page.goto(`/?${legacyQuery}`);
  await expect(page).toHaveURL(`/zadania?${legacyQuery}`);
  await expect(page.getByText("Zapłacić rachunek", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Odebrać paczkę", { exact: true })).toBeVisible();
  await scopes.getByRole("link", { name: "Wspólne" }).click();
  await expect(page.getByText("Odebrać paczkę", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Zapłacić rachunek", { exact: true })).toBeVisible();
  await scopes.getByRole("link", { name: "Wszystkie" }).click();

  // Edit title, day and assignee.
  await page.getByText("Zapłacić rachunek", { exact: true }).click();
  const edit = page.getByRole("form", { name: "Edytuj zadanie Zapłacić rachunek" });
  await edit.getByLabel("Nazwa zadania").fill("Zapłacić rachunek za prąd");
  await edit.getByLabel("Dzień").fill(addDays(today, 1));
  await edit.getByLabel("Osoba").selectOption({ label: "Bez osoby" });
  await edit.getByRole("button", { name: "Zapisz zmiany" }).click();
  const renamed = group(page, "Jutro").getByRole("listitem").filter({ hasText: "Zapłacić rachunek za prąd" });
  await expect(renamed).toBeVisible();
  await expect(renamed.locator(".person-badge")).toHaveCount(0);
  await expect(page.getByText("Zapłacić rachunek", { exact: true })).toHaveCount(0);

  // Delete asks for confirmation in the page.
  await addTask(page, { title: "Zadanie do usunięcia" });
  await page.getByText("Zadanie do usunięcia", { exact: true }).click();
  const doomed = page.getByRole("listitem").filter({ hasText: "Zadanie do usunięcia" });
  await doomed.getByText("Usuń zadanie", { exact: true }).click();
  const confirm = page.getByRole("form", { name: "Potwierdź usunięcie zadania Zadanie do usunięcia" });
  await confirm.getByRole("button", { name: "Anuluj" }).click();
  await expect(confirm).toBeHidden();
  await expect(page.getByText("Zadanie do usunięcia", { exact: true })).toBeVisible();
  await doomed.getByText("Usuń zadanie", { exact: true }).click();
  await confirm.getByRole("button", { name: "Tak, usuń" }).click();
  await expect(page.getByText("Zadanie do usunięcia", { exact: true })).toHaveCount(0);

  // Phone: complete and restore, finished tasks fold away, nothing scrolls sideways.
  await page.setViewportSize({ width: 360, height: 780 });
  await page.getByRole("button", { name: "Ukończ zadanie Zapłacić rachunek za prąd" }).click();
  const done = page.locator("details.task-group-done");
  await expect(done.locator("> summary")).toContainText("Ukończone");
  await expect(done.locator("> summary")).toContainText("1 zadanie");
  await expect(page.getByRole("button", { name: "Przywróć zadanie Zapłacić rachunek za prąd" })).toBeHidden();
  await page.reload();
  await done.locator("> summary").click();
  await page.getByRole("button", { name: "Przywróć zadanie Zapłacić rachunek za prąd" }).click();
  await expect(group(page, "Jutro").getByRole("button", { name: "Ukończ zadanie Zapłacić rachunek za prąd" })).toBeVisible();
  await addTask(page, { title: "Kupić żarówki", scope: "household" });
  await expect(group(page, "Bez terminu").getByText("Kupić żarówki", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

  await page.getByLabel("Menu", { exact: true }).click();
  await page.getByRole("button", { name: "Wyloguj" }).click();
  await expect(page).toHaveURL(/\/logowanie$/);
  await page.getByLabel("Adres e-mail").fill(email);
  await page.getByLabel("Hasło").fill(password);
  await page.getByRole("button", { name: "Zaloguj się" }).click();
  await expect(page).toHaveURL("/");
  // Pulpit's "Na dziś" lists the overdue task; the rest is on Zadania.
  await expect(page.getByRole("region", { name: "Na dziś" }).getByText("Odebrać paczkę", { exact: true })).toBeVisible();
  await page.goto("/zadania");
  await expect(page.getByText("Odebrać paczkę", { exact: true })).toBeVisible();
  await expect(page.getByText("Zapłacić rachunek za prąd", { exact: true })).toBeVisible();
});
