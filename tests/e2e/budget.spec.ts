import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { currentMonth, formatAmount } from "../../src/modules/budget/plan";

const amount = (pln: number) => formatAmount(BigInt(pln) * 100n);

async function openNewHouseholdBudget(page: Page) {
  await page.goto("/logowanie");
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill("Iga testowa");
  await page.getByLabel("Adres e-mail").fill(`${randomUUID()}@example.test`);
  await page.getByLabel("Hasło").fill(randomUUID());
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByText("Nowe gospodarstwo", { exact: true }).click();
  await page.getByLabel("Nazwa gospodarstwa").fill("Mieszkanie testowe");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await page.getByRole("link", { name: "Plan budżetu" }).click();
}

test("mobilny budżet pokazuje wynik miesiąca, odzyskuje szkice i prowadzi do błędnego pola", async ({ page, context }) => {
  const month = currentMonth();
  const firstDay = new Date(`${month}-01T00:00:00Z`);
  firstDay.setUTCMonth(firstDay.getUTCMonth() + 1);
  const future = firstDay.toISOString().slice(0, 7);

  await page.setViewportSize({ width: 390, height: 844 });
  await openNewHouseholdBudget(page);

  const overview = page.getByRole("region", { name: "Podsumowanie miesiąca" });
  await expect(overview.getByText(amount(0))).toBeInViewport();
  await expect(overview.getByText("Brak planu")).toBeVisible();
  await expect(page.getByLabel("Opis wydatku")).toBeHidden();
  await overview.getByRole("link", { name: "Utwórz plan" }).click();
  await expect(page.getByRole("heading", { name: "Utwórz plan" })).toBeFocused();

  const food = page.getByRole("textbox", { name: "Żywność", exact: true });
  await food.fill("300,00");
  await page.getByRole("textbox", { name: "Iga testowa" }).fill("500,00");
  await expect(page.getByRole("heading", { name: "Plan po zmianach" })).toBeVisible();
  await expect(page.getByLabel("Podsumowanie planu").getByText(amount(200))).toBeVisible();
  await page.getByRole("button", { name: "Zapisz plan" }).click();
  await expect(page.getByText("Zapisano plan miesiąca.")).toBeVisible();

  await food.fill("432,00");
  await overview.getByText("Dodaj wydatek", { exact: true }).click();
  await page.getByLabel("Opis wydatku").fill("Zakupy spożywcze");
  await page.getByLabel("Kwota w PLN").fill("0");
  await page.getByLabel("Kategoria").selectOption("food");
  const monthInput = page.locator("input[type=month]");
  await monthInput.fill(future);
  await page.getByRole("button", { name: "Pokaż miesiąc" }).click();
  await expect(overview.getByText(/^Wydatki i wpłaty dodasz od/)).toBeVisible();
  await expect(page.getByLabel("Opis wydatku")).toHaveCount(0);
  await expect(food).toHaveValue("0,00");
  await monthInput.fill(month);
  await page.getByRole("button", { name: "Pokaż miesiąc" }).click();
  await expect(food).toHaveValue("432,00");
  await overview.getByText("Wróć do szkicu wydatku").click();
  await expect(page.getByLabel("Opis wydatku")).toHaveValue("Zakupy spożywcze");
  await expect(page.getByLabel("Kategoria")).toHaveValue("food");
  await page.getByRole("button", { name: "Zapisz wydatek" }).click();
  const expenseAmount = page.getByLabel("Kwota w PLN");
  await expect(expenseAmount).toBeFocused();
  await expect(expenseAmount).toHaveAccessibleDescription("Podaj kwotę większą od zera, np. 12,50.");
  await expenseAmount.fill("328,00");
  await page.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(overview.getByText(amount(328))).toBeVisible();
  await expect(overview.getByText("Ponad limit")).toBeVisible();
  await expect(overview.getByText(amount(28), { exact: true })).toBeVisible();
  await expect(page.getByLabel("Opis wydatku")).toHaveValue("");

  await food.fill("432,001");
  await page.getByRole("button", { name: "Zapisz plan" }).click();
  await expect(food).toBeFocused();
  await expect(food).toHaveAccessibleDescription("Podaj kwotę od zera, np. 12,50.");
  await expect(food).toHaveValue("432,001");

  await food.fill("432,00");
  const otherTab = await context.newPage();
  try {
    await otherTab.goto(page.url());
    await otherTab.getByRole("textbox", { name: "Żywność", exact: true }).fill("550,00");
    await otherTab.getByRole("textbox", { name: "Rachunki", exact: true }).fill("75,00");
    await otherTab.getByRole("button", { name: "Zapisz plan" }).click();
    await expect(otherTab.getByText("Zapisano plan miesiąca.")).toBeVisible();
  } finally {
    await otherTab.close();
  }
  await page.getByRole("button", { name: "Zapisz plan" }).click();
  await expect(page.getByText(/Plan lub lista domowników zmieniły się/)).toBeVisible();
  await expect(food).toHaveValue("432,00");
  await expect(page.getByText("Zapisano 550,00 zł")).toBeVisible();
  const bills = page.getByRole("textbox", { name: "Rachunki", exact: true });
  await expect(bills).toHaveValue("75,00");
  await page.getByRole("button", { name: "Zachowaj zmiany w aktualnym planie" }).click();
  await page.getByRole("button", { name: "Zapisz plan" }).click();
  await expect(page.getByText("Zapisano plan miesiąca.")).toBeVisible();
  await page.reload();
  await expect(food).toHaveValue("432,00");
  await expect(bills).toHaveValue("75,00");
  await expect(overview.getByText("Dodaj wydatek", { exact: true })).toBeVisible();
});

