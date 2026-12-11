import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { todayInWarsaw } from "../../src/lib/warsaw-date";

const addDays = (day: string, days: number) => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
const shortWeekdays = ["pn", "wt", "śr", "czw", "pt", "sob", "nd"];
const fullWeekdays = ["poniedziałek", "wtorek", "środa", "czwartek", "piątek", "sobota", "niedziela"];
const weekdayIndex = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;

async function signup(page: Page, name: string, email: string) {
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill(name);
  await page.getByLabel("Adres e-mail").fill(email);
  await page.getByLabel("Hasło").fill(randomUUID());
  await page.getByRole("button", { name: "Utwórz konto" }).click();
}

const panel = (page: Page) => page.getByRole("dialog");
const agendaDay = (page: Page, day: string) => page.locator(`.cal-agenda-day[data-date="${day}"]`);
const agendaTitles = (page: Page, day: string) => agendaDay(page, day).locator(".cal-entry-title");

test("kalendarz: wydarzenie co tydzień — tworzenie, „tylko to”, usuwanie „to i następne”, miesiąc, Pulpit, bez JS i telefon", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const today = todayInWarsaw();
  // The series starts a week ago, so today and the next weeks are always occurrences.
  const start = addDays(today, -7);
  const nextWeek = addDays(today, 7);
  const weekday = weekdayIndex(today);

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/logowanie");
  await signup(page, "Ula testowa", `repeat-${randomUUID()}@example.test`);
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Dom z basenem");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  const householdId = new URL(page.url()).searchParams.get("dom")!;
  // Two agenda windows: from the start (a week ago) and from today (today and next week).
  const startAgenda = `/kalendarz?dom=${householdId}&widok=agenda&dzien=${start}`;
  // Every address names its days, so nothing depends on the server's "today" (a run across midnight stays correct).
  // The calendar leaves `dzien=` out when it equals the server's today, so addresses are matched with it optional.
  const agendaUrl = `/kalendarz?dom=${householdId}&widok=agenda&dzien=${today}`;
  const panelUrl = (day: string) => new RegExp(`/kalendarz\\?dom=${householdId}&widok=agenda(&dzien=${today})?&panel=${day}$`);

  await test.step("Nowe wydarzenie co tydzień: pola powtarzania dopiero po wyborze, podsumowanie po polsku", async () => {
    await page.goto(`/kalendarz?dom=${householdId}&widok=agenda&panel=${start}&wydarzenie=nowe`);
    const form = panel(page).getByRole("form", { name: "Nowe wydarzenie" });
    await form.getByLabel("Tytuł").fill("Basen");
    await form.getByLabel("Od", { exact: true }).fill("09:00");
    await form.getByLabel("Do (opcjonalnie)").fill("10:00");
    await expect(form.getByLabel("Powtarzaj")).toHaveValue("");
    await expect(form.getByRole("group", { name: "Koniec" })).toBeHidden();
    await form.getByLabel("Powtarzaj").selectOption("weekly");
    await expect(form.getByRole("checkbox", { name: fullWeekdays[weekday] })).toBeChecked();
    await expect(form.getByRole("group", { name: "Którego dnia" })).toBeHidden();
    await expect(form.locator(".cal-repeat-summary")).toHaveText(`Co tydzień: ${shortWeekdays[weekday]}`);
    await form.getByRole("spinbutton", { name: /^Co / }).fill("2");
    await expect(form.locator(".cal-repeat-summary")).toHaveText(`Co 2 tygodnie: ${shortWeekdays[weekday]}`);
    await form.getByRole("spinbutton", { name: /^Co / }).fill("1");
    await form.getByRole("button", { name: "Dodaj wydarzenie" }).click();
    await expect(page).toHaveURL(`/kalendarz?dom=${householdId}&widok=agenda&panel=${start}`);
    await expect(panel(page).getByRole("link", { name: /Basen \(powtarza się\)\s*09:00–10:00/ })).toBeVisible();
  });

  await test.step("Agenda i miesiąc pokazują wystąpienia ze znacznikiem powtarzania", async () => {
    await page.goto(startAgenda);
    await expect(agendaTitles(page, start)).toHaveText(["Basen (powtarza się)"]);
    await page.goto(agendaUrl);
    for (const day of [today, nextWeek]) await expect(agendaTitles(page, day)).toHaveText(["Basen (powtarza się)"]);
    await expect(agendaDay(page, addDays(today, 1))).toHaveCount(0);
    await page.goto(`/kalendarz?dom=${householdId}&widok=miesiac&miesiac=${today.slice(0, 7)}`);
    const cell = page.locator(`.cal-cell[data-date="${today}"]`);
    await expect(cell.locator(".cal-chip-text")).toHaveText(["09:00 Basen"]);
    await expect(cell.locator(".cal-chip-repeat")).toHaveCount(1);
  });

  await test.step("Pulpit: karta „Najbliższe 7 dni” pokazuje jedno wystąpienie z tygodnia", async () => {
    await page.goto(`/?dom=${householdId}`);
    const main = page.getByRole("main");
    await main.getByText("Dostosuj", { exact: true }).click();
    const editor = page.getByRole("form", { name: "Dostosuj Pulpit" });
    await editor.getByRole("checkbox", { name: "Najbliższe 7 dni" }).check();
    await editor.getByRole("button", { name: "Zapisz układ" }).click();
    await expect(editor.getByRole("status")).toHaveText("Zapisano układ Pulpitu.");
    await editor.getByRole("button", { name: "Zamknij" }).click();
    const widget = page.getByRole("region", { name: "Najbliższe 7 dni" });
    // The card counts from the server's today: one weekly occurrence falls into any seven days.
    await expect(widget.locator(".cal-entry-title")).toHaveText(["Basen (powtarza się)"]);
    await expect(widget.getByRole("link", { name: /^Basen/ }))
      .toHaveAttribute("href", new RegExp(`panel=(${today}|${nextWeek})&wydarzenie=[0-9a-f-]{36}&wystapienie=(${today}|${nextWeek})$`));
  });

  await test.step("Edycja „Tylko to wydarzenie”: zmienia dzisiejsze, następne zostaje", async () => {
    await page.goto(agendaUrl);
    await agendaDay(page, today).getByRole("link", { name: /^Basen/ }).click();
    await expect(page).toHaveURL(new RegExp(`panel=${today}&wydarzenie=[0-9a-f-]{36}&wystapienie=${today}$`));
    await expect(panel(page).locator(".cal-repeat-line")).toContainText(`Co tydzień: ${shortWeekdays[weekday]}`);
    const form = panel(page).getByRole("form", { name: "Edytuj wydarzenie" });
    await expect(form.getByRole("radio", { name: "Tylko to wydarzenie" })).toBeChecked();
    await form.getByLabel("Tytuł").fill("Basen z trenerem");
    await form.getByRole("button", { name: "Zapisz zmiany" }).click();
    await expect(page).toHaveURL(new RegExp(`panel=${today}$`));
    await page.goto(agendaUrl);
    await expect(agendaTitles(page, today)).toHaveText(["Basen z trenerem (powtarza się)"]);
    await expect(agendaTitles(page, nextWeek)).toHaveText(["Basen (powtarza się)"]);
    await agendaDay(page, today).getByRole("link", { name: /^Basen z trenerem/ }).click();
    await expect(panel(page).getByText("Zmienione tylko to wydarzenie")).toBeVisible();
  });

  await test.step("Usunięcie „To i następne” od przyszłego tygodnia", async () => {
    await page.goto(agendaUrl);
    await agendaDay(page, nextWeek).getByRole("link", { name: /^Basen/ }).click();
    await panel(page).getByText("Usuń wydarzenie").click();
    const confirm = panel(page).getByRole("form", { name: "Potwierdź usunięcie wydarzenia Basen" });
    await expect(confirm.getByRole("radio", { name: "Tylko to wydarzenie" })).toBeChecked();
    // Escape closes the choice and gives focus back to "Usuń wydarzenie"; the panel stays open.
    await confirm.getByRole("radio", { name: "Tylko to wydarzenie" }).focus();
    await page.keyboard.press("Escape");
    await expect(confirm).toBeHidden();
    await expect(panel(page).getByText("Usuń wydarzenie")).toBeFocused();
    await panel(page).getByText("Usuń wydarzenie").click();
    await confirm.getByRole("radio", { name: "To i następne" }).check();
    await confirm.getByRole("button", { name: "Tak, usuń" }).click();
    await expect(panel(page).getByRole("status")).toHaveText("Tego wydarzenia nie ma już w kalendarzu.");
    await page.goto(startAgenda);
    await expect(agendaTitles(page, start)).toHaveText(["Basen (powtarza się)"]);
    await page.goto(agendaUrl);
    await expect(agendaTitles(page, today)).toHaveText(["Basen z trenerem (powtarza się)"]);
    await expect(agendaDay(page, nextWeek)).toHaveCount(0);
    await page.goto(`/kalendarz?dom=${householdId}&widok=agenda&dzien=${nextWeek}`);
    await expect(page.locator(".cal-agenda-day")).toHaveCount(0);
  });

  await test.step("Bez JavaScriptu: codziennie, 3 razy", async () => {
    const noScript = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() });
    try {
      const plain = await noScript.newPage();
      await plain.setViewportSize({ width: 1280, height: 900 });
      await plain.goto(`/kalendarz?dom=${householdId}&widok=agenda&panel=${today}&wydarzenie=nowe`);
      const form = panel(plain).getByRole("form", { name: "Nowe wydarzenie" });
      await expect(form.getByRole("group", { name: "Koniec" })).toBeHidden();
      await form.getByLabel("Tytuł").fill("Leki");
      await form.getByLabel("Powtarzaj").selectOption("daily");
      // CSS shows the details for the chosen frequency, also without JavaScript.
      await expect(form.getByRole("group", { name: "Koniec" })).toBeVisible();
      await expect(form.getByRole("group", { name: "W dni tygodnia" })).toBeHidden();
      await form.getByRole("radio", { name: "Po" }).check();
      await form.getByLabel("Liczba powtórzeń").fill("3");
      await form.getByRole("button", { name: "Dodaj wydarzenie" }).click();
      await expect(panel(plain).getByRole("form", { name: "Nowe wydarzenie" }).getByRole("status")).toHaveText("Dodano wydarzenie.");
      await plain.goto(agendaUrl);
      for (const day of [today, addDays(today, 1), addDays(today, 2)]) {
        await expect(agendaDay(plain, day).getByRole("link", { name: /^Leki \(powtarza się\)/ })).toBeVisible();
      }
      await expect(agendaDay(plain, addDays(today, 3)).getByText("Leki")).toHaveCount(0);

      // "To i następne" without JavaScript: the save lands on the saved day's panel.
      await agendaDay(plain, addDays(today, 2)).getByRole("link", { name: /^Leki/ }).click();
      const edit = panel(plain).getByRole("form", { name: "Edytuj wydarzenie" });
      await edit.getByLabel("Tytuł").fill("Leki na noc");
      await edit.getByRole("radio", { name: "To i następne" }).check();
      await edit.getByRole("button", { name: "Zapisz zmiany" }).click();
      await expect(plain).toHaveURL(panelUrl(addDays(today, 2)));
      await expect(panel(plain).getByRole("link", { name: /^Leki na noc \(powtarza się\)/ })).toBeVisible();

      // Two steps without JavaScript: the refused save keeps what was typed, the confirmation saves exactly that.
      await plain.goto(`/kalendarz?dom=${householdId}&widok=agenda&dzien=${today}&panel=${today}&wydarzenie=nowe`);
      const joga = panel(plain).getByRole("form", { name: "Nowe wydarzenie" });
      await joga.getByLabel("Tytuł").fill("Joga");
      await joga.getByLabel("Powtarzaj").selectOption("weekly");
      await joga.getByRole("button", { name: "Dodaj wydarzenie" }).click();
      await expect(panel(plain).getByRole("form", { name: "Nowe wydarzenie" }).getByRole("status")).toHaveText("Dodano wydarzenie.");
      await plain.goto(agendaUrl);
      await agendaDay(plain, nextWeek).getByRole("link", { name: /^Joga/ }).click();
      await panel(plain).getByText("Usuń wydarzenie").click();
      await panel(plain).getByRole("button", { name: "Tak, usuń" }).click();
      await expect(panel(plain).getByRole("status")).toHaveText("Tego wydarzenia nie ma już w kalendarzu.");
      await plain.goto(agendaUrl);
      await agendaDay(plain, today).getByRole("link", { name: /^Joga/ }).click();
      let series = panel(plain).getByRole("form", { name: "Edytuj wydarzenie" });
      await series.getByLabel("Tytuł").fill("Joga co dwa tygodnie");
      await series.getByRole("spinbutton", { name: /^Co / }).fill("2");
      await series.getByRole("radio", { name: "Wszystkie wydarzenia" }).check();
      await series.getByRole("button", { name: "Zapisz zmiany" }).click();
      series = panel(plain).getByRole("form", { name: "Edytuj wydarzenie" });
      await expect(series.getByRole("alert")).toContainText("Ta zmiana przywróci 1 usuniętą datę z tej serii");
      await expect(series.getByLabel("Tytuł")).toHaveValue("Joga co dwa tygodnie");
      await expect(series.getByRole("spinbutton", { name: /^Co / })).toHaveValue("2");
      await expect(series.getByRole("radio", { name: "Wszystkie wydarzenia" })).toBeChecked();
      await series.getByRole("checkbox", { name: "Tak, zapisz mimo to" }).check();
      await series.getByRole("button", { name: "Zapisz zmiany" }).click();
      await expect(plain).toHaveURL(panelUrl(today));
      await expect(panel(plain).getByRole("link", { name: /^Joga co dwa tygodnie \(powtarza się\)/ })).toBeVisible();
      await plain.goto(agendaUrl);
      await expect(agendaDay(plain, nextWeek).getByText(/Joga/)).toHaveCount(0);
      await plain.goto(`/kalendarz?dom=${householdId}&widok=agenda&dzien=${nextWeek}`);
      await expect(agendaDay(plain, addDays(today, 14)).getByRole("link", { name: /^Joga co dwa tygodnie/ })).toBeVisible();
    } finally {
      await noScript.close();
    }
  });

  await test.step("„To i następne” z JavaScriptem: od jutra nowa seria, panel zapisanego dnia", async () => {
    const tomorrow = addDays(today, 1);
    await page.goto(agendaUrl);
    await agendaDay(page, tomorrow).getByRole("link", { name: /^Leki/ }).click();
    const form = panel(page).getByRole("form", { name: "Edytuj wydarzenie" });
    await form.getByLabel("Tytuł").fill("Leki po posiłku");
    await form.getByRole("radio", { name: "To i następne" }).check();
    await form.getByRole("button", { name: "Zapisz zmiany" }).click();
    await expect(page).toHaveURL(panelUrl(tomorrow));
    await expect(panel(page).getByRole("link", { name: /^Leki po posiłku \(powtarza się\)/ })).toBeVisible();
    await expect(panel(page).getByText("Tego wydarzenia nie ma już w kalendarzu.")).toHaveCount(0);
    await page.goto(agendaUrl);
    await expect(agendaDay(page, today).getByRole("link", { name: /^Leki \(powtarza się\)/ })).toBeVisible();
    // The changed third day of the old series came over to the new one.
    for (const [day, title] of [[tomorrow, "Leki po posiłku"], [addDays(today, 2), "Leki na noc"]]) {
      await expect(agendaDay(page, day).getByRole("link", { name: new RegExp(`^${title} \\(powtarza się\\)`) })).toBeVisible();
    }
  });

  await test.step("„Wszystkie wydarzenia” ze zmianą powtarzania pyta przed usunięciem zmienionego wystąpienia", async () => {
    await page.goto(`/kalendarz?dom=${householdId}&widok=agenda&dzien=${start}&panel=${start}`);
    await panel(page).getByRole("link", { name: /^Basen/ }).click();
    const form = panel(page).getByRole("form", { name: "Edytuj wydarzenie" });
    await expect(form).toContainText("W tej serii jest 1 zmienione albo usunięte wydarzenie.");
    await form.getByRole("spinbutton", { name: /^Co / }).fill("2");
    await expect(form.getByRole("radio", { name: "Tylko to wydarzenie" })).toBeDisabled();
    await form.getByRole("radio", { name: "Wszystkie wydarzenia" }).check();
    await form.getByRole("button", { name: "Zapisz zmiany" }).click();
    await expect(form.getByRole("alert")).toContainText("Ta zmiana cofnie zmiany 1 pojedynczego wydarzenia z tej serii");
    await form.getByRole("checkbox", { name: "Tak, zapisz mimo to" }).check();
    await form.getByRole("button", { name: "Zapisz zmiany" }).click();
    await expect(page).toHaveURL(`/kalendarz?dom=${householdId}&widok=agenda&dzien=${start}&panel=${start}`);
    await expect(panel(page).getByRole("link", { name: /^Basen \(powtarza się\)/ })).toBeVisible();
    await page.goto(startAgenda);
    await expect(agendaTitles(page, today)).not.toContainText(["Basen z trenerem (powtarza się)"]);
    await expect(agendaDay(page, today).getByText(/Basen/)).toHaveCount(0);
  });

  await test.step("Telefon: formularz z powtarzaniem bez przewijania w bok", async () => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto(`/kalendarz?dom=${householdId}&widok=agenda&panel=${start}`);
    await panel(page).getByRole("link", { name: /^Basen/ }).click();
    const form = panel(page).getByRole("form", { name: "Edytuj wydarzenie" });
    await expect(form.getByRole("group", { name: "W dni tygodnia" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await form.getByLabel("Powtarzaj").selectOption("monthly");
    await expect(form.getByRole("group", { name: "Którego dnia" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    // A changed rule cannot be saved for one occurrence.
    await expect(form.getByRole("radio", { name: "Tylko to wydarzenie" })).toBeDisabled();
    await expect(form.getByRole("radio", { name: "To i następne" })).toBeChecked();
  });
});
