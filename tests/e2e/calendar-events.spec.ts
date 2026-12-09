import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { todayInWarsaw } from "../../src/lib/warsaw-date";
import { mailLink } from "./mailpit";

const invitationSubject = "Life OS — zaproszenie do gospodarstwa";
const verificationSubject = "Life OS — potwierdź adres e-mail";

const addDays = (day: string, days: number) => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
const weekdays = ["Poniedziałek", "Wtorek", "Środa", "Czwartek", "Piątek", "Sobota", "Niedziela"];
const dayMonth = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "long", timeZone: "UTC" });
/** "Wtorek, 8 grudnia", as the calendar names a day. */
const dayLabel = (day: string) => {
  const date = new Date(`${day}T00:00:00Z`);
  return `${weekdays[(date.getUTCDay() + 6) % 7]}, ${dayMonth.format(date)}`;
};

async function signup(page: Page, name: string, email: string) {
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill(name);
  await page.getByLabel("Adres e-mail").fill(email);
  await page.getByLabel("Hasło").fill(randomUUID());
  await page.getByRole("button", { name: "Utwórz konto" }).click();
}

async function noHorizontalScroll(page: Page, width: number) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
}

const cell = (page: Page, day: string) => page.locator(`.cal-cell[data-date="${day}"]`);
const chips = (page: Page, day: string) => cell(page, day).locator(".cal-chip-text");
const panel = (page: Page) => page.getByRole("dialog");
const newEventForm = (page: Page) => panel(page).getByRole("form", { name: "Nowe wydarzenie" });
const editForm = (page: Page) => panel(page).getByRole("form", { name: "Edytuj wydarzenie" });

/** Fills the add/edit form; `times: null` ticks "Cały dzień". */
async function fillEvent(form: Locator, { title, times, location }: {
  title?: string; times?: [string, string] | null; location?: string;
}) {
  if (title !== undefined) await form.getByLabel("Tytuł").fill(title);
  if (times === null) await form.getByLabel("Cały dzień").check();
  else if (times) {
    await form.getByLabel("Od", { exact: true }).fill(times[0]);
    await form.getByLabel("Do (opcjonalnie)").fill(times[1]);
  }
  if (location !== undefined) await form.getByLabel("Miejsce (opcjonalnie)").fill(location);
}

/**
 * Events in this exact order first, then the tasks in any order. Same-day tasks follow created_at (newest first),
 * which can flip when the test database's clock steps backwards (Docker/WSL2 drift), so the test does not pin it.
 */
async function expectTitles(titles: Locator, events: string[], tasks: string[]) {
  await expect(titles).toHaveCount(events.length + tasks.length);
  for (const [index, title] of events.entries()) await expect(titles.nth(index)).toHaveText(title);
  const rest = await titles.allTextContents();
  expect(rest.slice(events.length).sort()).toEqual([...tasks].sort());
}

