import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "./test";
import { mailLink } from "./mailpit";
import { fillSignupEmail, invitationPage } from "./signup";

const invitationSubject = "Life OS — zaproszenie do gospodarstwa";
// A fixed week far from today, so the test does not depend on the date it runs: 4–10 March 2030.
const week = "2030-W10";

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

async function createRecipe(page: Page, householdId: string, title: string, servings: number, ingredients: string) {
  await page.goto(`/przepisy/nowy?dom=${householdId}`);
  const form = page.getByRole("form", { name: "Nowy przepis" });
  await form.getByLabel("Nazwa przepisu").fill(title);
  await form.getByLabel("Porcje").fill(String(servings));
  await form.getByLabel("Lista składników").fill(ingredients);
  await form.getByRole("button", { name: "Rozpoznaj i dodaj" }).click();
  await form.getByLabel("Przygotowanie").fill("Ugotuj.");
  await form.getByRole("button", { name: "Zapisz przepis" }).click();
  await expect(page).toHaveURL(/\/przepisy\/[0-9a-f-]{36}/);
}

const cell = (page: Page, name: string) => page.getByRole("group", { name, exact: true });
const titles = (page: Page, name: string) => cell(page, name).locator(".plan-entry-title");
const sheet = (page: Page) => page.getByRole("dialog");
/** Changes show at once; before reloading, wait until the server has them. */
const saved = (page: Page) => expect(page.getByRole("group", { name: "Tydzień" })).not.toHaveAttribute("aria-busy", "true");

/** Mouse steps the way dnd-kit sees a real drag: press, pass the activation distance, glide, wait for the cell, drop. */
async function drag(page: Page, source: Locator, target: Locator, where: "top" | "bottom" | "center", over: Locator) {
  const from = (await source.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2 + 12, { steps: 4 });
  const to = (await target.boundingBox())!;
  const y = where === "top" ? to.y + 4 : where === "bottom" ? to.y + to.height - 4 : to.y + to.height / 2;
  await page.mouse.move(to.x + to.width / 2, y, { steps: 20 });
  await expect(over).toHaveAttribute("data-over", "true");
  // Inside one cell that is true from the start, so wait for the place itself.
  if (where === "top") await expect(over.locator(".plan-entries > li").first()).toHaveClass("plan-drop-marker");
  await page.mouse.up();
}

