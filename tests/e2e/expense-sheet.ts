import { expect, type Locator } from "@playwright/test";

/**
 * Opens the expense sheet ("Dodaj wydatek", "Wróć do szkicu wydatku" or the budget tab bar button) and
 * waits until it has finished opening, then returns its form.
 *
 * The sheet finishes opening in its `toggle` handler (expense-form.tsx), which runs as a separate task
 * after the click and moves focus to the amount. Typing before that is a race: Playwright's `fill` focuses
 * a field and inserts the text in two steps, so when the handler runs in between, the text lands in the
 * amount and the field the test meant stays empty (CI run 48367645428: an empty description blocked the
 * save, so the expected alert never came). The focused amount is the signal that the sheet is ready.
 */
export async function openExpenseSheet(opener: Locator) {
  const page = opener.page();
  // Hydrated first: clicked before that, the sheet opens without JavaScript and never moves focus.
  await expect(page.locator('form[aria-label="Dodaj wydatek"][data-ready="true"]').first()).toBeAttached();
  await opener.click();
  const form = page.getByRole("form", { name: "Dodaj wydatek" });
  await expect(form.getByLabel("Kwota w PLN")).toBeFocused();
  return form;
}
