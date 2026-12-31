import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "./test";
import { addButton } from "./add-button";
import { currentMonth, formatAmount, formatMonth } from "../../src/modules/budget/plan";
import { openExpenseSheet } from "./expense-sheet";
import { chooseMonth } from "./month-picker";

const amount = (pln: number) => formatAmount(BigInt(pln) * 100n);

/** The budget shows one section at a time; the switcher sits beside the title on wide screens and under it on phones. */
async function openTab(page: Page, name: "Przegląd" | "Wydatki" | "Cele" | "Plan") {
  await page.getByRole("navigation", { name: "Sekcje budżetu" }).locator("a", { hasText: name }).click();
}

async function closeExpenseSheet(page: Page) {
  const close = page.getByRole("button", { name: "Zamknij", exact: true });
  if (await close.isVisible()) await close.click();
}

async function openNewHouseholdBudget(page: Page) {
  await page.goto("/logowanie");
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill("Iga testowa");
  await page.getByLabel("Adres e-mail").fill(`${randomUUID()}@example.test`);
  await page.getByLabel("Hasło").fill(randomUUID());
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Mieszkanie testowe");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  const householdId = new URL(page.url()).searchParams.get("dom") ?? "";
  await page.goto(`/budzet?dom=${encodeURIComponent(householdId)}`);
}

test("mobilny budżet pokazuje wynik miesiąca, odzyskuje szkice i prowadzi do błędnego pola", async ({ page, context }) => {
  const month = currentMonth();
  const firstDay = new Date(`${month}-01T00:00:00Z`);
  firstDay.setUTCMonth(firstDay.getUTCMonth() + 1);
  const future = firstDay.toISOString().slice(0, 7);

  await page.setViewportSize({ width: 390, height: 844 });
  await openNewHouseholdBudget(page);

  const overview = page.getByRole("region", { name: "Podsumowanie miesiąca", includeHidden: true });
  await expect(overview.locator(".month-status-scale").getByText(amount(0))).toBeInViewport();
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
  // The bar opens the expense from every section, also over the plan's own summary.
  const addFromTabBar = addButton(page, "wydatek");
  await openExpenseSheet(addFromTabBar);
  await page.keyboard.press("Escape");
  await openTab(page, "Cele");
  await openExpenseSheet(addFromTabBar);
  await page.keyboard.press("Escape");
  await expect(addFromTabBar).toBeFocused();
  await expect(page.getByRole("heading", { name: "Nowy wydatek" })).toBeHidden();

  await openTab(page, "Plan");
  await food.fill("432,00");
  await openTab(page, "Przegląd");
  await openExpenseSheet(addButton(page, "wydatek"));
  await page.getByLabel("Opis wydatku").fill("Zakupy spożywcze");
  await page.getByLabel("Kwota w PLN").fill("0");
  await page.getByLabel("Kategoria", { exact: true }).selectOption("food");
  await closeExpenseSheet(page);
  await chooseMonth(page, future);
  await expect(overview.getByText(/^Wydatki i wpłaty dodasz od/)).toBeVisible();
  await openTab(page, "Wydatki");
  const futureTrend = page.getByRole("region", { name: "Trend wydatków netto", includeHidden: true });
  await expect(futureTrend.locator("tbody tr")).toHaveCount(6);
  await expect(futureTrend.locator("tbody tr").last()).toContainText("W trakcie");
  await expect(futureTrend.locator("tbody tr").last().getByRole("link")).toHaveAttribute("href", new RegExp(`miesiac=${month}#`));
  await expect(page.getByLabel("Opis wydatku")).toHaveCount(0);
  await openTab(page, "Plan");
  await expect(food).toHaveValue("0,00");
  await chooseMonth(page, month);
  await expect(food).toHaveValue("432,00");
  await openTab(page, "Przegląd");
  await openExpenseSheet(overview.getByText("Wróć do szkicu wydatku"));
  await expect(page.getByLabel("Opis wydatku")).toHaveValue("Zakupy spożywcze");
  await expect(page.getByLabel("Kategoria", { exact: true })).toHaveValue("food");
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

  await closeExpenseSheet(page);
  await openTab(page, "Plan");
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
  await openTab(page, "Przegląd");
  await expect(addButton(page, "wydatek")).toBeVisible();
});