test("kalendarz: własne wydarzenia — dodawanie, kolejność, widoczność, edycja, usuwanie, filtr, bez JS i telefon", async ({ page, browser, request }) => {
  test.setTimeout(240_000);
  const ownerEmail = `events-${randomUUID()}@example.test`;
  const memberEmail = `events-member-${randomUUID()}@example.test`;
  const today = todayInWarsaw();
  const month = today.slice(0, 7);
  // Another day of this month for the event added before there is a household.
  const other = addDays(today, 1).startsWith(month) ? addDays(today, 1) : addDays(today, -1);

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/logowanie");
  await signup(page, "Iga testowa", ownerEmail);
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();

  await test.step("Bez gospodarstwa: prywatne wydarzenie z przycisku w nagłówku", async () => {
    await page.goto("/kalendarz?widok=miesiac");
    await page.getByRole("link", { name: "Dodaj wydarzenie" }).click();
    await expect(page).toHaveURL(`/kalendarz?widok=miesiac&panel=${today}&wydarzenie=nowe`);
    await expect(panel(page).getByRole("heading", { name: "Nowe wydarzenie", level: 2 })).toBeVisible();
    const form = newEventForm(page);
    await expect(form.getByLabel("Tytuł")).toBeFocused();
    await expect(form.getByLabel("Dzień", { exact: true })).toHaveValue(today);
    await expect(form.getByRole("radio")).toHaveCount(0);
    await expect(form).toContainText("Prywatne: widzisz je tylko Ty.");
    await fillEvent(form, { title: "Przegląd auta", times: ["09:00", "10:00"] });
    await form.getByLabel("Dzień", { exact: true }).fill(other);
    await form.getByRole("button", { name: "Dodaj wydarzenie" }).click();
    await expect(page).toHaveURL(`/kalendarz?widok=miesiac&panel=${other}`);
    await expect(panel(page).getByRole("link", { name: /Przegląd auta\s*09:00–10:00 · Prywatne/ })).toBeVisible();
    await panel(page).getByRole("link", { name: "Zamknij" }).click();
    await expect(chips(page, other)).toHaveText(["09:00 Przegląd auta"]);
  });

  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Dom z wydarzeniami");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  const householdId = new URL(page.url()).searchParams.get("dom")!;
  const monthUrl = `/kalendarz?dom=${householdId}&widok=miesiac`;
  const todayPanel = `${monthUrl}&panel=${today}`;

  await test.step("Zadanie na dziś, żeby sprawdzić kolejność", async () => {
    await page.goto(todayPanel);
    const quick = panel(page).getByRole("form", { name: "Dodaj zadanie na ten dzień" });
    await quick.getByLabel("Nazwa zadania").fill("Wynieść śmieci");
    await quick.getByRole("button", { name: "Dodaj" }).click();
    await expect(quick.getByRole("status")).toHaveText("Dodano zadanie.");
  });

  await test.step("Wspólne wydarzenie z godziną i miejscem z panelu dnia", async () => {
    await panel(page).getByRole("link", { name: "Dodaj wydarzenie" }).click();
    await expect(page).toHaveURL(`${todayPanel}&wydarzenie=nowe`);
    const form = newEventForm(page);
    await expect(form.getByLabel("Dzień", { exact: true })).toHaveValue(today);
    await expect(form.getByRole("radio", { name: "Wspólne" })).toBeChecked();
    await fillEvent(form, { title: "Dentysta", times: ["14:30", "15:15"], location: "Gabinet przy Kwiatowej" });
    await form.getByRole("button", { name: "Dodaj wydarzenie" }).click();
    await expect(page).toHaveURL(todayPanel);
    await expect(panel(page).getByRole("link", { name: /Dentysta\s*14:30–15:15 · Gabinet przy Kwiatowej$/ })).toBeVisible();
  });

  await test.step("Prywatne wydarzenie na cały dzień", async () => {
    await panel(page).getByRole("link", { name: "Dodaj wydarzenie" }).click();
    const form = newEventForm(page);
    await fillEvent(form, { title: "Urodziny mamy", times: null });
    await expect(form.getByLabel("Od", { exact: true })).toHaveCount(0);
    await form.getByRole("radio", { name: "Prywatne" }).check();
    await form.getByRole("button", { name: "Dodaj wydarzenie" }).click();
    await expect(page).toHaveURL(todayPanel);
  });

  await test.step("Kolejność: z godziną, cały dzień, potem zadania — w panelu, miesiącu i agendzie", async () => {
    const sheet = panel(page);
    await expect(sheet.locator(".cal-group h3")).toHaveText(["Wydarzenia", "Zadania"]);
    await expect(sheet.locator(".cal-entry-title")).toHaveText(["Dentysta", "Urodziny mamy", "Wynieść śmieci"]);
    await expect(sheet.getByRole("link", { name: /Urodziny mamy\s*Prywatne/ })).toBeVisible();
    await sheet.getByRole("link", { name: "Zamknij" }).click();
    await expect(chips(page, today)).toHaveText(["14:30 Dentysta", "Urodziny mamy", "Wynieść śmieci"]);
    await expect(cell(page, today).locator(".cal-chip-lock")).toHaveCount(1);

    await page.goto(`/kalendarz?dom=${householdId}&widok=agenda`);
    const agendaDay = page.locator(`.cal-agenda-day[data-date="${today}"]`);
    await expect(agendaDay.locator(".cal-entry-title")).toHaveText(["Dentysta", "Urodziny mamy", "Wynieść śmieci"]);
    await expect(agendaDay.locator(".cal-entry-meta").first()).toHaveText("14:30–15:15 · Gabinet przy Kwiatowej");
    // The entry opens the event at this same address: the agenda stays behind the panel.
    await agendaDay.getByRole("link", { name: /^Dentysta/ }).click();
    await expect(page).toHaveURL(new RegExp(`widok=agenda&panel=${today}&wydarzenie=[0-9a-f-]{36}$`));
    await expect(panel(page).getByRole("heading", { name: "Dentysta", level: 2 })).toBeVisible();
  });

  await test.step("Edycja: koniec przed początkiem to błąd pola, poprawny czas się zapisuje", async () => {
    const form = editForm(page);
    await expect(form.getByLabel("Od", { exact: true })).toHaveValue("14:30");
    await fillEvent(form, { times: ["16:00", "15:00"] });
    await form.getByRole("button", { name: "Zapisz zmiany" }).click();
    await expect(form.getByLabel("Do (opcjonalnie)")).toHaveAttribute("aria-invalid", "true");
    await expect(form.getByLabel("Do (opcjonalnie)")).toHaveAccessibleDescription("Koniec musi być po początku.");
    await expect(form.getByLabel("Do (opcjonalnie)")).toBeFocused();
    await expect(form.getByLabel("Od", { exact: true })).toHaveValue("16:00");
    await form.getByLabel("Do (opcjonalnie)").fill("17:00");
    await form.getByRole("button", { name: "Zapisz zmiany" }).click();
    await expect(page).toHaveURL(`/kalendarz?dom=${householdId}&widok=agenda&panel=${today}`);
    await expect(panel(page).getByRole("link", { name: /Dentysta\s*16:00–17:00 · Gabinet przy Kwiatowej/ })).toBeVisible();
  });

  const memberContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  try {
    const member = await memberContext.newPage();
    await test.step("Drugi domownik widzi i edytuje wspólne wydarzenie, prywatnych nie widzi", async () => {
      await page.goto(`/gospodarstwo?dom=${householdId}`);
      await page.getByLabel("Adres e-mail domownika").fill(memberEmail);
      await page.getByRole("button", { name: "Wyślij zaproszenie" }).click();
      await expect(page.getByRole("status").getByText("Wysłano zaproszenie.")).toBeVisible();
      const invitation = await mailLink(request, memberEmail, invitationSubject);
      await member.goto(invitation.url);
      await signup(member, "Olek testowy", memberEmail);
      await expect(member).toHaveURL(invitation.url);
      await member.getByRole("button", { name: "Wyślij link potwierdzający" }).click();
      const verification = await mailLink(request, memberEmail, verificationSubject);
      await member.goto(verification.url);
      await member.getByRole("button", { name: "Dołącz do gospodarstwa" }).click();
      await expect(member).not.toHaveURL(/zaproszenie/);

      await member.goto(monthUrl);
      await expect(chips(member, today)).toHaveText(["16:00 Dentysta", "Wynieść śmieci"]);
      await expect(member.locator(".cal-month")).not.toContainText("Urodziny mamy");
      await expect(member.locator(".cal-month")).not.toContainText("Przegląd auta");

      await member.goto(todayPanel);
      await panel(member).getByRole("link", { name: /^Dentysta/ }).click();
      const form = editForm(member);
      await expect(form.getByRole("radio")).toHaveCount(0);
      await expect(form).toContainText("Wspólne: widzą je wszyscy domownicy.");
      await form.getByLabel("Tytuł").fill("Dentysta z Olkiem");
      await form.getByRole("button", { name: "Zapisz zmiany" }).click();
      await expect(member).toHaveURL(todayPanel);
      await expect(panel(member).getByRole("link", { name: /Dentysta z Olkiem\s*16:00–17:00/ })).toBeVisible();
      await expect(panel(member)).not.toContainText("Urodziny mamy");
    });
  } finally {
    await memberContext.close();
  }

  await test.step("Filtr „Wydarzenia” ukrywa wydarzenia", async () => {
    await page.goto(monthUrl);
    await expect(chips(page, today)).toHaveText(["16:00 Dentysta z Olkiem", "Urodziny mamy", "Wynieść śmieci"]);
    await page.locator(".cal-filters:visible > summary").click();
    await page.getByRole("link", { name: "Ukryj: Wydarzenia" }).click();
    await expect(page.getByRole("link", { name: "Pokaż: Wydarzenia" })).toBeVisible();
    await expect(chips(page, today)).toHaveText(["Wynieść śmieci"]);
    await expect(chips(page, other)).toHaveCount(0);
    await page.getByRole("link", { name: "Pokaż: Wydarzenia" }).click();
    await expect(chips(page, today)).toHaveText(["16:00 Dentysta z Olkiem", "Urodziny mamy", "Wynieść śmieci"]);
  });

  await test.step("Usuwanie z potwierdzeniem w panelu", async () => {
    await page.goto(todayPanel);
    await panel(page).getByRole("link", { name: /^Urodziny mamy/ }).click();
    const form = editForm(page);
    await expect(form.getByLabel("Cały dzień")).toBeChecked();
    await expect(form.getByRole("radio", { name: "Prywatne" })).toBeChecked();
    await panel(page).getByText("Usuń wydarzenie").click();
    const confirm = panel(page).getByRole("form", { name: "Potwierdź usunięcie wydarzenia Urodziny mamy" });
    await confirm.getByRole("button", { name: "Anuluj" }).click();
    await expect(confirm).toBeHidden();
    await panel(page).getByText("Usuń wydarzenie").click();
    await confirm.getByRole("button", { name: "Tak, usuń" }).click();
    await expect(panel(page).getByRole("status")).toHaveText("Tego wydarzenia nie ma już w kalendarzu.");
    await expect(page).toHaveURL(todayPanel);
    await expect(panel(page).locator(".cal-entry-title")).toHaveText(["Dentysta z Olkiem", "Wynieść śmieci"]);
    // The router follows the cleaned address: the next action re-renders the plain day, without the note.
    const quick = panel(page).getByRole("form", { name: "Dodaj zadanie na ten dzień" });
    await quick.getByLabel("Nazwa zadania").fill("Kupić kwiaty");
    await quick.getByRole("button", { name: "Dodaj" }).click();
    await expect(quick.getByRole("status")).toHaveText("Dodano zadanie.");
    await expect(page).toHaveURL(todayPanel);
    await expect(panel(page).getByText("Tego wydarzenia nie ma już w kalendarzu.")).toHaveCount(0);
    await expectTitles(panel(page).locator(".cal-entry-title"), ["Dentysta z Olkiem"], ["Kupić kwiaty", "Wynieść śmieci"]);
  });

  await test.step("Bez JavaScriptu: formularz dodaje wydarzenie", async () => {
    const noScript = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() });
    try {
      const plain = await noScript.newPage();
      await plain.setViewportSize({ width: 1280, height: 900 });
      await plain.goto(monthUrl);
      await plain.getByRole("link", { name: "Dodaj wydarzenie" }).click();
      await expect(plain).toHaveURL(`${todayPanel}&wydarzenie=nowe`);
      const form = newEventForm(plain);
      await expect(form).toContainText("Zostaw obie godziny puste, jeśli wydarzenie trwa cały dzień.");
      await fillEvent(form, { title: "Spacer bez JS", times: ["18:00", ""], location: "Park" });
      await form.getByRole("button", { name: "Dodaj wydarzenie" }).click();
      await expect(newEventForm(plain).getByRole("status")).toHaveText("Dodano wydarzenie.");
      await panel(plain).getByRole("link", { name: dayLabel(today) }).click();
      await expect(panel(plain).getByRole("link", { name: /Spacer bez JS\s*18:00 · Park/ })).toBeVisible();
    } finally {
      await noScript.close();
    }
  });

  await test.step("Telefon: agenda z wydarzeniami i formularz bez przewijania w bok", async () => {
    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`/kalendarz?dom=${householdId}`);
      const narrow = page.locator(".cal-auto-narrow");
      await expectTitles(narrow.locator(`.cal-agenda-day[data-date="${today}"] .cal-entry-title`),
        ["Dentysta z Olkiem", "Spacer bez JS"], ["Kupić kwiaty", "Wynieść śmieci"]);
      await noHorizontalScroll(page, width);
      await narrow.getByRole("link", { name: "Dodaj wydarzenie" }).click();
      await expect(newEventForm(page).getByLabel("Tytuł")).toBeFocused();
      await noHorizontalScroll(page, width);
      await panel(page).getByRole("link", { name: "Zamknij" }).click();
      await expect(panel(page)).toHaveCount(0);
    }
  });
});
