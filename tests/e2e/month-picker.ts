import { expect, type Page } from "@playwright/test";
import { formatMonth } from "../../src/modules/budget/plan";

/** Picks a month (`YYYY-MM`) in the budget's own list, stepping through the years when it is not in the listed one. */
export async function chooseMonth(page: Page, month: string) {
  const picker = page.locator(".month-picker");
  await picker.locator("summary").click();
  const year = Number(month.slice(0, 4));
  const listed = picker.locator(".month-picker-year > p");
  for (let shown = Number(await listed.textContent()); shown !== year; shown += Math.sign(year - shown)) {
    await picker.getByRole("link", { name: shown > year ? /^Poprzedni rok/ : /^Następny rok/ }).click();
    await expect(listed).toHaveText(String(shown + Math.sign(year - shown)));
  }
  await picker.getByRole("link", { name: formatMonth(month), exact: true }).click();
  await expect(picker.locator("summary")).toContainText(formatMonth(month));
}