test("wspólna pula przyjmuje wpłatę i odrzuca zakup przekraczający saldo", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openNewHouseholdBudget(page);

  const pool = page.getByRole("region", { name: "Wspólna pula", includeHidden: true });
  const balance = pool.locator("dl > div").filter({ hasText: "Bieżące saldo" }).locator("dd");
  const monthContributions = pool.locator("dl > div").filter({ hasText: "Wpłaty w wybranym miesiącu" }).locator("dd");
  const monthSummary = page.getByRole("region", { name: "Podsumowanie miesiąca", includeHidden: true });
  const spent = monthSummary.locator("dl > div").filter({ hasText: "Wydatki netto" }).locator("dd");
  await expect(balance).toHaveText(amount(0));
  await openTab(page, "Cele");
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

  await openTab(page, "Przegląd");
  const purchase = await openExpenseSheet(addButton(page, "wydatek"));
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
  const history = page.getByRole("region", { name: "Wydatki miesiąca", includeHidden: true });
  await closeExpenseSheet(page);
  await openTab(page, "Wydatki");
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
  const summary = page.getByRole("region", { name: "Podsumowanie miesiąca", includeHidden: true });
  const netSpent = summary.locator("dl > div").filter({ hasText: "Wydatki netto" }).locator("dd");
  const history = page.getByRole("region", { name: "Wydatki miesiąca", includeHidden: true });

  await test.step("Zakup w poprzednim miesiącu dostaje częściowy zwrot z dzisiejszą datą", async () => {
    await chooseMonth(page, previous);
    const purchase = await openExpenseSheet(addButton(page, "wydatek"));
    await purchase.getByLabel("Opis wydatku").fill("Kurtka zimowa");
    await purchase.getByLabel("Kwota w PLN").fill("80");
    await purchase.getByLabel("Kategoria").selectOption("other");
    await purchase.getByLabel("Data zakupu").fill(`${previous}-01`);
    await purchase.getByRole("button", { name: "Zapisz wydatek" }).click();
    await expect(netSpent).toHaveText(amount(80));
    await closeExpenseSheet(page);
    await openTab(page, "Wydatki");

    const row = history.locator("li", { has: page.getByText("Kurtka zimowa", { exact: true }) });
    await row.getByText("Kurtka zimowa", { exact: true }).click();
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
    await chooseMonth(page, month);
    await expect(netSpent).toHaveText(amount(-30));
    await expect(history.getByText("Zwrot: Kurtka zimowa")).toBeVisible();
    await history.getByRole("link", { name: /^Zakup z .* w budżecie na/ }).click();
    await expect(page).toHaveURL(new RegExp(`miesiac=${previous}(&[^#]*)?#wydatek-`));
    await expect(history.getByText("Kurtka zimowa", { exact: true })).toBeInViewport();
    await chooseMonth(page, month);
  });

  await test.step("Błędny wpis wymaga powodu i znika z wydatków netto", async () => {
    await openTab(page, "Przegląd");
    const purchase = await openExpenseSheet(addButton(page, "wydatek"));
    await purchase.getByLabel("Opis wydatku").fill("Zakupy zapisane dwa razy");
    await purchase.getByLabel("Kwota w PLN").fill("20");
    await purchase.getByLabel("Kategoria").selectOption("food");
    await purchase.getByRole("button", { name: "Zapisz wydatek" }).click();
    await expect(netSpent).toHaveText(amount(-10));
    await closeExpenseSheet(page);
    await openTab(page, "Wydatki");

    const row = history.locator("li", { has: page.getByText("Zakupy zapisane dwa razy", { exact: true }) });
    await row.getByText("Zakupy zapisane dwa razy", { exact: true }).click();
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
    const trend = page.getByRole("region", { name: "Trend wydatków netto", includeHidden: true });
    const currentRow = trend.getByRole("row").filter({ hasText: "W trakcie" });
    await expect(currentRow).toContainText(amount(-30));
    await trend.getByLabel("Kategoria trendu").selectOption("food");
    await expect(currentRow.getByRole("cell")).toHaveText(amount(0));
    await expect(trend.getByText("Brak zapisów")).toHaveCount(5);
  });
});