test("jadłospis: dodawanie z arkusza i przeciąganiem, przenoszenie, kolejność, porcje, notatka, usuwanie i drugi domownik", async ({ page, browser, request }) => {
  test.setTimeout(150_000);
  const ownerEmail = `meal-plan-${randomUUID()}@example.test`;
  const memberEmail = `meal-plan-member-${randomUUID()}@example.test`;

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/logowanie");
  await signup(page, "Iga testowa", ownerEmail);
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();

  await test.step("Bez gospodarstwa jadłospis tylko zaprasza do jego utworzenia", async () => {
    const nav = page.locator(".shell-sidebar").getByRole("navigation", { name: "Moduły" });
    await expect(nav.getByRole("link")).toHaveText(["Pulpit", "Kalendarz", "Zadania", "Budżet", "Jadłospis", "Zakupy", "Zapasy", "Przepisy"]);
    await nav.getByRole("link", { name: "Jadłospis" }).click();
    await expect(page).toHaveURL("/jadlospis");
    await expect(page.getByRole("heading", { name: "Jadłospis jest wspólny dla gospodarstwa" })).toBeVisible();
    await expect(page.getByRole("main").getByRole("link", { name: "Utwórz gospodarstwo" })).toHaveAttribute("href", "/gospodarstwo");
    await expect(page.getByRole("button", { name: "Dodaj danie" })).toHaveCount(0);
  });

  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Kuchnia z planem");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  const householdId = new URL(page.url()).searchParams.get("dom")!;
  const planUrl = `/jadlospis?dom=${householdId}&tydzien=${week}`;

  await createRecipe(page, householdId, "Zupa pomidorowa", 4, "1 l bulionu\n500 g pomidorów");
  await createRecipe(page, householdId, "Placki ziemniaczane", 3, "1 kg ziemniaków\n2 jajka");

  await test.step("Telefon: danie z arkusza „Dodaj danie” → „Dodaj do…”", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(planUrl);
    await expect(page.getByRole("heading", { name: "Jadłospis", level: 1 })).toBeVisible();
    await expect(page.locator(".plan-week-label")).toHaveText("4–10 marca 2030");
    await expect(page.locator(".plan-cell-add:visible")).toHaveCount(0);
    await expect(page.locator(".plan-day-add:visible")).toHaveCount(7);
    await page.getByRole("button", { name: "Dodaj danie: Poniedziałek, 4 marca" }).click();
    await expect(sheet(page).getByRole("heading", { name: "Dodaj danie" })).toBeVisible();
    await sheet(page).getByRole("button", { name: /Zupa pomidorowa/ }).click();
    await expect(sheet(page).getByRole("heading", { name: "Dodaj do…" })).toBeVisible();
    await expect(sheet(page).getByRole("radio", { name: "Poniedziałek, 4 marca" })).toBeChecked();
    await sheet(page).getByRole("radio", { name: "Obiad" }).check();
    await expect(sheet(page).getByLabel("Porcje", { exact: true })).toHaveText("4 porcje");
    await noHorizontalScroll(page, 390);
    await sheet(page).getByRole("button", { name: "Dodaj do jadłospisu" }).click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(titles(page, "Poniedziałek, obiad")).toHaveText(["Zupa pomidorowa"]);
    await expect(cell(page, "Poniedziałek, obiad")).toContainText("4 porcje");
    // Focus lands on the new dish once the server has named it.
    await expect(page.getByRole("button", { name: "Opcje: Zupa pomidorowa" })).toBeFocused();
    await noHorizontalScroll(page, 390);
    await saved(page);
    await page.reload();
    await expect(titles(page, "Poniedziałek, obiad")).toHaveText(["Zupa pomidorowa"]);
  });

  await test.step("Desktop: przeciąganie przepisu na dzień i zmiana kolejności w komórce", async () => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const panel = page.getByRole("complementary", { name: "Przepisy" });
    // At this width the days have the whole row; the recipes open over them and step aside while a dish is dragged.
    await expect(panel).toBeHidden();
    const open = page.getByRole("button", { name: "Przepisy", exact: true });
    await open.click();
    await expect(open).toHaveAttribute("aria-expanded", "true");
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("button", { name: "Zwiń przepisy" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(open).toBeFocused();
    await open.click();
    const placki = panel.getByRole("button", { name: "Przeciągnij przepis: Placki ziemniaczane" });
    const monday = cell(page, "Poniedziałek, obiad");
    await drag(page, placki, monday, "bottom", monday);
    await expect(titles(page, "Poniedziałek, obiad")).toHaveText(["Zupa pomidorowa", "Placki ziemniaczane"]);
    await expect(monday.locator(".plan-entry").nth(1)).toContainText("3 porcje");
    await panel.getByRole("button", { name: "Zwiń przepisy" }).click();

    // Drop "Placki" on the top half of "Zupa": it goes first.
    const pancakes = monday.locator(".plan-entry").filter({ hasText: "Placki ziemniaczane" });
    const soup = monday.locator(".plan-entry").filter({ hasText: "Zupa pomidorowa" });
    await expect(pancakes).not.toHaveAttribute("data-pending");
    await drag(page, pancakes.locator(".plan-entry-meta"), soup, "top", monday);
    await expect(titles(page, "Poniedziałek, obiad")).toHaveText(["Placki ziemniaczane", "Zupa pomidorowa"]);
    await saved(page);
    await page.reload();
    await expect(titles(page, "Poniedziałek, obiad")).toHaveText(["Placki ziemniaczane", "Zupa pomidorowa"]);

    // The same without dragging: "Niżej" in the dish's menu.
    await page.getByRole("button", { name: "Opcje: Placki ziemniaczane" }).click();
    await sheet(page).getByRole("button", { name: "Niżej" }).click();
    await expect(sheet(page).getByRole("status")).toHaveText("Przesunięto niżej: pozycja 2 z 2.");
    await expect(sheet(page).getByRole("button", { name: "Niżej" })).toBeDisabled();
    await sheet(page).getByRole("button", { name: "Zamknij" }).click();
    await expect(titles(page, "Poniedziałek, obiad")).toHaveText(["Zupa pomidorowa", "Placki ziemniaczane"]);

    // Keyboard drag: the handle appears on focus, arrows jump from cell to cell, focus stays on the moved dish.
    const handle = page.getByRole("button", { name: "Przeciągnij: Zupa pomidorowa" });
    await handle.focus();
    await page.keyboard.press("Space");
    await expect(handle).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("ArrowRight");
    await expect(cell(page, "Wtorek, obiad")).toHaveAttribute("data-over", "true");
    await page.keyboard.press("Space");
    await expect(titles(page, "Wtorek, obiad")).toHaveText(["Zupa pomidorowa"]);
    await expect(handle).toBeFocused();
    // Quick keys: an arrow right after the pick-up still counts (dnd-kit itself only listens from the next task).
    await page.keyboard.press("Space");
    await page.keyboard.press("ArrowLeft");
    await expect(cell(page, "Poniedziałek, obiad")).toHaveAttribute("data-over", "true");
    await page.keyboard.press("Space");
    await expect(titles(page, "Poniedziałek, obiad")).toHaveText(["Placki ziemniaczane", "Zupa pomidorowa"]);
    await saved(page);
    await page.reload();
    await expect(titles(page, "Poniedziałek, obiad")).toHaveText(["Placki ziemniaczane", "Zupa pomidorowa"]);
  });

  await test.step("Przeniesienie na środę, kolację (bez przeciągania)", async () => {
    await page.getByRole("button", { name: "Opcje: Placki ziemniaczane" }).click();
    await sheet(page).getByRole("button", { name: "Przenieś…" }).click();
    await sheet(page).getByRole("radio", { name: "Środa, 6 marca" }).check();
    await sheet(page).getByRole("radio", { name: "Kolacja" }).check();
    await sheet(page).getByRole("button", { name: "Przenieś: środa, kolacja" }).click();
    await expect(titles(page, "Środa, kolacja")).toHaveText(["Placki ziemniaczane"]);
    await expect(titles(page, "Poniedziałek, obiad")).toHaveText(["Zupa pomidorowa"]);
    await expect(page.getByRole("button", { name: "Opcje: Placki ziemniaczane" })).toBeFocused();
  });

  await test.step("Porcje i notatka", async () => {
    await page.getByRole("button", { name: "Opcje: Zupa pomidorowa" }).click();
    await sheet(page).getByRole("button", { name: /Porcje/ }).click();
    await sheet(page).getByRole("button", { name: "Więcej porcji" }).click();
    await sheet(page).getByRole("button", { name: "Więcej porcji" }).click();
    await sheet(page).getByRole("button", { name: "Zapisz porcje" }).click();
    await expect(cell(page, "Poniedziałek, obiad")).toContainText("6 porcji");

    await page.getByRole("button", { name: "Opcje: Zupa pomidorowa" }).click();
    await sheet(page).getByRole("button", { name: /Notatka/ }).click();
    await sheet(page).getByLabel("Notatka").fill("bez cebuli, z makaronem");
    await sheet(page).getByRole("button", { name: "Zapisz notatkę" }).click();
    await expect(cell(page, "Poniedziałek, obiad")).toContainText("bez cebuli, z makaronem");
    await saved(page);
    await page.reload();
    await expect(cell(page, "Poniedziałek, obiad")).toContainText("6 porcji");
    await expect(cell(page, "Poniedziałek, obiad")).toContainText("bez cebuli, z makaronem");
    await expect(cell(page, "Poniedziałek, obiad").getByRole("link", { name: "Zupa pomidorowa" })).toHaveAttribute("href", /\/przepisy\//);
  });

  await test.step("Danie bez przepisu i usuwanie z potwierdzeniem", async () => {
    await page.getByRole("button", { name: "Dodaj danie" }).click();
    await sheet(page).getByRole("button", { name: /Bez przepisu/ }).click();
    await sheet(page).getByLabel("Nazwa dania").fill("Pizza na mieście");
    await sheet(page).getByRole("radio", { name: "Piątek, 8 marca" }).check();
    await sheet(page).getByRole("radio", { name: "Kolacja" }).check();
    await sheet(page).getByRole("button", { name: "Dodaj do jadłospisu" }).click();
    await expect(titles(page, "Piątek, kolacja")).toHaveText(["Pizza na mieście"]);
    await expect(cell(page, "Piątek, kolacja").getByRole("link")).toHaveCount(0);
    await expect(cell(page, "Piątek, kolacja")).toContainText("2 porcje");

    await page.getByRole("button", { name: "Opcje: Pizza na mieście" }).click();
    await expect(sheet(page).getByRole("link", { name: "Otwórz przepis" })).toHaveCount(0);
    await sheet(page).getByRole("button", { name: "Usuń" }).click();
    await expect(sheet(page)).toContainText("Usunąć „Pizza na mieście” z jadłospisu?");
    await sheet(page).getByRole("button", { name: "Anuluj" }).click();
    await sheet(page).getByRole("button", { name: "Usuń" }).click();
    await sheet(page).getByRole("button", { name: "Tak, usuń" }).click();
    await expect(titles(page, "Piątek, kolacja")).toHaveCount(0);
    await saved(page);
    await page.reload();
    await expect(titles(page, "Piątek, kolacja")).toHaveCount(0);
  });

  await test.step("Nawigacja tygodni zostawia dania w ich dniach", async () => {
    await page.getByRole("link", { name: "Następny tydzień: 11–17 marca 2030" }).click();
    await expect(page).toHaveURL(`/jadlospis?dom=${householdId}&tydzien=2030-W11`);
    await expect(page.locator(".plan-week-label")).toHaveText("11–17 marca 2030");
    await expect(page.locator(".plan-entry")).toHaveCount(0);
    await page.getByRole("link", { name: "Poprzedni tydzień: 4–10 marca 2030" }).click();
    await expect(titles(page, "Poniedziałek, obiad")).toHaveText(["Zupa pomidorowa"]);
    await expect(titles(page, "Środa, kolacja")).toHaveText(["Placki ziemniaczane"]);
    await page.getByRole("link", { name: "Ten tydzień" }).click();
    await expect(page).toHaveURL(`/jadlospis?dom=${householdId}`);
    await expect(page.locator(".plan-day[data-today]")).toHaveCount(1);
    await expect(page.locator(".plan-day[data-today]")).toContainText("dziś");
  });

  const memberContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const member = await memberContext.newPage();
    await test.step("Drugi domownik widzi ten sam plan", async () => {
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

      await member.goto(planUrl);
      await expect(titles(member, "Poniedziałek, obiad")).toHaveText(["Zupa pomidorowa"]);
      await expect(cell(member, "Poniedziałek, obiad")).toContainText("bez cebuli, z makaronem");
      await expect(titles(member, "Środa, kolacja")).toHaveText(["Placki ziemniaczane"]);
      await noHorizontalScroll(member, 390);
      await member.setViewportSize({ width: 360, height: 780 });
      await noHorizontalScroll(member, 360);
      await member.getByRole("button", { name: /^Dodaj danie:/ }).first().click();
      await sheet(member).getByRole("button", { name: /Placki ziemniaczane/ }).click();
      await noHorizontalScroll(member, 360);
      await sheet(member).getByRole("button", { name: "Zamknij" }).click();
      await member.getByRole("button", { name: "Opcje: Zupa pomidorowa" }).click();
      await expect(sheet(member).getByRole("link", { name: "Otwórz przepis" })).toHaveAttribute("href", /\/przepisy\//);
      await noHorizontalScroll(member, 360);
      await sheet(member).getByRole("button", { name: "Zamknij" }).click();
    });

    await test.step("Zmiana dania usuniętego przez domownika wraca z komunikatem", async () => {
      // 1024px beside the sidebar: the grid without the recipe panel.
      await page.setViewportSize({ width: 1024, height: 800 });
      await page.goto(planUrl);
      await expect(page.getByRole("complementary", { name: "Przepisy" })).toBeHidden();
      const monday = (await cell(page, "Poniedziałek, obiad").boundingBox())!;
      const tuesday = (await cell(page, "Wtorek, obiad").boundingBox())!;
      expect(Math.abs(monday.y - tuesday.y)).toBeLessThan(1);
      expect(tuesday.x).toBeGreaterThan(monday.x);
      await noHorizontalScroll(page, 1024);

      await member.getByRole("button", { name: "Opcje: Placki ziemniaczane" }).click();
      await sheet(member).getByRole("button", { name: "Usuń" }).click();
      await sheet(member).getByRole("button", { name: "Tak, usuń" }).click();
      await saved(member);

      await page.getByRole("button", { name: "Opcje: Placki ziemniaczane" }).click();
      await sheet(page).getByRole("button", { name: "Przenieś…" }).click();
      await sheet(page).getByRole("radio", { name: "Czwartek, 7 marca" }).check();
      await sheet(page).getByRole("radio", { name: "Obiad" }).check();
      await sheet(page).getByRole("button", { name: "Przenieś: czwartek, obiad" }).click();
      await expect(page.locator(".plan-error")).toHaveText("Ten wpis jest już niedostępny. Zmiana nie została zapisana.");
      await expect(titles(page, "Czwartek, obiad")).toHaveCount(0);
      await page.reload();
      await expect(titles(page, "Środa, kolacja")).toHaveCount(0);
    });
  } finally {
    await memberContext.close();
  }
});
