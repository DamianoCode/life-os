import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "./test";
import { addButton } from "./add-button";
import { formatAmount } from "../../src/modules/budget/plan";
import { todayInWarsaw } from "../../src/lib/warsaw-date";
import { mailLink } from "./mailpit";
import { fillSignupEmail, invitationPage } from "./signup";
import { openExpenseSheet } from "./expense-sheet";

const invitationSubject = "Life OS — zaproszenie do gospodarstwa";

const addDays = (day: string, days: number) => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
const weekdays = ["Poniedziałek", "Wtorek", "Środa", "Czwartek", "Piątek", "Sobota", "Niedziela"];
const dayMonth = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "long", timeZone: "UTC" });
/** "Wtorek, 8 grudnia", as the meal plan and the calendar name a day. */
const dayLabel = (day: string) => {
  const date = new Date(`${day}T00:00:00Z`);
  return `${weekdays[(date.getUTCDay() + 6) % 7]}, ${dayMonth.format(date)}`;
};

async function signup(page: Page, name: string, email: string) {
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill(name);
  await fillSignupEmail(page, email);
  await page.getByLabel("Hasło").fill(randomUUID());
  await page.getByRole("button", { name: "Utwórz konto" }).click();
}

async function noHorizontalScroll(page: Page, width: number) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
}

async function addTask(page: Page, householdId: string, title: string, day: string, scope: "personal" | "household") {
  await page.goto(`/zadania?dom=${householdId}`);
  await addButton(page, "zadanie").click();
  const form = page.getByRole("form", { name: "Dodaj zadanie" });
  await form.getByLabel("Nazwa zadania").fill(title);
  await form.getByLabel("Zaplanowany dzień").fill(day);
  await form.getByRole("radio", { name: scope === "household" ? "Wspólne" : "Prywatne" }).check();
  await form.getByRole("button", { name: "Zapisz zadanie" }).click();
  await expect(form.getByRole("status")).toHaveText("Dodano zadanie.");
}

const cell = (page: Page, day: string) => page.locator(`.cal-cell[data-date="${day}"]`);
const chips = (page: Page, day: string) => cell(page, day).locator(".cal-chip-text");
const panel = (page: Page) => page.getByRole("dialog");