test("cel oszczędzania oddziela plan, rezerwację i zakup", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openNewHouseholdBudget(page);

  const pool = page.getByRole("region", { name: "Wspólna pula", includeHidden: true });
  const goals = page.getByRole("region", { name: "Cele oszczędzania", includeHidden: true });
  const poolAmount = (label: string) => pool.locator("dl > div").filter({ hasText: label }).locator("dd");
  await openTab(page, "Cele");
  await goals.getByText("Dodaj cel", { exact: true }).click();
  const create = goals.getByRole("form", { name: "Dodaj cel" });
  await create.getByLabel("Nazwa celu").fill("Wyjazd");
  await create.getByLabel("Kwota docelowa w PLN").fill("500");
  await create.getByRole("button", { name: "Utwórz cel" }).click();

  const goal = goals.getByRole("listitem", { name: "Wyjazd", includeHidden: true });
  const goalAmount = (label: string) => goal.locator("dl > div").filter({ hasText: label }).locator("dd");
  await expect(goal.getByRole("heading", { name: "Wyjazd" })).toBeVisible();
  await goal.getByText("Zaplanuj odłożenie", { exact: true }).click();
  const plan = goal.getByRole("form", { name: "Zaplanuj odłożenie" });
  await plan.getByLabel("Plan odkładania w PLN").fill("150");
  await plan.getByRole("button", { name: "Zapisz plan odkładania" }).click();
  await expect(plan.getByRole("status")).toHaveText("Zapisano plan odkładania.");
  await expect(goalAmount("Plan ·")).toHaveText(amount(150));
  await expect(goalAmount("Zarezerwowano")).toHaveText(amount(0));
  await expect(poolAmount("Bieżące saldo")).toHaveText(amount(0));
  await openTab(page, "Plan");
  await expect(page.getByLabel("Podsumowanie planu").getByText("Plan odkładania na cele")).toBeVisible();
  await openTab(page, "Cele");

  await pool.getByText("Dodaj wpłatę", { exact: true }).click();
  await pool.getByLabel("Kwota wpłaty w PLN").fill("250");
  await pool.getByRole("button", { name: "Zapisz wpłatę" }).click();
  await expect(poolAmount("Bieżące saldo")).toHaveText(amount(250));
  await goal.getByText("Odłóż na cel", { exact: true }).click();
  const reservation = goal.getByRole("form", { name: "Odłóż na cel" });
  await reservation.getByLabel("Kwota rezerwacji w PLN").fill("260");
  await reservation.getByRole("button", { name: "Zapisz rezerwację" }).click();
  await expect(reservation.getByLabel("Kwota rezerwacji w PLN")).toBeFocused();
  await expect(reservation.getByLabel("Kwota rezerwacji w PLN")).toHaveAccessibleDescription(/Dostępna kwota w puli jest mniejsza/);
  await reservation.getByLabel("Kwota rezerwacji w PLN").fill("100");
  await reservation.getByRole("button", { name: "Zapisz rezerwację" }).click();
  await expect(reservation.getByRole("status")).toHaveText("Zarezerwowano środki na cel.");
  await expect(goalAmount("Zarezerwowano")).toHaveText(amount(100));
  await expect(poolAmount("Bieżące saldo")).toHaveText(amount(250));
  await expect(poolAmount("Dostępne na zakupy")).toHaveText(amount(150));
  const monthSummary = page.getByRole("region", { name: "Podsumowanie miesiąca", includeHidden: true });
  const spending = monthSummary.locator("dl > div").filter({ hasText: "Wydatki netto" }).locator("dd");
  await expect(spending).toHaveText(amount(0));

  await openTab(page, "Przegląd");
  const purchase = await openExpenseSheet(addButton(page, "wydatek"));
  await purchase.getByLabel("Opis wydatku").fill("Bilety na wyjazd");
  await purchase.getByLabel("Kwota w PLN").fill("160");
  await purchase.getByLabel("Kategoria").selectOption("transport");
  await purchase.getByLabel("Źródło płatności").selectOption("pool");
  await purchase.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(purchase.getByRole("alert")).toContainText("W puli brakuje środków dostępnych");

  await purchase.getByLabel("Źródło płatności").selectOption("goal");
  await purchase.getByLabel("Cel oszczędzania").selectOption({ label: `Wyjazd · ${amount(100)}` });
  await purchase.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(purchase.getByLabel("Cel oszczędzania")).toHaveAccessibleDescription(/zarezerwowano mniej/);
  await expect(goalAmount("Zarezerwowano")).toHaveText(amount(100));
  await purchase.getByLabel("Kwota w PLN").fill("80");
  await purchase.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(spending).toHaveText(amount(80));
  await closeExpenseSheet(page);
  await openTab(page, "Wydatki");
  await expect(page.getByRole("region", { name: "Wydatki miesiąca", includeHidden: true }).getByText(/Z celu: Wyjazd/)).toBeVisible();
  const payerFilters = page.getByRole("navigation", { name: "Kto zapłacił" });
  await expect(payerFilters.getByRole("link", { name: /^Z celów/ })).toContainText("1");
  await expect(payerFilters.getByRole("link", { name: /^Wspólna pula/ })).toHaveCount(0);
  await expect(goalAmount("Zarezerwowano")).toHaveText(amount(20));
  await expect(poolAmount("Bieżące saldo")).toHaveText(amount(170));
  await expect(poolAmount("Dostępne na zakupy")).toHaveText(amount(150));

  await openTab(page, "Cele");
  await reservation.getByLabel("Operacja").selectOption("release");
  await reservation.getByLabel("Kwota rezerwacji w PLN").fill("20");
  await reservation.getByRole("button", { name: "Zwolnij rezerwację" }).click();
  await expect(reservation.getByRole("status")).toHaveText("Środki wróciły do dostępnej puli.");
  await expect(spending).toHaveText(amount(80));
  await expect(goalAmount("Zarezerwowano")).toHaveText(amount(0));
  await expect(poolAmount("Dostępne na zakupy")).toHaveText(amount(170));
  await expect(goalAmount("Plan ·")).toHaveText(amount(150));
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("wybór miesiąca: własna lista po polsku, z klawiatury i bez JavaScriptu", async ({ page, context, browser }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openNewHouseholdBudget(page);
  const month = currentMonth();
  const picker = page.locator(".month-picker");
  const summary = picker.locator("summary");
  const panel = picker.locator(".month-picker-panel");
  const listedYear = panel.locator(".month-picker-year > p");
  const year = Number(month.slice(0, 4));
  const march = `${year - 1}-03`;

  await test.step("Klawiatura: otwarcie, Escape, inny rok i miesiąc", async () => {
    await expect(summary).toContainText(formatMonth(month));
    await summary.focus();
    await page.keyboard.press("Enter");
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("listitem")).toHaveCount(12);
    await expect(panel.getByRole("link", { name: formatMonth(month), exact: true })).toHaveAttribute("aria-current", "page");
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(summary).toBeFocused();

    await openTab(page, "Wydatki");
    await summary.focus();
    await page.keyboard.press("Enter");
    // A link still hidden takes no focus, and Enter would close the list again.
    await expect(panel).toBeVisible();
    // Focused directly: Safari's Tab key passes over links unless the person turns that on.
    await panel.getByRole("link", { name: `Poprzedni rok: ${year - 1}` }).focus();
    await page.keyboard.press("Enter");
    await expect(listedYear).toHaveText(String(year - 1));
    await expect(panel).toBeVisible();
    await panel.getByRole("link", { name: formatMonth(march), exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(summary).toContainText(formatMonth(march));
    await expect(panel).toBeHidden();
    await expect(summary).toBeFocused();
    // The section chosen on the page stays.
    await expect(page).toHaveURL(new RegExp(`miesiac=${march}&widok=wydatki$`));
  });

  await test.step("Lista zamyka się po dotknięciu obok i zaczyna od roku otwartego miesiąca", async () => {
    await summary.click();
    await panel.getByRole("link", { name: `Następny rok: ${year}` }).click();
    await expect(listedYear).toHaveText(String(year));
    await page.getByRole("heading", { name: "Budżet", exact: true }).click();
    await expect(panel).toBeHidden();
    await summary.click();
    await expect(listedYear).toHaveText(String(year - 1));
  });

  await test.step("Bez JavaScriptu, także przy 320 px", async () => {
    const plainContext = await browser.newContext({ javaScriptEnabled: false, storageState: await context.storageState(), viewport: { width: 320, height: 640 } });
    const plain = await plainContext.newPage();
    await plain.goto(`/budzet?miesiac=${month}&widok=oplaty`);
    await chooseMonth(plain, `${year}-01`);
    await expect(plain).toHaveURL(new RegExp(`miesiac=${year}-01&widok=oplaty$`));
    await plain.locator(".month-picker > summary").click();
    const list = (await plain.locator(".month-picker-panel").boundingBox())!;
    expect(list.x).toBeGreaterThanOrEqual(0);
    expect(list.x + list.width).toBeLessThanOrEqual(320);
    for (const link of await plain.locator(".month-picker-panel a").all()) {
      const box = (await link.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    }
    // Another year opens as its own page.
    await plain.getByRole("link", { name: `Poprzedni rok: ${year - 1}` }).click();
    await expect(plain).toHaveURL(new RegExp(`miesiac=${year - 1}-01&widok=oplaty$`));
    await plainContext.close();
  });
});

test("nagłówek i „Edytuj plan” stoją na swoim miejscu na każdej szerokości", async ({ page }) => {
  await openNewHouseholdBudget(page);
  const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
  // Where the bottom bar is, its "Dodaj" replaces the header's button.
  await page.setViewportSize({ width: 840, height: 900 });
  await expect(page.locator(".budget-header .budget-tabbar-add")).toBeHidden();
  await expect(addButton(page, "wydatek")).toBeVisible();
  for (const width of [960, 1024, 1318, 1733]) {
    await page.setViewportSize({ width, height: 900 });
    const [title, add, tabs, main] = await Promise.all([".budget-header h1", ".budget-tabbar-add", ".budget-tabbar", ".budget-overview"].map(box));
    const middle = (item: { y: number; height: number }) => item.y + item.height / 2;
    expect(Math.abs(middle(title) - middle(add)), `przycisk w wierszu tytułu, ${width}`).toBeLessThan(12);
    expect(Math.abs(add.x + add.width - main.x - main.width), `przycisk przy prawej krawędzi, ${width}`).toBeLessThan(2);
    if (width < 1248) expect(tabs.y, `sekcje pod tytułem, ${width}`).toBeGreaterThanOrEqual(add.y + add.height);
    else expect(Math.abs(middle(tabs) - middle(add)), `sekcje w wierszu tytułu, ${width}`).toBeLessThan(12);
  }
  for (const width of [390, 1733]) {
    await page.setViewportSize({ width, height: 900 });
    const plan = await box(".budget-plan-link");
    expect(plan.x, `w linii z resztą karty, ${width}`).toBeCloseTo((await box(".month-status-lead")).x, 0);
    await openExpenseSheet(addButton(page, "wydatek"));
    expect(await box(".budget-plan-link"), `bez przeskoku pod szufladą, ${width}`).toEqual(plan);
    await closeExpenseSheet(page);
  }
});
