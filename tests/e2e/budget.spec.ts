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
  const spent = monthSummary.locator("dl > div").filter({ hasText: "Wydatki netto" }).locator("dd");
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

test("zwrot wcześniejszego zakupu liczy się w miesiącu zwrotu, a błędny wpis można anulować", async ({ page }) => {
  const month = currentMonth();
  const previousDay = new Date(`${month}-01T00:00:00Z`);
  previousDay.setUTCMonth(previousDay.getUTCMonth() - 1);
  const previous = previousDay.toISOString().slice(0, 7);

  await page.setViewportSize({ width: 390, height: 844 });
  await openNewHouseholdBudget(page);
  const monthInput = page.getByLabel("Miesiąc", { exact: true });
  const summary = page.getByRole("region", { name: "Podsumowanie miesiąca" });
  const netSpent = summary.locator("dl > div").filter({ hasText: "Wydatki netto" }).locator("dd");
  const history = page.getByRole("region", { name: "Wydatki miesiąca" });

  await test.step("Zakup w poprzednim miesiącu dostaje częściowy zwrot z dzisiejszą datą", async () => {
    await monthInput.fill(previous);
    await page.getByRole("button", { name: "Pokaż miesiąc" }).click();
    await summary.getByText("Dodaj wydatek", { exact: true }).click();
    const purchase = page.getByRole("form", { name: "Dodaj wydatek" });
    await purchase.getByLabel("Opis wydatku").fill("Kurtka zimowa");
    await purchase.getByLabel("Kwota w PLN").fill("80");
    await purchase.getByLabel("Kategoria").selectOption("other");
    await purchase.getByLabel("Data zakupu").fill(`${previous}-01`);
    await purchase.getByRole("button", { name: "Zapisz wydatek" }).click();
    await expect(netSpent).toHaveText(amount(80));

    const row = history.locator("li", { has: page.getByText("Kurtka zimowa", { exact: true }) });
    await row.getByText("Zarejestruj zwrot", { exact: true }).click();
    const refund = row.getByRole("form", { name: "Zwrot za zakup: Kurtka zimowa" });
    await expect(refund.getByText(/zwrot należy się tej osobie/)).toBeVisible();
    await refund.getByLabel("Kwota zwrotu w PLN").fill("90");
    await refund.getByRole("button", { name: "Zapisz zwrot" }).click();
    await expect(refund.getByLabel("Kwota zwrotu w PLN")).toBeFocused();
    await expect(refund.getByLabel("Kwota zwrotu w PLN")).toHaveAccessibleDescription(/przekracza kwotę pozostałą/);
    await expect(refund.getByLabel("Kwota zwrotu w PLN")).toHaveValue("90");
    await refund.getByLabel("Kwota zwrotu w PLN").fill("30");
    await refund.getByRole("button", { name: "Zapisz zwrot" }).click();
    await expect(refund.getByRole("status")).toHaveText("Zapisano zwrot.");
    await expect(row.getByText(`Zwrócono ${amount(30)} z ${amount(80)} · do zwrotu pozostaje ${amount(50)}`)).toBeVisible();
    await expect(row.getByText("Anuluj błędny wpis", { exact: true })).toHaveCount(0);
    await expect(netSpent).toHaveText(amount(80));
  });

  await test.step("Bieżący miesiąc pokazuje zwrot z odnośnikiem do zakupu", async () => {
    await monthInput.fill(month);
    await page.getByRole("button", { name: "Pokaż miesiąc" }).click();
    await expect(netSpent).toHaveText(amount(-30));
    await expect(history.getByText("Zwrot: Kurtka zimowa")).toBeVisible();
    await history.getByRole("link", { name: /^Zakup z .* w budżecie na/ }).click();
    await expect(page).toHaveURL(new RegExp(`miesiac=${previous}#wydatek-`));
    await expect(history.getByText("Kurtka zimowa", { exact: true })).toBeInViewport();
    await monthInput.fill(month);
    await page.getByRole("button", { name: "Pokaż miesiąc" }).click();
  });

  await test.step("Błędny wpis wymaga powodu i znika z wydatków netto", async () => {
    await summary.getByText("Dodaj wydatek", { exact: true }).click();
    const purchase = page.getByRole("form", { name: "Dodaj wydatek" });
    await purchase.getByLabel("Opis wydatku").fill("Zakupy zapisane dwa razy");
    await purchase.getByLabel("Kwota w PLN").fill("20");
    await purchase.getByLabel("Kategoria").selectOption("food");
    await purchase.getByRole("button", { name: "Zapisz wydatek" }).click();
    await expect(netSpent).toHaveText(amount(-10));

    const row = history.locator("li", { has: page.getByText("Zakupy zapisane dwa razy", { exact: true }) });
    await row.getByText("Anuluj błędny wpis", { exact: true }).click();
    const cancel = row.getByRole("form", { name: "Anulowanie wpisu: Zakupy zapisane dwa razy" });
    await cancel.getByLabel("Powód anulowania").fill("   ");
    await cancel.getByRole("button", { name: "Potwierdź anulowanie" }).click();
    await expect(cancel.getByLabel("Powód anulowania")).toBeFocused();
    await expect(cancel.getByLabel("Powód anulowania")).toHaveAccessibleDescription(/Wpisz powód anulowania/);
    await cancel.getByLabel("Powód anulowania").fill("Zakup zapisany dwa razy");
    await cancel.getByRole("button", { name: "Potwierdź anulowanie" }).click();
    await expect(row.getByRole("status")).toHaveText("Anulowano błędny wpis.");
    await expect(row.getByText("Anulowany", { exact: true })).toBeVisible();
    await expect(row.getByText(/Powód: Zakup zapisany dwa razy/)).toBeVisible();
    await expect(row.getByText("Zarejestruj zwrot", { exact: true })).toHaveCount(0);
    await expect(netSpent).toHaveText(amount(-30));
    await page.reload();
    await expect(netSpent).toHaveText(amount(-30));
    await expect(row.getByText("Anuluj błędny wpis", { exact: true })).toHaveCount(0);
  });
});
