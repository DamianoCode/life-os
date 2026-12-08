import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { nearDayLabel } from "../../src/app/_calendar/calendar-text";
import { addDays } from "../../src/lib/iso-day";
import { formatAmount } from "../../src/modules/budget/plan";
import { todayInWarsaw } from "../../src/lib/warsaw-date";
import { mailLink } from "./mailpit";

async function signUp(page: Page) {
  const email = `${randomUUID()}@example.test`;
  const password = randomUUID();
  await page.goto("/logowanie");
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill("Iga testowa");
  await page.getByLabel("Adres e-mail").fill(email);
  await page.getByLabel("Hasło").fill(password);
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await expect(page).toHaveURL("/");
  return { email, password };
}

const widgetOrder = (page: Page) => page.getByRole("main").locator("[data-widget]")
  .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-widget")));

test("pulpit bez gospodarstwa pokazuje dzień, zadania i drogę do gospodarstwa", async ({ page }) => {
  await signUp(page);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(/^(Dzień dobry|Dobry wieczór), Iga$/);
  await expect(main.locator("time").first()).toHaveAttribute("datetime", todayInWarsaw());
  await expect(page.locator(".shell-sidebar").getByRole("link", { name: "Pulpit" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("region", { name: "Na dziś" })).toContainText("Nic zaległego ani zaplanowanego na dziś.");
  await expect(main.getByText("Dodaj zadanie", { exact: true })).toBeVisible();
  await expect(main.getByText("Dodaj wydatek", { exact: true })).toHaveCount(0);
  await expect(main.getByRole("region", { name: "Budżet domu" }).getByRole("link", { name: /Utwórz gospodarstwo/ }))
    .toHaveAttribute("href", "/gospodarstwo");
});

test("pulpit z gospodarstwem: szybkie dodawanie i linki do modułów", async ({ page }) => {
  await signUp(page);
  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Dom pulpitu");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  const householdId = new URL(page.url()).searchParams.get("dom") ?? "";
  const main = page.getByRole("main");
  await expect(main.locator(".pulpit-header .page-title").getByText(/· Dom pulpitu/)).toBeVisible();

  // A task added from the Pulpit for today shows up in "Na dziś".
  await main.getByText("Dodaj zadanie", { exact: true }).click();
  const taskForm = page.getByRole("form", { name: "Dodaj zadanie" });
  await taskForm.getByLabel("Nazwa zadania").fill("Wynieść śmieci");
  await taskForm.getByLabel("Zaplanowany dzień").fill(todayInWarsaw());
  await taskForm.getByRole("button", { name: "Zapisz zadanie" }).click();
  await expect(taskForm.getByRole("status")).toHaveText("Dodano zadanie.");
  await taskForm.getByRole("button", { name: "Zamknij" }).click();
  await expect(page.getByRole("region", { name: "Na dziś" }).getByText("Wynieść śmieci", { exact: true })).toBeVisible();

  // An expense added from the Pulpit updates the month card.
  const month = page.getByRole("region", { name: "Podsumowanie miesiąca" });
  await expect(month).toContainText("Brak planu");
  await main.getByText("Dodaj wydatek", { exact: true }).click();
  const expenseForm = page.getByRole("form", { name: "Dodaj wydatek" });
  await expenseForm.getByLabel("Kwota w PLN").fill("12,50");
  await expenseForm.getByLabel("Opis wydatku").fill("Chleb");
  await expenseForm.getByLabel("Kategoria").selectOption("food");
  await expenseForm.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(expenseForm.getByRole("status")).toContainText("Zapisano wydatek.");
  await expenseForm.getByRole("button", { name: "Zamknij" }).click();
  await expect(month.getByText(formatAmount(1_250n))).toBeVisible();

  // Phone: one column, actions in reach, nothing scrolls sideways.
  await page.setViewportSize({ width: 360, height: 780 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.setViewportSize({ width: 1280, height: 900 });

  // Widget links land on the right part of the budget and on Zadania.
  const pool = main.locator('[data-widget="pool"]');
  await pool.getByRole("link", { name: "Szczegóły" }).click();
  await expect(page).toHaveURL(`/budzet?dom=${householdId}&widok=cele#budget-pool-heading`);
  await expect(page.getByRole("heading", { name: "Wspólna pula", level: 2 })).toBeVisible();
  await page.goBack();
  await page.getByRole("region", { name: "Na dziś" }).getByRole("link", { name: /Wszystkie zadania/ }).click();
  await expect(page).toHaveURL(`/zadania?dom=${householdId}`);
  await expect(page.getByText("Wynieść śmieci", { exact: true })).toBeVisible();
  await page.locator(".shell-sidebar").getByRole("link", { name: "Pulpit" }).click();
  await expect(page).toHaveURL(`/?dom=${householdId}`);
});

test("dostosuj pulpit: ukrycie, kolejność, zapis na koncie i powrót do domyślnych", async ({ page }) => {
  const { email, password } = await signUp(page);
  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Dom układu");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  const main = page.getByRole("main");
  await expect.poll(() => widgetOrder(page)).toEqual(["month", "pool", "categories-near-limit", "goals"]);

  await main.getByText("Dostosuj", { exact: true }).click();
  const editor = page.getByRole("form", { name: "Dostosuj Pulpit" });
  await expect(editor.getByRole("button", { name: "Miesiąc: w górę" })).toBeDisabled();
  await editor.getByRole("checkbox", { name: "Wspólna pula" }).uncheck();
  // Goals two places up; focus stays on the moved row's button, and on its other button at the top.
  const goalsUp = editor.getByRole("button", { name: "Cele: w górę" });
  await goalsUp.click();
  await expect(goalsUp).toBeFocused();
  await goalsUp.click();
  await goalsUp.click();
  await expect(goalsUp).toBeDisabled();
  await expect(editor.getByRole("button", { name: "Cele: w dół" })).toBeFocused();
  await editor.getByRole("button", { name: "Zapisz układ" }).click();
  await expect(editor.getByRole("status")).toHaveText("Zapisano układ Pulpitu.");
  await expect.poll(() => widgetOrder(page)).toEqual(["goals", "month", "categories-near-limit"]);
  // Saved order stays in the editor: enabled first, hidden after them.
  await expect(editor.getByRole("checkbox")).toHaveCount(11);
  await expect(editor.getByRole("checkbox", { name: "Wspólna pula" })).not.toBeChecked();
  await editor.getByRole("button", { name: "Zamknij" }).click();

  await page.setViewportSize({ width: 360, height: 780 });
  await main.getByText("Dostosuj", { exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await editor.getByRole("button", { name: "Zamknij" }).click();
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.reload();
  await expect.poll(() => widgetOrder(page)).toEqual(["goals", "month", "categories-near-limit"]);
  await page.locator(".shell-sidebar").getByRole("button", { name: "Wyloguj" }).click();
  await expect(page).toHaveURL(/\/logowanie$/);
  await page.getByLabel("Adres e-mail").fill(email);
  await page.getByLabel("Hasło").fill(password);
  await page.getByRole("button", { name: "Zaloguj się" }).click();
  await expect(page).toHaveURL("/");
  await expect.poll(() => widgetOrder(page)).toEqual(["goals", "month", "categories-near-limit"]);

  // Everything hidden: only the fixed parts and a calm way back.
  await main.getByText("Dostosuj", { exact: true }).click();
  for (const box of await editor.getByRole("checkbox").all()) await box.uncheck();
  await editor.getByRole("button", { name: "Zapisz układ" }).click();
  await expect(editor.getByRole("status")).toHaveText("Zapisano układ Pulpitu.");
  await editor.getByRole("button", { name: "Zamknij" }).click();
  await expect(main.locator("[data-widget]")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Na dziś" })).toBeVisible();
  await expect(main.getByText("Wszystkie karty są ukryte.", { exact: false })).toBeVisible();
  await main.getByRole("link", { name: /Dostosuj Pulpit/ }).click();
  await expect(editor).toBeVisible();

  await editor.getByRole("button", { name: "Przywróć domyślne" }).click();
  await expect(editor.getByRole("status")).toHaveText("Przywrócono domyślny układ.");
  await expect(editor.getByRole("checkbox", { name: "Wspólna pula" })).toBeChecked();
  await expect.poll(() => widgetOrder(page)).toEqual(["month", "pool", "categories-near-limit", "goals"]);
  await page.reload();
  await expect.poll(() => widgetOrder(page)).toEqual(["month", "pool", "categories-near-limit", "goals"]);
});

test("lista zakupów na pulpicie: włączenie, szybkie dopisanie i pozycje drugiego domownika", async ({ page, browser, request }) => {
  test.setTimeout(120_000);
  await signUp(page);
  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Dom zakupów pulpitu");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  const householdId = new URL(page.url()).searchParams.get("dom") ?? "";
  const main = page.getByRole("main");
  // Off by default, so layouts saved before it stay as they were.
  await expect.poll(() => widgetOrder(page)).toEqual(["month", "pool", "categories-near-limit", "goals"]);

  await main.getByText("Dostosuj", { exact: true }).click();
  const editor = page.getByRole("form", { name: "Dostosuj Pulpit" });
  await expect(editor.getByText("Co zostało do kupienia", { exact: false })).toBeVisible();
  await editor.getByRole("checkbox", { name: "Lista zakupów" }).check();
  await editor.getByRole("button", { name: "Zapisz układ" }).click();
  await expect(editor.getByRole("status")).toHaveText("Zapisano układ Pulpitu.");
  await editor.getByRole("button", { name: "Zamknij" }).click();
  await expect.poll(() => widgetOrder(page)).toEqual(["month", "pool", "categories-near-limit", "goals", "shopping-list"]);

  const widget = page.getByRole("region", { name: "Lista zakupów" });
  await expect(widget.getByText("Lista jest pusta.")).toBeVisible();
  await expect(widget.getByRole("link", { name: /Cała lista/ })).toHaveAttribute("href", `/zakupy?dom=${householdId}`);

  const quickAdd = widget.getByLabel("Dodaj do listy", { exact: true });
  await quickAdd.fill("mleko 2 l");
  await quickAdd.press("Enter");
  await expect(widget.getByText("mleko", { exact: true })).toBeVisible();
  await expect(quickAdd).toHaveValue("");
  await quickAdd.fill("chleb");
  await quickAdd.press("Enter");
  // Shop order: bread (pieczywo) before milk (nabiał), whatever the order of adding.
  await expect(widget.locator(".pulpit-shopping-name")).toHaveText(["chleb", "mleko"]);
  await expect(widget.getByText("2 pozycje do kupienia")).toBeVisible();
  await expect(widget.locator("li").filter({ hasText: "mleko" })).toContainText("2 l");

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.setViewportSize({ width: 1280, height: 900 });

  await widget.getByRole("link", { name: /Cała lista/ }).click();
  await expect(page).toHaveURL(`/zakupy?dom=${householdId}`);
  await expect(page.getByRole("region", { name: "Pieczywo" }).getByRole("button", { name: "chleb", exact: true })).toBeVisible();

  const memberEmail = `pulpit-member-${randomUUID()}@example.test`;
  const memberContext = await browser.newContext();
  try {
    const member = await memberContext.newPage();
    await page.goto(`/gospodarstwo?dom=${householdId}`);
    await page.getByLabel("Adres e-mail domownika").fill(memberEmail);
    await page.getByRole("button", { name: "Wyślij zaproszenie" }).click();
    await expect(page.getByRole("status").getByText("Wysłano zaproszenie.")).toBeVisible();
    const invitation = await mailLink(request, memberEmail, "Life OS — zaproszenie do gospodarstwa");
    await member.goto(invitation.url);
    await member.getByRole("button", { name: "Utwórz konto" }).click();
    await member.getByLabel("Imię").fill("Olek testowy");
    await member.getByLabel("Adres e-mail").fill(memberEmail);
    await member.getByLabel("Hasło").fill(randomUUID());
    await member.getByRole("button", { name: "Utwórz konto" }).click();
    await expect(member).toHaveURL(invitation.url);
    await member.getByRole("button", { name: "Wyślij link potwierdzający" }).click();
    const verification = await mailLink(request, memberEmail, "Life OS — potwierdź adres e-mail");
    await member.goto(verification.url);
    await member.getByRole("button", { name: "Dołącz do gospodarstwa" }).click();
    await expect(member).not.toHaveURL(/zaproszenie/);

    await member.goto(`/zakupy?dom=${householdId}`);
    const memberAdd = member.getByLabel("Dodaj do listy", { exact: true });
    await memberAdd.fill("jabłka 1 kg");
    await memberAdd.press("Enter");
    await expect(member.getByRole("button", { name: "jabłka, 1 kg" })).toBeVisible();
  } finally {
    await memberContext.close();
  }

  await page.goto(`/?dom=${householdId}`);
  await expect(widget.locator(".pulpit-shopping-name")).toHaveText(["jabłka", "chleb", "mleko"]);
  await expect(widget.getByText("3 pozycje do kupienia")).toBeVisible();
});

test("najbliższe 7 dni na pulpicie: prywatne bez gospodarstwa, potem wydarzenia, zadania i terminy domu", async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await signUp(page);
  const today = todayInWarsaw();
  const tomorrow = addDays(today, 1);
  const main = page.getByRole("main");
  const dialog = page.getByRole("dialog");

  async function addEvent(query: string, title: string, times: [string, string], visibility?: "Prywatne") {
    await page.goto(`/kalendarz?${query}panel=${today}&wydarzenie=nowe`);
    const form = dialog.getByRole("form", { name: "Nowe wydarzenie" });
    await form.getByLabel("Tytuł").fill(title);
    await form.getByLabel("Od", { exact: true }).fill(times[0]);
    await form.getByLabel("Do (opcjonalnie)").fill(times[1]);
    if (visibility) await form.getByRole("radio", { name: visibility }).check();
    await form.getByRole("button", { name: "Dodaj wydarzenie" }).click();
    await expect(page).toHaveURL(`/kalendarz?${query}panel=${today}`);
  }
  async function addTask(query: string, title: string, day: string) {
    await page.goto(`/kalendarz?${query}panel=${day}`);
    const quick = dialog.getByRole("form", { name: "Dodaj zadanie na ten dzień" });
    await quick.getByLabel("Nazwa zadania").fill(title);
    await quick.getByRole("button", { name: "Dodaj" }).click();
    await expect(quick.getByRole("status")).toHaveText("Dodano zadanie.");
  }

  await test.step("Bez gospodarstwa: włączenie karty i prywatne wpisy", async () => {
    await addEvent("", "Przegląd auta", ["09:00", "10:00"]);
    await addTask("", "Odebrać paczkę", tomorrow);
    await addTask("", "Daleki termin", addDays(today, 7));
    await page.goto("/");
    await main.getByText("Dostosuj", { exact: true }).click();
    const editor = page.getByRole("form", { name: "Dostosuj Pulpit" });
    const row = editor.locator("li").filter({ has: page.getByRole("checkbox", { name: "Najbliższe 7 dni" }) });
    await expect(row).toContainText("Wydarzenia, zadania i terminy z kalendarza");
    await expect(row).not.toContainText("Pokaże się, gdy będziesz mieć gospodarstwo.");
    await editor.getByRole("checkbox", { name: "Najbliższe 7 dni" }).check();
    await editor.getByRole("button", { name: "Zapisz układ" }).click();
    await expect(editor.getByRole("status")).toHaveText("Zapisano układ Pulpitu.");
    await editor.getByRole("button", { name: "Zamknij" }).click();

    const widget = page.getByRole("region", { name: "Najbliższe 7 dni" });
    await expect(widget.locator("h3")).toHaveText(["Dziś", "Jutro"]);
    await expect(widget.locator(".cal-entry-title")).toHaveText(["Przegląd auta", "Odebrać paczkę"]);
    await expect(widget.getByRole("link", { name: /Przegląd auta\s*09:00–10:00 · Prywatne/ })).toBeVisible();
    await expect(widget.locator(".cal-private")).toHaveCount(1);
    await expect(widget.getByText("Daleki termin")).toHaveCount(0);
    await expect(widget.getByRole("link", { name: /Cały kalendarz/ })).toHaveAttribute("href", "/kalendarz?widok=agenda");
  });

  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Dom tygodnia");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  const householdId = new URL(page.url()).searchParams.get("dom") ?? "";
  const dom = `dom=${householdId}&`;
  const inThree = addDays(today, 3);

  await test.step("Z gospodarstwem: wspólne wydarzenie, zadanie na jutro i termin za trzy dni", async () => {
    await addEvent(dom, "Dentysta", ["14:30", "15:15"]);
    await addEvent(dom, "Urodziny Oli", ["18:00", "20:00"], "Prywatne");
    await addTask(dom, "Wynieść śmieci", tomorrow);
    await page.goto(`/zapasy?dom=${householdId}`);
    const form = page.getByRole("form", { name: "Szybkie dodawanie do zapasów" });
    await form.getByLabel("Termin").fill(inThree);
    await form.getByLabel("Dodaj do zapasów", { exact: true }).fill("mleko 2 l");
    await form.getByLabel("Dodaj do zapasów", { exact: true }).press("Enter");
    await expect(form.getByRole("status")).toHaveText("Dodano do zapasów.");

    await page.goto(`/?dom=${householdId}`);
    await expect.poll(() => widgetOrder(page)).toContain("calendar-week");
    const widget = page.getByRole("region", { name: "Najbliższe 7 dni" });
    await expect(widget.locator("h3")).toHaveText(["Dziś", "Jutro", nearDayLabel(inThree, today)]);
    const day = (date: string) => widget.locator(`.pulpit-calendar-day[data-date="${date}"] .cal-entry-title`);
    await expect(day(today)).toHaveText(["Przegląd auta", "Dentysta", "Urodziny Oli"]);
    // Same-day tasks follow created_at, which a drifting test database clock can flip: any order.
    await expect(day(tomorrow)).toHaveCount(2);
    expect((await day(tomorrow).allTextContents()).sort()).toEqual(["Odebrać paczkę", "Wynieść śmieci"]);
    await expect(day(inThree)).toHaveText(["mleko"]);
    await expect(widget.locator(`.pulpit-calendar-day[data-date="${inThree}"] .cal-entry`)).toHaveAttribute("data-tone", "warn");
    await expect(widget.locator(".cal-private")).toHaveCount(2);
    await expect(widget.getByRole("link", { name: /Dentysta\s*14:30–15:15$/ })).toBeVisible();
    await expect(widget.getByText("Daleki termin")).toHaveCount(0);

    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.setViewportSize({ width: 1280, height: 900 });

    await widget.getByRole("link", { name: /Cały kalendarz/ }).click();
    await expect(page).toHaveURL(`/kalendarz?dom=${householdId}&widok=agenda`);
    await expect(page.locator(`.cal-agenda-day[data-date="${today}"]`).getByText("Dentysta")).toBeVisible();
  });
});
