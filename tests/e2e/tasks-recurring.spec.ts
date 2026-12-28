import "dotenv/config";
import { expect, test, type Page } from "@playwright/test";
import { todayInWarsaw } from "../../src/lib/warsaw-date";
import { addDays } from "../../src/modules/tasks/grouping";
import { signUpWithHousehold } from "./signup";

const phone = { width: 390, height: 844 };
const row = (page: Page, title: string) => page.locator(".task-group:not(.task-group-done) .task-row").filter({ hasText: title });
const day = (page: Page, title: string) => row(page, title).locator('input[name="plannedFor"]');

test("powtarzanie na telefonie: dodanie, ukończenie, cofnięcie, pominięcie, edycja i usunięcie", async ({ page }) => {
  await page.setViewportSize(phone);
  const today = todayInWarsaw();
  const household = await signUpWithHousehold(page);
  await page.goto(`/zadania?dom=${household}&widok=wspolne`);

  // The repeat is folded; choosing the kind is enough, the rest is proposed.
  await page.getByText("Dodaj zadanie", { exact: true }).click();
  const form = page.getByRole("form", { name: "Dodaj zadanie" });
  await expect(form.getByLabel("Według kalendarza")).toBeHidden();
  await form.getByLabel("Nazwa zadania").fill("Wynieść śmieci");
  await form.getByText("Powtarzanie", { exact: true }).click();
  await form.getByLabel("Według kalendarza").check();
  await expect(form.getByText("Co tydzień: ", { exact: false })).toBeVisible();
  // A refused form keeps what was chosen and names the field.
  await form.getByLabel("Do dnia", { exact: true }).check();
  await form.getByLabel("Ostatni dzień powtarzania").fill(addDays(today, -3));
  await form.getByRole("button", { name: "Zapisz zadanie" }).click();
  await expect(form.getByText("Koniec powtarzania nie może być przed pierwszym terminem.")).toBeVisible();
  await expect(form.getByLabel("Nazwa zadania")).toHaveValue("Wynieść śmieci");
  await form.getByLabel("Nigdy").check();
  await form.getByRole("button", { name: "Zapisz zadanie" }).click();
  await expect(form.getByRole("status")).toHaveText("Dodano zadanie.");

  // The form starts afresh, folded; the second task counts from completion.
  await expect(form.getByLabel("Według kalendarza")).toBeHidden();
  await form.getByLabel("Nazwa zadania").fill("Podlać kwiaty");
  await form.getByText("Powtarzanie", { exact: true }).click();
  await form.getByLabel("Po wykonaniu", { exact: false }).first().check();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(phone.width);
  await form.getByRole("button", { name: "Zapisz zadanie" }).click();
  await expect(row(page, "Podlać kwiaty")).toBeVisible();
  await form.getByRole("button", { name: "Zamknij" }).click();
  await expect(row(page, "Wynieść śmieci")).toContainText("co tydzień");
  await expect(row(page, "Podlać kwiaty")).toContainText("14 dni po wykonaniu");

  // Completing brings the next one.
  await page.getByRole("button", { name: "Ukończ zadanie Podlać kwiaty" }).click();
  await expect(day(page, "Podlać kwiaty")).toHaveValue(addDays(today, 14));
  await page.getByRole("button", { name: "Ukończ zadanie Wynieść śmieci" }).click();
  await expect(day(page, "Wynieść śmieci")).toHaveValue(addDays(today, 7));
  await expect(row(page, "Wynieść śmieci")).toHaveCount(1);
  await row(page, "Wynieść śmieci").getByText("Wynieść śmieci", { exact: true }).click();
  await expect(row(page, "Wynieść śmieci").getByText("Ostatnio wykonane: dziś · Iga testowa")).toBeVisible();

  // Undo takes the untouched next one back.
  const done = page.locator("details.task-group-done");
  await done.locator("> summary").click();
  await page.getByRole("button", { name: "Przywróć zadanie Wynieść śmieci" }).click();
  await expect(day(page, "Wynieść śmieci")).toHaveValue(today);
  await expect(row(page, "Wynieść śmieci")).toHaveCount(1);

  // Skipping moves it on without a completion.
  await page.getByRole("button", { name: "Ukończ zadanie Wynieść śmieci" }).click();
  await expect(day(page, "Wynieść śmieci")).toHaveValue(addDays(today, 7));
  const trash = row(page, "Wynieść śmieci");
  const skip = trash.getByRole("button", { name: "Pomiń tym razem" });
  if (!(await skip.isVisible())) await trash.getByText("Wynieść śmieci", { exact: true }).click();
  await skip.click();
  await expect(day(page, "Wynieść śmieci")).toHaveValue(addDays(today, 14));

  // Now the completion cannot be undone, and the reason is said.
  await page.getByRole("button", { name: "Przywróć zadanie Wynieść śmieci" }).click();
  await expect(done.getByRole("alert")).toContainText("Nie przywrócono.");
  await expect(row(page, "Wynieść śmieci")).toHaveCount(1);

  // The calendar forecasts the coming days and leads to the task.
  await page.goto(`/kalendarz?dom=${household}&panel=${addDays(today, 21)}`);
  const forecast = page.getByRole("dialog").getByRole("link", { name: /Wynieść śmieci/ });
  await expect(forecast).toContainText("Zapowiedź");
  await expect(page.getByRole("dialog").getByRole("link", { name: /Podlać kwiaty/ })).toHaveCount(0);
  await forecast.click();
  await expect(page).toHaveURL(/\/zadania\?dom=[^&]+#zadanie-/);

  // An ordinary edit keeps the repeat; "Całe powtarzanie" stops it and keeps the history.
  if (!(await skip.isVisible())) await trash.getByText("Wynieść śmieci", { exact: true }).click();
  await trash.getByText("Edytuj zadanie", { exact: true }).click();
  const edit = trash.getByRole("form", { name: "Edytuj zadanie Wynieść śmieci" });
  await edit.getByLabel("Nazwa zadania").fill("Wynieść szkło");
  await edit.getByRole("button", { name: "Zapisz zmiany" }).click();
  const glass = row(page, "Wynieść szkło");
  await expect(glass).toContainText("co tydzień");
  await glass.getByText("Usuń zadanie", { exact: true }).click();
  const confirm = page.getByRole("form", { name: "Potwierdź usunięcie zadania Wynieść szkło" });
  await expect(confirm.getByLabel("Tylko to")).toBeChecked();
  await confirm.getByLabel("Całe powtarzanie").check();
  await confirm.getByRole("button", { name: "Tak, usuń" }).click();
  await expect(glass).toHaveCount(0);
  await expect(done.locator("> summary")).toContainText("2 zadania");
});

test("zwykłe zadanie staje się cykliczne i z powrotem, sam dzień przesuwa jeden raz", async ({ page }) => {
  const today = todayInWarsaw();
  const household = await signUpWithHousehold(page);
  await page.goto(`/zadania?dom=${household}`);
  await page.getByText("Dodaj zadanie", { exact: true }).click();
  const form = page.getByRole("form", { name: "Dodaj zadanie" });
  await form.getByLabel("Nazwa zadania").fill("Zmienić pościel");
  await form.getByRole("button", { name: "Zapisz zadanie" }).click();
  await expect(form.getByRole("status")).toHaveText("Dodano zadanie.");
  await form.getByRole("button", { name: "Zamknij" }).click();

  const task = row(page, "Zmienić pościel");
  await task.getByText("Zmienić pościel", { exact: true }).click();
  const edit = task.getByRole("form", { name: "Edytuj zadanie Zmienić pościel" });
  // A saved edit folds the form.
  const startEdit = async () => {
    await expect(edit).toBeHidden();
    await task.getByText("Edytuj zadanie", { exact: true }).click();
  };
  await startEdit();
  await edit.getByText("Powtarzanie", { exact: true }).click();
  await edit.getByLabel("Według kalendarza").check();
  await edit.getByLabel("Jak często").selectOption("daily");
  await edit.getByRole("button", { name: "Zapisz zmiany" }).click();
  await expect(task.locator(".task-row-meta")).toContainText("codziennie");
  await expect(day(page, "Zmienić pościel")).toHaveValue(today);

  await startEdit();
  await day(page, "Zmienić pościel").fill(addDays(today, 3));
  await edit.getByRole("button", { name: "Zapisz zmiany" }).click();
  await expect(task.locator(".task-row-meta time")).toHaveAttribute("datetime", addDays(today, 3));
  await expect(task.locator(".task-row-meta")).toContainText("codziennie");

  await startEdit();
  await edit.getByText("Powtarzanie", { exact: true }).click();
  await edit.getByLabel("Nie powtarzaj").check();
  await edit.getByRole("button", { name: "Zapisz zmiany" }).click();
  await expect(task.locator(".task-row-meta")).not.toContainText("codziennie");
  await page.getByRole("button", { name: "Ukończ zadanie Zmienić pościel" }).click();
  await expect(task).toHaveCount(0);
});

test("bez JavaScriptu: dodanie i ukończenie zadania cyklicznego", async ({ page, browser }) => {
  const today = todayInWarsaw();
  const household = await signUpWithHousehold(page);
  const context = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState(), viewport: phone });
  const plain = await context.newPage();
  await plain.goto(`/zadania?dom=${household}`);
  const form = plain.getByRole("form", { name: "Dodaj zadanie" });
  await plain.locator(".task-add > summary").click();
  await form.getByLabel("Nazwa zadania").fill("Odkurzyć");
  await form.getByText("Powtarzanie", { exact: true }).click();
  await expect(form.getByLabel("Jak często")).toBeHidden();
  await form.getByLabel("Według kalendarza").check();
  await form.locator('input[name="repeatInterval"]').fill("2");
  await form.getByLabel("Do dnia", { exact: true }).check();
  await form.getByLabel("Ostatni dzień powtarzania").fill(addDays(today, -1));
  await form.getByRole("button", { name: "Zapisz zadanie" }).click();
  // Refused: the form comes back open, with what was typed and the error at its field.
  await expect(form.getByText("Koniec powtarzania nie może być przed pierwszym terminem.")).toBeVisible();
  await expect(form.getByLabel("Nazwa zadania")).toHaveValue("Odkurzyć");
  await expect(form.locator('input[name="repeatInterval"]')).toHaveValue("2");
  await form.getByLabel("Nigdy").check();
  await form.getByRole("button", { name: "Zapisz zadanie" }).click();
  await expect(form.getByRole("status")).toHaveText("Dodano zadanie.");

  await plain.goto(`/zadania?dom=${household}`);
  await expect(row(plain, "Odkurzyć")).toContainText("co 2 tygodnie");
  await plain.getByRole("button", { name: "Ukończ zadanie Odkurzyć" }).click();
  await expect(plain.locator("details.task-group-done > summary")).toContainText("1 zadanie");
  await expect(day(plain, "Odkurzyć")).toHaveValue(addDays(today, 14));
  await context.close();
});