test("wspólna pula przyjmuje wpłatę i odrzuca zakup przekraczający saldo", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openNewHouseholdBudget(page);

  const pool = page.getByRole("region", { name: "Wspólna pula" });
  const balance = pool.locator("dl > div").filter({ hasText: "Bieżące saldo" }).locator("dd");
  const monthContributions = pool.locator("dl > div").filter({ hasText: "Wpłaty w wybranym miesiącu" }).locator("dd");
  const monthSummary = page.getByRole("region", { name: "Podsumowanie miesiąca" });
  const spent = monthSummary.locator("dl > div").filter({ hasText: "Wydano" }).locator("dd");
  await expect(balance).toHaveText(amount(0));
  await pool.getByText("Dodaj wpłatę", { exact: true }).click();
  const contributionAmount = pool.getByLabel("Kwota wpłaty w PLN");
  await contributionAmount.fill("0");
  await pool.getByRole("button", { name: "Zapisz wpłatę" }).click();
  await expect(contributionAmount).toBeFocused();
  await contributionAmount.fill("100,00");
  await pool.getByRole("button", { name: "Zapisz wpłatę" }).click();
  await expect(pool.getByText("Zapisano wpłatę do puli.")).toBeVisible();
  await expect(balance).toHaveText(amount(100));
  await expect(monthContributions).toHaveText(amount(100));
  await expect(spent).toHaveText(amount(0));

  await monthSummary.getByText("Dodaj wydatek", { exact: true }).click();
  const purchase = page.getByRole("form", { name: "Dodaj wydatek" });
  await purchase.getByLabel("Opis wydatku").fill("Zakupy do domu");
  await purchase.getByLabel("Kwota w PLN").fill("120");
  await purchase.getByLabel("Kategoria").selectOption("food");
  await purchase.getByLabel("Źródło płatności").selectOption("pool");
  await expect(purchase.getByLabel("Płatnik", { exact: true })).toHaveCount(0);
  await purchase.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(purchase.getByRole("alert")).toContainText("W puli brakuje środków");
  await expect(balance).toHaveText(amount(100));
  await expect(purchase.getByLabel("Opis wydatku")).toHaveValue("Zakupy do domu");
  await purchase.getByLabel("Kwota w PLN").fill("35");
  await purchase.getByRole("button", { name: "Zapisz wydatek" }).click();

  await expect(spent).toHaveText(amount(35));
  await expect(balance).toHaveText(amount(65));
  const history = page.getByRole("region", { name: "Wydatki miesiąca" });
  await expect(history.getByText("Zakupy do domu", { exact: true })).toBeVisible();
  await expect(history.getByText(/Ze wspólnej puli/)).toBeVisible();
  await page.reload();
  await expect(balance).toHaveText(amount(65));
  await expect(monthContributions).toHaveText(amount(100));
  await expect(history.getByText("Zakupy do domu", { exact: true })).toBeVisible();
});
