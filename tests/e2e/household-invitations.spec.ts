import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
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

/** The budget shows one section at a time; the switcher sits beside the title on wide screens and at the bottom on phones. */
async function openTab(page: Page, name: "Przegląd" | "Wydatki" | "Cele" | "Plan") {
  await page.getByRole("navigation", { name: "Sekcje budżetu" }).locator("a", { hasText: name }).click();
}

async function addTask(page: Page, title: string, scope: "personal" | "household") {
  await page.getByText("Dodaj zadanie", { exact: true }).click();
  const form = page.getByRole("form", { name: "Dodaj zadanie" });
  await form.getByLabel("Nazwa zadania").fill(title);
  await form.getByLabel("Widoczność").selectOption(scope);
  await form.getByRole("button", { name: "Zapisz zadanie" }).click();
  await expect(form.getByRole("status")).toHaveText("Dodano zadanie.");
  await form.getByRole("button", { name: "Zamknij" }).click();
  await expect(page.getByText(title, { exact: true })).toBeVisible();
}

test("dwa konta: zaproszenie, wspólny plan budżetu i odebranie dostępu", async ({
  page: owner, browser, request,
}) => {
  test.setTimeout(60_000);
  const ownerEmail = `owner-${randomUUID()}@example.test`;
  const memberEmail = `member-${randomUUID()}@example.test`;
  const memberContext = await browser.newContext({ viewport: { width: 390, height: 844 } });

  try {
    await owner.goto("/logowanie");
    await signup(owner, "Iga testowa", ownerEmail);
    await expect(owner.getByRole("heading", { name: "Na dziś" })).toBeVisible();
    await owner.goto("/gospodarstwo");
    await owner.getByLabel("Nazwa gospodarstwa").fill("Nasz dom testowy");
    await owner.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
    await expect(owner).toHaveURL(/\/\?dom=/);
    await owner.goto(`/zadania?dom=${new URL(owner.url()).searchParams.get("dom")}`);
    await expect(owner.getByRole("navigation", { name: "Widok zadań" })).toBeVisible();
    const houseUrl = owner.url();
    const settingsUrl = new URL(`/gospodarstwo?dom=${new URL(houseUrl).searchParams.get("dom")}`, houseUrl).href;
    await addTask(owner, "Prywatne zadanie Igi", "personal");
    await addTask(owner, "Opłacić rachunek domowy", "household");
    await owner.goto(settingsUrl);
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
    const invitationLogin = member.url();
    await member.getByRole("link", { name: "Nie pamiętam hasła" }).click();
    await expect(member).toHaveURL(/\/logowanie\/odzyskaj-haslo\?zaproszenie=/);
    await member.getByRole("link", { name: "Wróć do logowania" }).click();
    await expect(member).toHaveURL(invitationLogin);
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
    await member.goto(settingsUrl);
    const memberList = member.getByRole("region", { name: "Domownicy" });
    await expect(memberList.getByText("Iga testowa")).toBeVisible();
    await expect(memberList.getByText("Olek testowy")).toBeVisible();
    await expect(member.getByText("Zapraszać i usuwać domowników może właściciel gospodarstwa.")).toBeVisible();
    await expect(member.getByRole("button", { name: "Wyślij zaproszenie" })).toHaveCount(0);
    await expect(member.getByRole("button", { name: /Usuń domownika/ })).toHaveCount(0);
    await member.goto(houseUrl);
    await addTask(member, "Prywatne zadanie Olka", "personal");

    const budgetMonth = "2024-12";
    await test.step("Obie osoby widzą ten sam plan, a starszy formularz nie nadpisuje zapisu", async () => {
      await owner.locator(".shell-sidebar").getByRole("link", { name: "Budżet" }).click();
      await owner.getByLabel("Miesiąc", { exact: true }).fill(budgetMonth);
      await owner.getByRole("button", { name: "Pokaż miesiąc" }).click();
      await expect(owner).toHaveURL(/miesiac=2024-12/);
      const budgetUrl = owner.url();
      const memberBudget = await memberContext.newPage();
      await memberBudget.goto(budgetUrl);
      await openTab(memberBudget, "Plan");
      await expect(memberBudget.getByRole("heading", { name: "Utwórz plan" })).toBeVisible();
      expect(await memberBudget.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

      await openTab(owner, "Plan");
      await owner.getByLabel("Iga testowa", { exact: true }).fill("2500,09");
      await owner.getByLabel("Olek testowy", { exact: true }).fill("1500");
      await owner.getByLabel("Mieszkanie", { exact: true }).fill("1800");
      await owner.getByLabel("Żywność", { exact: true }).fill("900,10");
      const releaseSave = Promise.withResolvers<void>();
      await owner.route(budgetUrl, async (route) => {
        if (route.request().method() === "POST") await releaseSave.promise;
        await route.continue();
      });
      try {
        await owner.getByRole("button", { name: "Zapisz plan" }).click();
        await expect(owner.getByLabel("Żywność", { exact: true })).toBeDisabled();
        await expect(owner.getByRole("button", { name: "Zapisywanie…" })).toBeDisabled();
      } finally {
        releaseSave.resolve();
      }
      await expect(owner.getByRole("status")).toContainText("Zapisano plan miesiąca.");
      await owner.unroute(budgetUrl);
      await expect(owner.getByLabel("Żywność", { exact: true })).toBeEnabled();
      await expect(owner.getByLabel("Podsumowanie planu")).toContainText(/1\s?299,99\s?zł/);

      await memberBudget.getByLabel("Olek testowy", { exact: true }).fill("444,44");
      await memberBudget.getByRole("button", { name: "Zapisz plan" }).click();
      await expect(memberBudget.getByRole("main").getByRole("alert")).toContainText("Plan lub lista domowników zmieniły się");
      await expect(memberBudget.getByLabel("Olek testowy", { exact: true })).toHaveValue("444,44");
      await memberBudget.reload();
      await expect(memberBudget.getByLabel("Olek testowy", { exact: true })).toHaveValue("444,44");
      await expect(memberBudget.getByText(/Zapisano 1\s?500,00\s?zł/)).toBeVisible();
      await memberBudget.getByLabel("Olek testowy", { exact: true }).fill("1500,00");
      await memberBudget.getByLabel("Rachunki", { exact: true }).fill("100");
      await memberBudget.getByRole("button", { name: "Zapisz plan" }).click();
      await expect(memberBudget.getByRole("status")).toContainText("Zapisano plan miesiąca.");
      await owner.reload();
      await expect(owner.getByLabel("Rachunki", { exact: true })).toHaveValue("100,00");

      await test.step("Zakup opłacony prywatnie pojawia się na obu kontach i przekracza limit kategorii", async () => {
        await openTab(memberBudget, "Przegląd");
        await memberBudget.getByText("Dodaj wydatek", { exact: true }).click();
        const expenseForm = memberBudget.getByRole("form", { name: "Dodaj wydatek" });
        await expenseForm.getByLabel("Opis wydatku").fill("Internet domowy");
        await expenseForm.getByLabel("Kwota w PLN").fill("120,50");
        await expenseForm.getByLabel("Kategoria").selectOption("bills");
        await expenseForm.getByLabel("Data zakupu").fill("2024-12-31");
        await expenseForm.getByRole("button", { name: "Zapisz wydatek" }).click();
        await expect(expenseForm.getByRole("status")).toContainText("Zapisano wydatek.");
        await expect(expenseForm.getByLabel("Opis wydatku")).toHaveValue("");
        const bills = memberBudget.getByRole("row", { name: /Rachunki/ });
        await expect(bills.getByRole("cell").nth(0)).toHaveText(/100,00\s*zł/);
        await expect(bills.getByRole("cell").nth(1)).toHaveText(/120,50\s*zł/);
        await expect(bills.getByRole("cell").nth(2)).toHaveText(/\+20,50\s*zł/);

        await expenseForm.getByLabel("Opis wydatku").fill("Bilet autobusowy");
        await expenseForm.getByLabel("Kwota w PLN").fill("0");
        await expenseForm.getByLabel("Kategoria").selectOption("transport");
        await expenseForm.getByLabel("Data zakupu").fill("2024-12-30");
        await expenseForm.getByRole("button", { name: "Zapisz wydatek" }).click();
        await expect(expenseForm.getByLabel("Kwota w PLN")).toHaveAccessibleDescription(/Podaj kwotę większą od zera/);
        await expect(expenseForm.getByLabel("Opis wydatku")).toHaveValue("Bilet autobusowy");
        await expenseForm.getByLabel("Kwota w PLN").fill("5,00");
        await expenseForm.getByRole("button", { name: "Zapisz wydatek" }).click();
        await expect(expenseForm.getByRole("status")).toContainText("Zapisano wydatek.");
        await owner.reload();
        await openTab(owner, "Wydatki");
        const history = owner.getByRole("region", { name: "Wydatki miesiąca", includeHidden: true });
        await expect(history.getByText("Internet domowy")).toBeVisible();
        await expect(history.getByRole("heading", { name: /31 grudnia/ })).toBeVisible();
        await expect(history.getByText(/Olek testowy/).first()).toBeVisible();
        await expect(history.getByText("Bilet autobusowy")).toBeVisible();
      });

      await test.step("Jedna osoba wpłaca, a druga płaci ze wspólnej puli", async () => {
        const ownerPool = owner.getByRole("region", { name: "Wspólna pula", includeHidden: true });
        await openTab(owner, "Cele");
        await ownerPool.getByText("Dodaj wpłatę", { exact: true }).click();
        await ownerPool.getByLabel("Kwota wpłaty w PLN").fill("250");
        await ownerPool.getByLabel("Data wpłaty").fill("2024-12-30");
        await ownerPool.getByRole("button", { name: "Zapisz wpłatę" }).click();
        await expect(ownerPool.getByRole("status")).toHaveText("Zapisano wpłatę do puli.");
        await memberBudget.reload();
        const memberPool = memberBudget.getByRole("region", { name: "Wspólna pula", includeHidden: true });
        await expect(memberPool.locator("dl > div").filter({ hasText: "Bieżące saldo" })).toContainText(/250,00\s*zł/);
        await memberBudget.getByText("Dodaj wydatek", { exact: true }).click();
        const expenseForm = memberBudget.getByRole("form", { name: "Dodaj wydatek" });
        await expenseForm.getByLabel("Opis wydatku").fill("Zakupy ze wspólnej puli");
        await expenseForm.getByLabel("Kwota w PLN").fill("35");
        await expenseForm.getByLabel("Kategoria").selectOption("food");
        await expenseForm.getByLabel("Data zakupu").fill("2024-12-31");
        await expenseForm.getByLabel("Źródło płatności").selectOption("pool");
        await expenseForm.getByRole("button", { name: "Zapisz wydatek" }).click();
        await expect(expenseForm.getByRole("status")).toContainText("Zapisano wydatek.");
        await owner.reload();
        await expect(ownerPool.locator("dl > div").filter({ hasText: "Bieżące saldo" })).toContainText(/215,00\s*zł/);
        await openTab(owner, "Wydatki");
        await expect(owner.getByText("Zakupy ze wspólnej puli", { exact: true })).toBeVisible();

        const ownerHistory = owner.getByRole("region", { name: "Wydatki miesiąca", includeHidden: true });
        const purchase = ownerHistory.getByRole("listitem").filter({
          has: owner.getByText("Zakupy ze wspólnej puli", { exact: true }),
        });
        await purchase.getByText("Zakupy ze wspólnej puli", { exact: true }).click();
        await purchase.getByText("Zarejestruj zwrot", { exact: true }).click();
        const refund = purchase.getByRole("form", { name: "Zwrot za zakup: Zakupy ze wspólnej puli" });
        await refund.getByLabel("Kwota zwrotu w PLN").fill("10");
        await refund.getByLabel("Data zwrotu").fill("2025-01-03");
        await refund.getByRole("button", { name: "Zapisz zwrot" }).click();
        await expect(refund.getByRole("status")).toHaveText("Zapisano zwrot.");
        await memberBudget.reload();
        await expect(memberPool.locator("dl > div").filter({ hasText: "Bieżące saldo" })).toContainText(/225,00\s*zł/);
        await openTab(memberBudget, "Wydatki");
        await expect(memberBudget.getByText(/Zwrócono 10,00\s*zł z 35,00\s*zł/)).toBeVisible();
      });

      await memberBudget.getByLabel("Miesiąc", { exact: true }).fill("2025-01");
      await memberBudget.getByRole("button", { name: "Pokaż miesiąc" }).click();
      await expect(memberBudget).toHaveURL(/miesiac=2025-01/);
      await openTab(memberBudget, "Plan");
      await expect(memberBudget.getByRole("heading", { name: "Utwórz plan" })).toBeVisible();
      await expect(memberBudget.getByLabel("Rachunki", { exact: true })).toHaveValue("0,00");
      await openTab(memberBudget, "Wydatki");
      await expect(memberBudget.getByText("Zwrot: Zakupy ze wspólnej puli", { exact: true })).toBeVisible();
      await expect(memberBudget.getByRole("region", { name: "Podsumowanie miesiąca", includeHidden: true })).toContainText(/−10,00\s*zł/);
      await expect(memberBudget.getByText("Internet domowy")).toHaveCount(0);
      await test.step("Oba konta widzą trend, a filtr i odnośnik prowadzą do kwot kategorii", async () => {
        const ownerTrend = owner.getByRole("region", { name: "Trend wydatków netto", includeHidden: true });
        const memberTrend = memberBudget.getByRole("region", { name: "Trend wydatków netto", includeHidden: true });
        await expect(ownerTrend.getByRole("row", { name: /grudzień 2024/ })).toContainText(/160,50\s*zł/);
        await expect(memberTrend.getByRole("row", { name: /grudzień 2024/ })).toContainText(/160,50\s*zł/);
        await expect(memberTrend.getByRole("row", { name: /styczeń 2025/ })).toContainText(/−10,00\s*zł/);
        await memberTrend.getByLabel("Kategoria trendu").selectOption("food");
        await expect(memberTrend.getByRole("row", { name: /grudzień 2024/ })).toContainText(/35,00\s*zł/);
        await memberTrend.getByLabel("Kategoria trendu").selectOption("bills");
        await expect(memberTrend.getByRole("row", { name: /grudzień 2024/ })).toContainText(/120,50\s*zł/);
        await expect(memberTrend.getByRole("row", { name: /styczeń 2025/ })).toContainText("Brak zapisów");
        await memberTrend.getByRole("link", { name: "grudzień 2024" }).click();
        await expect(memberBudget).toHaveURL(/miesiac=2024-12#expense-comparison$/);
        await expect(memberBudget.getByRole("heading", { name: "Wydatki a plan" })).toBeInViewport();
        await expect(memberBudget.getByRole("row", { name: /Rachunki/ })).toContainText(/120,50\s*zł/);
      });
      await test.step("Cel i rezerwacja zapisane przez domownika są wspólne", async () => {
        const memberSavings = memberBudget.getByRole("region", { name: "Cele oszczędzania", includeHidden: true });
        await openTab(memberBudget, "Cele");
        await memberSavings.getByText("Dodaj cel", { exact: true }).click();
        await memberSavings.getByLabel("Nazwa celu").fill("Cel domowników");
        await memberSavings.getByLabel("Kwota docelowa w PLN").fill("500");
        await memberSavings.getByRole("button", { name: "Utwórz cel" }).click();
        const goal = memberSavings.getByRole("listitem", { name: "Cel domowników" });
        await goal.getByText("Odłóż na cel", { exact: true }).click();
        await goal.getByLabel("Kwota rezerwacji w PLN").fill("25");
        await goal.getByRole("button", { name: "Zapisz rezerwację" }).click();
        await expect(goal.getByRole("status")).toHaveText("Zarezerwowano środki na cel.");
        await owner.reload();
        await openTab(owner, "Cele");
        const ownerSavings = owner.getByRole("region", { name: "Cele oszczędzania", includeHidden: true });
        await expect(ownerSavings.getByRole("listitem", { name: "Cel domowników" })).toContainText(/25,00\s*zł/);
      });
      await memberBudget.close();
      await owner.goto(houseUrl);
    });

    const householdId = new URL(houseUrl).searchParams.get("dom");
    const budget = new URL(`/budzet?dom=${householdId}&miesiac=${budgetMonth}`, houseUrl);
    const draftPage = await owner.context().newPage();
    await draftPage.goto(budget.href);
    await draftPage.getByRole("button", { name: "Dodaj wydatek" }).click();
    const draft = draftPage.getByRole("form", { name: "Dodaj wydatek" });
    await expect(draft).toHaveAttribute("data-ready", "true");
    await draft.getByLabel("Opis wydatku").fill("Środki czystości");
    await draft.getByLabel("Kwota w PLN").fill("12,10");
    await draft.getByLabel("Kategoria").selectOption("other");
    await draft.getByLabel("Data zakupu").fill("2024-12-31");
    await draft.getByLabel("Płatnik").selectOption({ label: "Olek testowy" });
    await expect(draftPage.getByText("Szkic wydatku", { exact: true })).toBeAttached();

    await owner.reload();
    await expect(owner.getByText("Prywatne zadanie Olka")).toHaveCount(0);
    await expect(owner.getByText("Opłacić rachunek domowy")).toBeVisible();
    await owner.goto(settingsUrl);
    await owner.getByRole("button", { name: "Usuń domownika — Olek testowy" }).click();
    await expect(owner.getByText("Olek testowy")).toHaveCount(0);

    await draft.getByRole("button", { name: "Zapisz wydatek" }).click();
    await expect(draft.getByLabel("Płatnik")).toHaveAccessibleDescription(/Płatnik nie jest już domownikiem/);
    await expect(draft.getByLabel("Opis wydatku")).toHaveValue("Środki czystości");
    await expect(draft.getByLabel("Płatnik")).toHaveValue("");
    await expect(draftPage.getByRole("region", { name: "Wydatki miesiąca", includeHidden: true }).getByText("Środki czystości")).toHaveCount(0);
    await draft.getByLabel("Płatnik").selectOption({ label: "Iga testowa (Ty)" });
    await draft.getByRole("button", { name: "Zapisz wydatek" }).click();
    await expect(draft.getByRole("status")).toContainText("Zapisano wydatek.");
    await draftPage.close();

    await member.reload();
    await expect(member.getByText("To gospodarstwo jest niedostępne.")).toBeVisible();
    await expect(member.getByText("Opłacić rachunek domowy")).toHaveCount(0);
    await expect(member.getByText("Prywatne zadanie Olka")).toBeVisible();
    await member.getByLabel("Menu", { exact: true }).click();
    await expect(member.getByRole("button", { name: "Wyloguj" })).toBeVisible();
    const revokedBudget = await memberContext.newPage();
    await revokedBudget.goto(budget.href);
    await expect(revokedBudget.getByText("To gospodarstwo jest niedostępne.")).toBeVisible();
    await expect(revokedBudget.getByRole("button", { name: "Zapisz plan" })).toHaveCount(0);
    await expect(revokedBudget.getByRole("region", { name: "Wspólna pula", includeHidden: true })).toHaveCount(0);
    await expect(revokedBudget.getByRole("region", { name: "Trend wydatków netto", includeHidden: true })).toHaveCount(0);
    await expect(revokedBudget.getByRole("region", { name: "Cele oszczędzania", includeHidden: true })).toHaveCount(0);
    await expect(revokedBudget.getByText("Zarejestruj zwrot", { exact: true })).toHaveCount(0);
    await expect(revokedBudget.getByText("Internet domowy")).toHaveCount(0);
    await revokedBudget.close();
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