test("kalendarz: miesiąc, filtry, panel dnia, szybkie zadanie, drugi domownik, tydzień, agenda, telefon i bez JS", async ({ page, browser, request }) => {
  test.setTimeout(180_000);
  const ownerEmail = `calendar-${randomUUID()}@example.test`;
  const memberEmail = `calendar-member-${randomUUID()}@example.test`;
  const today = todayInWarsaw();
  const month = today.slice(0, 7);
  // A second day in this month, and the expense day (the expense form takes no future dates).
  const other = addDays(today, 1).startsWith(month) ? addDays(today, 1) : addDays(today, -1);
  const expenseDay = other < today ? other : today;
  // A third day of this month for the quick-added task, so no cell needs "+N więcej".
  const third = [2, -2, 3, -3].map((offset) => addDays(today, offset)).find((day) => day.startsWith(month))!;
  const expenseText = `Wydatki ${formatAmount(18_450n)}`;

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/logowanie");
  await signup(page, "Iga testowa", ownerEmail);
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();

  await test.step("Bez gospodarstwa: tylko prywatne zadania i notka z drogą do gospodarstwa", async () => {
    const nav = page.locator(".shell-sidebar").getByRole("navigation", { name: "Moduły" });
    await expect(nav.getByRole("link")).toHaveText(["Pulpit", "Kalendarz", "Zadania", "Budżet", "Jadłospis", "Zakupy", "Zapasy", "Przepisy"]);
    await nav.getByRole("link", { name: "Kalendarz" }).click();
    await expect(page).toHaveURL("/kalendarz");
    await expect(nav.getByRole("link", { name: "Kalendarz" })).toHaveAttribute("aria-current", "page");
    const note = page.locator(".cal-auto-wide").getByRole("note");
    await expect(note).toContainText("Bez gospodarstwa kalendarz pokazuje tylko Twoje prywatne zadania i wydarzenia.");
    await expect(note.getByRole("link", { name: "Utwórz gospodarstwo" })).toHaveAttribute("href", "/gospodarstwo");
  });

  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Dom z kalendarzem");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  const householdId = new URL(page.url()).searchParams.get("dom")!;
  const monthUrl = `/kalendarz?dom=${householdId}&widok=miesiac`;

  await test.step("Dane z modułów: zadania, jadłospis, zapasy i wydatek", async () => {
    await addTask(page, householdId, "Dentysta Igi", today, "personal");
    await addTask(page, householdId, "Odkurzanie salonu", other, "household");

    await page.goto(`/jadlospis?dom=${householdId}`);
    await page.getByRole("button", { name: "Dodaj danie" }).first().click();
    await panel(page).getByRole("button", { name: /Bez przepisu/ }).click();
    await panel(page).getByLabel("Nazwa dania").fill("Zupa pomidorowa");
    await panel(page).getByRole("radio", { name: dayLabel(today) }).check();
    await panel(page).getByRole("radio", { name: "Obiad" }).check();
    await panel(page).getByRole("button", { name: "Dodaj do jadłospisu" }).click();
    await expect(panel(page)).toHaveCount(0);
    await expect(page.getByRole("group", { name: "Tydzień" })).not.toHaveAttribute("aria-busy", "true");
    await expect(page.locator(".plan-entry-title", { hasText: "Zupa pomidorowa" })).toBeVisible();

    await page.goto(`/zapasy?dom=${householdId}`);
    const pantry = page.getByRole("form", { name: "Szybkie dodawanie do zapasów" });
    await pantry.getByLabel("Termin").fill(other);
    await pantry.getByLabel("Dodaj do zapasów", { exact: true }).fill("jogurt 2");
    await pantry.getByLabel("Dodaj do zapasów", { exact: true }).press("Enter");
    await expect(pantry.getByRole("status")).toHaveText("Dodano do zapasów.");

    await page.goto(`/budzet?dom=${householdId}`);
    const expense = await openExpenseSheet(addButton(page, "wydatek"));
    await expense.getByLabel("Kwota w PLN").fill("184,50");
    await expense.getByLabel("Opis wydatku").fill("Zakupy w piekarni");
    await expense.getByLabel("Kategoria").selectOption("food");
    await expense.getByLabel("Data zakupu").fill(expenseDay);
    await expense.getByRole("button", { name: "Zapisz wydatek" }).click();
    await expect(expense.getByRole("status")).toContainText("Zapisano wydatek.");
  });

  await test.step("Miesiąc: każdy wpis na swoim dniu", async () => {
    await page.goto(monthUrl);
    await expect(page.locator(".cal-period-label")).toHaveText(new Intl.DateTimeFormat("pl-PL", {
      month: "long", year: "numeric", timeZone: "UTC",
    }).format(new Date(`${month}-01T00:00:00Z`)));
    await expect(page.locator(".cal-cell")).toHaveCount(42);
    await expect(cell(page, today)).toHaveAttribute("data-today", "true");
    await expect(chips(page, today)).toContainText(["Dentysta Igi", "Zupa pomidorowa"]);
    await expect(chips(page, other)).toContainText(["Odkurzanie salonu", "jogurt"]);
    await expect(chips(page, expenseDay)).toContainText([expenseText]);
    await expect(cell(page, today).locator(".cal-cell-link"))
      .toHaveAttribute("aria-label", `${dayLabel(today)}: ${expenseDay === today ? 3 : 2} wpisy`);
  });

  await test.step("Filtry ukrywają rodzaje, zostają w adresie i są zapamiętane", async () => {
    const filterDetails = page.locator(".cal-filters:visible");
    const filterSummary = filterDetails.locator("summary");
    const openFilters = async () => {
      if (await filterDetails.getAttribute("open") === null) await filterSummary.click();
    };
    await expect(page.getByRole("link", { name: "Ukryj: Zadania" })).toBeHidden();
    await openFilters();
    await page.getByRole("link", { name: "Ukryj: Zadania" }).click();
    await expect(page).toHaveURL(/rodzaje=event%2Cbill%2Cmeal%2Cexpiry%2Cexpenses|rodzaje=event,bill,meal,expiry,expenses/);
    await expect(chips(page, today)).toHaveText(["Zupa pomidorowa", ...(expenseDay === today ? [expenseText] : [])]);
    await expect(chips(page, other)).toHaveText(["jogurt", ...(expenseDay === other ? [expenseText] : [])]);
    await page.getByRole("link", { name: "Ukryj: Jadłospis" }).click();
    await expect(page.getByRole("link", { name: "Pokaż: Jadłospis" })).toBeVisible();
    await expect(chips(page, today)).not.toContainText(["Zupa pomidorowa"]);
    await page.reload();
    await expect(filterSummary).toContainText("(2)");
    await openFilters();
    await expect(page.getByRole("link", { name: "Pokaż: Jadłospis" })).toBeVisible();
    await expect(chips(page, other)).toContainText(["jogurt"]);
    await expect(chips(page, other)).not.toContainText(["Odkurzanie salonu"]);

    // The module link has no filter: the remembered one comes back.
    await page.locator(".shell-sidebar").getByRole("link", { name: "Kalendarz" }).click();
    await expect(page).toHaveURL(/rodzaje=event%2Cbill%2Cexpiry%2Cexpenses|rodzaje=event,bill,expiry,expenses/);
    await expect(page.locator(".cal-auto-wide .cal-filters > summary")).toContainText("(2)");
    await openFilters();
    await expect(page.locator(".cal-auto-wide").getByRole("link", { name: "Pokaż: Zadania" })).toBeVisible();

    await page.goto(`${monthUrl}&rodzaje=event,bill,expiry,expenses`);
    await openFilters();
    await page.getByRole("link", { name: "Pokaż: Zadania" }).click();
    await expect(page.getByRole("link", { name: "Ukryj: Zadania" })).toBeVisible();
    await page.getByRole("link", { name: "Pokaż: Jadłospis" }).click();
    await expect(page).toHaveURL(/rodzaje=wszystkie/);
    await expect(chips(page, today)).toContainText(["Dentysta Igi", "Zupa pomidorowa"]);
    await page.locator(".shell-sidebar").getByRole("link", { name: "Kalendarz" }).click();
    await expect(page.locator(".cal-auto-wide .cal-filters > summary")).toHaveText("Filtry");
    await openFilters();
    await expect(page.locator(".cal-auto-wide").getByRole("link", { name: "Ukryj: Zadania" })).toBeVisible();
    await expect(page).not.toHaveURL(/rodzaje=event/);
  });

  await test.step("Panel dnia: wszystkie wpisy z linkami do źródeł", async () => {
    await page.goto(monthUrl);
    await cell(page, today).locator(".cal-cell-link").click();
    await expect(page).toHaveURL(new RegExp(`panel=${today}`));
    const sheet = panel(page);
    await expect(sheet.getByRole("heading", { name: dayLabel(today), level: 2 })).toBeVisible();
    await expect(sheet.getByRole("heading", { name: "Zadania" })).toBeVisible();
    await expect(sheet.getByRole("link", { name: /Dentysta Igi\s*Prywatne/ })).toHaveAttribute("href", `/zadania?dom=${householdId}`);
    await expect(sheet.getByRole("link", { name: /Zupa pomidorowa\s*Obiad · 2 porcje/ }))
      .toHaveAttribute("href", new RegExp(`^/jadlospis\\?dom=${householdId}&tydzien=\\d{4}-W\\d{2}$`));
    await sheet.getByRole("link", { name: /Dentysta Igi/ }).click();
    await expect(page).toHaveURL(`/zadania?dom=${householdId}`);
    await page.goBack();
    await expect(panel(page).getByRole("heading", { name: dayLabel(today), level: 2 })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
    await expect(page).toHaveURL(monthUrl);
    await expect(cell(page, today).locator(".cal-cell-link")).toBeFocused();

    await cell(page, other).locator(".cal-cell-link").click();
    await expect(panel(page).getByRole("link", { name: /jogurt/ })).toHaveAttribute("href", `/zapasy?dom=${householdId}`);
    await expect(panel(page).getByRole("link", { name: /Odkurzanie salonu\s*Wspólne/ })).toBeVisible();
    await panel(page).getByRole("link", { name: "Zamknij" }).click();
    await expect(panel(page)).toHaveCount(0);

    await cell(page, expenseDay).locator(".cal-cell-link").click();
    await panel(page).getByRole("link", { name: new RegExp(`${expenseText.replace(/\s/g, "\\s")}\\s*1 wydatek`) }).click();
    await expect(page).toHaveURL(`/budzet?dom=${householdId}&miesiac=${month}&widok=wydatki`);
    await expect(page.getByText("Zakupy w piekarni")).toBeVisible();
  });

  await test.step("Szybkie zadanie na wybrany dzień trafia do kalendarza i do Zadań", async () => {
    await page.goto(`${monthUrl}&panel=${third}`);
    const form = panel(page).getByRole("form", { name: "Dodaj zadanie na ten dzień" });
    // The panel is that day already, so the form does not ask for it.
    await expect(form.locator('input[type="date"]')).toHaveCount(0);
    await expect(form.getByRole("radio", { name: "Wspólne" })).toBeChecked();
    await form.getByLabel("Nazwa zadania").fill("Podlać kwiaty");
    await form.getByRole("button", { name: "Dodaj" }).click();
    await expect(form.getByRole("status")).toHaveText("Dodano zadanie.");
    await expect(panel(page).getByRole("link", { name: /Podlać kwiaty\s*Wspólne/ })).toBeVisible();
    await panel(page).getByRole("link", { name: "Zamknij" }).click();
    await expect(chips(page, third)).toHaveText(["Podlać kwiaty"]);

    await page.goto(`/zadania?dom=${householdId}`);
    const row = page.locator(".task-row", { hasText: "Podlać kwiaty" });
    await expect(row).toBeVisible();
    await expect(row.locator("time")).toHaveAttribute("datetime", third);
  });

  await test.step("Tydzień i agenda", async () => {
    await page.goto(`/kalendarz?dom=${householdId}&widok=tydzien`);
    await expect(page.locator(".cal-week-day")).toHaveCount(7);
    const day = page.locator(`.cal-week-day[data-date="${today}"]`);
    await expect(day).toHaveAttribute("data-today", "true");
    await expect(day.locator(".cal-entry-title")).toContainText(["Dentysta Igi", "Zupa pomidorowa"]);
    // Columns follow the room beside the sidebar; the main button stays in the title's row.
    for (const [width, columns] of [[1733, 7], [1318, 4], [1024, 4], [390, 1], [360, 1], [320, 1]]) {
      await page.setViewportSize({ width, height: 900 });
      const tops = await page.locator(".cal-week-day").evaluateAll((days) => days.map((item) => Math.round(item.getBoundingClientRect().top)));
      expect(tops.filter((top) => top === tops[0]), `${width} px`).toHaveLength(columns);
      const [title, add] = await Promise.all([page.getByRole("heading", { level: 1 }), page.locator(".cal-add-event")].map((item) => item.boundingBox()));
      if (width >= 360) expect(add!.y, `${width} px`).toBeLessThan(title!.y + title!.height);
      await noHorizontalScroll(page, width);
    }
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.getByRole("link", { name: /^Następny tydzień/ }).click();
    await expect(page).toHaveURL(new RegExp(`widok=tydzien&dzien=${addDays(today, 7)}`));
    await page.getByRole("link", { name: "Dziś" }).click();
    await expect(page).toHaveURL(`/kalendarz?dom=${householdId}&widok=tydzien`);

    await page.getByRole("navigation", { name: "Widok kalendarza" }).getByRole("link", { name: "Agenda" }).click();
    await expect(page).toHaveURL(`/kalendarz?dom=${householdId}&widok=agenda`);
    await expect(page.locator(".cal-period-label")).toHaveText("Najbliższe 14 dni");
    const agendaDay = page.locator(`.cal-agenda-day[data-date="${today}"]`);
    await expect(agendaDay.getByRole("heading")).toContainText("dziś");
    await expect(agendaDay.locator(".cal-entry-title")).toContainText(["Dentysta Igi", "Zupa pomidorowa"]);
    await expect(page.locator(".cal-agenda-empty").first()).toContainText("Brak wpisów");
    await page.getByRole("link", { name: /^Następny 14 dni/ }).click();
    await expect(page).toHaveURL(new RegExp(`widok=agenda&dzien=${addDays(today, 14)}`));
  });

  const memberContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const member = await memberContext.newPage();
    await test.step("Drugi domownik widzi wspólne wpisy, ale nie prywatne zadanie", async () => {
      await page.goto(`/gospodarstwo?dom=${householdId}`);
      await page.getByLabel("Adres e-mail domownika").fill(memberEmail);
      await page.getByRole("button", { name: "Wyślij zaproszenie" }).click();
      await expect(page.getByRole("status").getByText("Wysłano zaproszenie.")).toBeVisible();
      const invitation = await mailLink(request, memberEmail, invitationSubject);
      await member.goto(invitation.url);
      await signup(member, "Olek testowy", memberEmail);
      await expect(member).toHaveURL(invitationPage(invitation.url));
      await member.getByRole("button", { name: "Dołącz do gospodarstwa" }).click();
      await expect(member).not.toHaveURL(/zaproszenie/);

      await member.setViewportSize({ width: 1280, height: 900 });
      await member.goto(monthUrl);
      await expect(chips(member, other)).toContainText(["Odkurzanie salonu", "jogurt"]);
      await expect(chips(member, third)).toHaveText(["Podlać kwiaty"]);
      await expect(chips(member, today)).toContainText(["Zupa pomidorowa"]);
      await expect(chips(member, expenseDay)).toContainText([expenseText]);
      await expect(member.locator(".cal-month")).not.toContainText("Dentysta Igi");
      await member.goto(`${monthUrl}&panel=${today}`);
      await expect(panel(member).getByRole("link", { name: /Zupa pomidorowa/ })).toBeVisible();
      await expect(panel(member)).not.toContainText("Dentysta Igi");
    });

    await test.step("Telefon: agenda domyślnie, kropki w miesiącu, bez przewijania w bok", async () => {
      for (const width of [390, 360]) {
        await member.setViewportSize({ width, height: 800 });
        await member.goto(`/kalendarz?dom=${householdId}`);
        await expect(member.locator(".cal-auto-wide")).toBeHidden();
        const narrow = member.locator(".cal-auto-narrow");
        await expect(narrow.locator(".cal-period-label")).toHaveText("Najbliższe 14 dni");
        await expect(narrow.locator(`.cal-agenda-day[data-date="${today}"]`)).toContainText("Zupa pomidorowa");
        await noHorizontalScroll(member, width);

        await member.goto(monthUrl);
        await expect(cell(member, other).locator(".cal-chips")).toBeHidden();
        await expect(cell(member, other).locator(".cal-dots .cal-dot")).toHaveCount(expenseDay === other ? 3 : 2);
        await noHorizontalScroll(member, width);
        await cell(member, other).locator(".cal-cell-link").click();
        await expect(panel(member).getByRole("link", { name: /Odkurzanie salonu/ })).toBeVisible();
        await noHorizontalScroll(member, width);
        await panel(member).getByRole("link", { name: "Zamknij" }).click();
        await expect(panel(member)).toHaveCount(0);

        await member.goto(`/kalendarz?dom=${householdId}&widok=tydzien`);
        await noHorizontalScroll(member, width);
      }
    });
  } finally {
    await memberContext.close();
  }

  await test.step("Bez JavaScriptu: nawigacja, widoki i panel dnia działają jako linki", async () => {
    const noScript = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() });
    try {
      const plain = await noScript.newPage();
      await plain.setViewportSize({ width: 1280, height: 900 });
      await plain.goto(monthUrl);
      await plain.getByRole("link", { name: /^Następny miesiąc/ }).click();
      const nextMonth = addDays(`${month}-28`, 7).slice(0, 7);
      await expect(plain).toHaveURL(`/kalendarz?dom=${householdId}&widok=miesiac&miesiac=${nextMonth}`);
      await plain.getByRole("link", { name: "Dziś" }).click();
      await expect(plain).toHaveURL(monthUrl);
      await plain.locator(".cal-filters:visible > summary").click();
      await plain.getByRole("link", { name: "Ukryj: Wydatki" }).click();
      await expect(plain).toHaveURL(/rodzaje=/);
      await expect(chips(plain, expenseDay)).not.toContainText([expenseText]);
      await plain.getByRole("navigation", { name: "Widok kalendarza" }).getByRole("link", { name: "Tydzień" }).click();
      await expect(plain).toHaveURL(new RegExp(`widok=tydzien`));
      await plain.locator(`.cal-week-day[data-date="${today}"] h3 a`).click();
      await expect(plain).toHaveURL(new RegExp(`panel=${today}`));
      await expect(panel(plain).getByRole("link", { name: /Zupa pomidorowa/ })).toBeVisible();
      await panel(plain).getByRole("link", { name: "Zamknij" }).click();
      await expect(panel(plain)).toHaveCount(0);
      await expect(plain.locator(`.cal-week-day[data-date="${today}"]`)).toBeVisible();
    } finally {
      await noScript.close();
    }
  });
});
