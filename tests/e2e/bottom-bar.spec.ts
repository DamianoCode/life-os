import { randomUUID } from "node:crypto";
import { expect, test, type Browser, type Page } from "./test";
import { addButton } from "./add-button";
import { todayInWarsaw } from "../../src/lib/warsaw-date";
import { weekOf } from "../../src/modules/meal-plan/week";
import { openExpenseSheet } from "./expense-sheet";
import { listReadAgain } from "./shopping-list";

/*
 * The phone's bottom bar on every screen: one tap to the most used modules, exactly one bar at a time,
 * and nothing at the end of a page left under it (docs/rozwoj.md, "Dolny pasek na telefonie").
 */

const bar = (page: Page) => page.locator(".shell-tabbar");
const tabs = (page: Page) => page.getByRole("navigation", { name: "Najczęstsze moduły" });
const more = (page: Page) => page.locator(".shell-menu > summary");

async function account(browser: Browser, viewport = { width: 390, height: 844 }) {
  const context = await browser.newContext({ viewport, hasTouch: true });
  const page = await context.newPage();
  await page.goto("/logowanie");
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill("Iga testowa");
  await page.getByLabel("Adres e-mail").fill(`${randomUUID()}@example.test`);
  await page.getByLabel("Hasło").fill(randomUUID());
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
  // Alphabetically first, so falling back to "the first household" would show up as a lost `dom`.
  const homes: string[] = [];
  for (const name of ["Dom pod lasem", "Mieszkanie na Woli"]) {
    await page.goto("/gospodarstwo");
    await page.getByLabel("Nazwa gospodarstwa").fill(name);
    await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
    await expect(page).toHaveURL(/\/\?dom=/);
    homes.push(new URL(page.url()).searchParams.get("dom")!);
  }
  return { context, page, dom: homes[1] };
}

/** Everything placed at the bottom of the window, and where the page's own last content ends after scrolling to the end. */
async function bottomOf(page: Page) {
  // A resized page may still be growing, so scroll until its end stays the end.
  await expect.poll(() => page.evaluate(async () => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    await new Promise((resolve) => setTimeout(resolve, 50));
    return document.documentElement.scrollHeight - window.innerHeight - window.scrollY;
  })).toBeLessThanOrEqual(1);
  return page.evaluate(() => {
    const shown = (element: Element) => element.checkVisibility({ visibilityProperty: true }) && element.getBoundingClientRect().height > 1;
    const pinned = (element: Element) => {
      const { position, bottom } = getComputedStyle(element);
      return position === "fixed" || (position === "sticky" && bottom !== "auto");
    };
    const main = document.querySelector(".page")!;
    const inPinned = (element: Element) => {
      for (let node: Element | null = element; node && node !== main; node = node.parentElement) if (pinned(node)) return true;
      return false;
    };
    const everything = [...document.querySelectorAll("body *")].filter(shown);
    const atBottom = everything.filter(pinned).map((element) => ({ element, box: element.getBoundingClientRect() }))
      .filter(({ box }) => box.top > window.innerHeight / 2);
    return {
      fullWidthBars: atBottom.filter(({ box }) => box.width >= window.innerWidth - 1).map(({ element }) => element.className),
      firstPinned: Math.min(...atBottom.map(({ box }) => box.top)),
      lastContent: Math.max(...[...main.querySelectorAll("*")]
        .filter((element) => shown(element) && !element.children.length && !element.closest(".sr-only") && !inPinned(element))
        .map((element) => element.getBoundingClientRect().bottom)),
      pageWidth: document.documentElement.scrollWidth,
    };
  });
}

test("dolny pasek: jeden dotyk do modułu, zachowany dom, „Więcej” pokazuje resztę; też bez JavaScriptu", async ({ browser, browserName }) => {
  const { context, page, dom } = await account(browser);
  const query = `?dom=${encodeURIComponent(dom)}`;

  await test.step("Przejścia i bieżący moduł", async () => {
    await page.goto(`/${query}`);
    for (const [name, path] of [["Kalendarz", "/kalendarz"], ["Zadania", "/zadania"], ["Zakupy", "/zakupy"], ["Pulpit", "/"]]) {
      await tabs(page).getByRole("link", { name }).click();
      await expect(page).toHaveURL(`${path}${query}`);
      await expect(tabs(page).locator('[aria-current="page"]')).toHaveText(name);
      await expect(more(page)).not.toHaveAttribute("aria-current");
    }
  });

  await test.step("Moduł spoza paska: zaznaczone „Więcej” z nazwą dla czytnika, jedno wejście do panelu", async () => {
    await more(page).click();
    await page.locator(".shell-menu-panel").getByRole("link", { name: "Budżet" }).click();
    await expect(page).toHaveURL(`/budzet${query}`);
    await expect(more(page)).toHaveAttribute("aria-current", "true");
    await expect(more(page)).toContainText("bieżący ekran: Budżet");
    await expect(tabs(page).locator("[aria-current]")).toHaveCount(0);
    await expect(page.locator(".shell-topbar summary")).toHaveCount(0);
    await page.goto(`/konto${query}`);
    await expect(more(page)).toContainText("bieżący ekran: Konto");
  });

  await test.step("Pasek jest ostatni w kolejności fokusu, a jego cele mają co najmniej 48 px", async () => {
    // Safari's Tab key passes over links unless the person turns that on.
    if (browserName !== "webkit") {
      await more(page).focus();
      await page.keyboard.press("Shift+Tab");
      await expect(tabs(page).getByRole("link", { name: "Zakupy" })).toBeFocused();
    }
    expect(await page.evaluate(() => !!(document.querySelector(".shell-main")!
      .compareDocumentPosition(document.querySelector(".shell-tabbar")!) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
    for (const target of await page.locator(".shell-tab").all()) {
      const box = (await target.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(48);
    }
  });

  await test.step("Komputer: bez dolnego paska", async () => {
    await page.setViewportSize({ width: 960, height: 800 });
    await expect(bar(page)).toBeHidden();
    await page.setViewportSize({ width: 959, height: 800 });
    await expect(bar(page)).toBeVisible();
  });

  await test.step("Bez JavaScriptu", async () => {
    const plainContext = await browser.newContext({ javaScriptEnabled: false, storageState: await context.storageState(), viewport: { width: 390, height: 844 } });
    const plain = await plainContext.newPage();
    await plain.goto(`/budzet${query}`);
    // The bar knows the module only with JavaScript; without it each screen keeps its own button.
    await expect(plain.locator(".budget-tabbar-add")).toBeHidden();
    await expect(plain.locator(".month-status .expense-entry > summary")).toBeVisible();
    await plain.getByRole("navigation", { name: "Sekcje budżetu" }).getByRole("link", { name: "Cele" }).click();
    await expect(plain).toHaveURL(/widok=cele/);
    await more(plain).click();
    await plain.locator(".shell-menu-panel").getByRole("link", { name: "Zapasy" }).click();
    await expect(plain).toHaveURL(`/zapasy${query}`);
    await tabs(plain).getByRole("link", { name: "Zadania" }).click();
    await expect(plain).toHaveURL(`/zadania${query}`);
    await expect(plain.locator(".task-add > summary")).toBeVisible();
    await tabs(plain).getByRole("link", { name: "Dodaj cokolwiek" }).click();
    await expect(plain).toHaveURL(/\/dodaj\?dom=/);
    await plain.goto(`/przepisy${query}`);
    await expect(plain.locator(".recipe-add-button")).toBeVisible();
    await plainContext.close();
  });
  await context.close();
});

test("dolny pasek: na każdym ekranie jeden, bez zasłaniania końca treści przy 320, 390 i 768 px", async ({ browser }) => {
  test.slow();
  const { context, page, dom } = await account(browser);
  await page.goto(`/przepisy/nowy?dom=${dom}`);
  await page.getByLabel("Nazwa przepisu").fill("Zupa pomidorowa");
  await page.getByRole("button", { name: "Zapisz przepis" }).click();
  await expect(page).toHaveURL(/\/przepisy\/[0-9a-f-]{36}/);
  const recipe = new URL(page.url()).pathname;
  await page.goto(`/zapasy?dom=${dom}`);
  await page.locator(".pantry-quick-add input:not([type=hidden])").first().fill("ryż 1 kg");
  await page.keyboard.press("Enter");
  await expect(page.locator(".pantry-product")).toHaveCount(1);

  // A task with its own save bar shows that bar instead of the navigation.
  const focused: Record<string, string> = {
    "/zapasy/przeglad": "pantry-review-bar", [`/przeglad?tydzien=${weekOf(todayInWarsaw())}`]: "review-bar", "/przepisy/nowy": "recipe-form-actions", [`${recipe}/edytuj`]: "recipe-form-actions",
  };
  const screens = ["/", "/kalendarz", "/kalendarz/subskrypcja", "/zadania", "/zakupy", "/budzet", "/budzet?widok=wydatki", "/budzet?widok=oplaty", "/budzet?widok=cele",
    "/budzet?widok=plan", "/jadlospis", "/jadlospis/import", "/zapasy", "/przepisy", "/przepisy?widok=z-zapasow", "/przepisy/import", recipe,
    "/gospodarstwo", "/konto", "/dodaj", ...Object.keys(focused)];
  for (const screen of screens) {
    await page.goto(`${screen}${screen.includes("?") ? "&" : "?"}dom=${dom}`);
    await expect(page.locator('meta[name="viewport"]'), screen).toHaveAttribute("content", /viewport-fit=cover/);
    for (const [width, height] of [[320, 568], [390, 844], [768, 1024]]) {
      await page.setViewportSize({ width, height });
      const end = await bottomOf(page);
      const where = `${screen} ${width}px`;
      const expected = focused[screen];
      if (!(expected === "pantry-review-bar" && width === 768)) {
        expect(end.fullWidthBars, where).toEqual([expect.stringContaining(expected ?? "shell-tabbar")]);
      }
      expect(end.lastContent, where).toBeLessThanOrEqual(end.firstPinned);
      expect(end.pageWidth, where).toBeLessThanOrEqual(width);
      if (!expected) for (const label of await page.locator(".shell-tab").all()) {
        expect(await label.evaluate((element) => element.scrollWidth <= element.clientWidth), where).toBe(true);
      }
    }
  }

  await test.step("Powiększony tekst: podpisy dalej mieszczą się przy 320 px", async () => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto(`/zakupy?dom=${dom}`);
    await page.addStyleTag({ content: "html { font-size: 200%; }" });
    for (const label of await page.locator(".shell-tab").all()) {
      const text = label.locator("span:visible").last();
      const [outer, inner] = [(await label.boundingBox())!, (await text.boundingBox())!];
      expect(inner.x).toBeGreaterThanOrEqual(outer.x - .5);
      expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width + .5);
    }
  });
  await context.close();
});

test("dolny pasek: arkusze go zakrywają, a klawiatura ekranowa chowa", async ({ browser }) => {
  const { context, page, dom } = await account(browser);
  const barTakesTap = () => page.evaluate(() => !!document.elementFromPoint(195, window.innerHeight - 25)?.closest(".shell-tabbar"));

  await test.step("Arkusz zadania na Zadaniach", async () => {
    await page.goto(`/zadania?dom=${dom}`);
    expect(await barTakesTap()).toBe(true);
    await addButton(page, "zadanie").click();
    await expect(page.getByLabel("Nazwa zadania")).toBeVisible();
    expect(await barTakesTap()).toBe(false);
    await page.getByRole("button", { name: "Zapisz zadanie" }).click({ trial: true });
    await page.getByRole("button", { name: "Zamknij", exact: true }).click();
    expect(await barTakesTap()).toBe(true);
  });

  await test.step("„Dodaj” w pasku; na ekranie z własnym paskiem zapisu stoi u góry", async () => {
    for (const [path, opener] of [["/", ".shell-tab-add"], ["/przepisy/nowy", ".shell-topbar-add"]]) {
      await page.goto(`${path}?dom=${dom}`);
      await expect(page.locator(".shell-add kbd")).toHaveCount(1);
      await page.locator(opener).click();
      await expect(page.locator("dialog.capture-sheet textarea")).toBeFocused();
      expect(await barTakesTap(), path).toBe(false);
      await page.keyboard.press("Escape");
      await expect(page.locator(opener)).toBeFocused();
    }
    await page.goto(`/zadania?dom=${dom}`);
    await expect(page.locator(".shell-topbar-add")).toBeHidden();
  });

  await test.step("Wydatek w Budżecie, z każdej sekcji", async () => {
    await page.goto(`/budzet?dom=${dom}&widok=cele`);
    const form = await openExpenseSheet(addButton(page, "wydatek"));
    expect(await barTakesTap()).toBe(false);
    await form.getByRole("button", { name: "Zapisz wydatek" }).click({ trial: true });
    await page.keyboard.press("Escape");
    await expect(form).toBeHidden();
    await page.getByRole("navigation", { name: "Sekcje budżetu" }).getByRole("link", { name: "Plan" }).click();
    await page.getByRole("button", { name: "Zapisz plan" }).click({ trial: true });
    await openExpenseSheet(addButton(page, "wydatek"));
    await page.keyboard.press("Escape");
  });

  await test.step("Komunikat o braku zasięgu w Zakupach stoi nad paskiem", async () => {
    await page.goto(`/zakupy?dom=${dom}`);
    await page.waitForLoadState("networkidle");
    await page.locator(".shopping-quick-add input:not([type=hidden])").first().fill("mleko");
    const saved = listReadAgain(page);
    await page.keyboard.press("Enter");
    await saved;
    const row = page.locator(".shopping-row-toggle");
    await expect(row).toHaveCount(1);
    await context.setOffline(true);
    await row.click();
    const line = page.locator(".shopping-sync-line:not([data-empty])");
    await expect(line).toBeVisible();
    const [message, navigation] = [(await line.boundingBox())!, (await bar(page).boundingBox())!];
    expect(message.y + message.height).toBeLessThanOrEqual(navigation.y);
    await context.setOffline(false);
    await expect(line).toHaveCount(0, { timeout: 15_000 });
  });

  await test.step("Przeglądarka, która zmniejsza stronę nad klawiaturą: pasek znika na czas pisania", async () => {
    await page.goto(`/zakupy?dom=${dom}`);
    // The full height is read once the page is hydrated.
    await page.waitForLoadState("networkidle");
    const field = page.locator(".shopping-quick-add input:not([type=hidden])").first();
    await field.focus();
    await expect(bar(page)).toBeVisible();
    await page.setViewportSize({ width: 390, height: 500 });
    await expect(bar(page)).toBeHidden();
    // Android closes the keyboard and leaves the focus in the field: the bar comes back.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(field).toBeFocused();
    await expect(bar(page)).toBeVisible();
  });
  await context.close();
});

test("„Dodaj” w pasku otwiera formularz modułu, a z niego „Dodaj cokolwiek”", async ({ browser }) => {
  const { context, page, dom } = await account(browser);
  const bar = page.locator(".shell-tab-add");
  const capture = page.locator("dialog.capture-sheet");
  const onlyButton = async () => {
    for (const own of [".task-add > summary", ".budget-tabbar-add", ".month-status .expense-entry > summary", ".recipes-header > .recipe-add-button"]) {
      await expect(page.locator(own).filter({ visible: true })).toHaveCount(0);
    }
  };

  await test.step("Zadania: formularz, przejście i powrót fokusu na pasek", async () => {
    await page.goto(`/zadania?dom=${dom}`);
    await expect(bar).toHaveAccessibleName("Dodaj zadanie");
    await onlyButton();
    await bar.click();
    const form = page.getByRole("form", { name: "Dodaj zadanie" });
    await expect(form.getByLabel("Nazwa zadania")).toBeFocused();
    await expect(form.getByRole("radio", { name: "Wspólne" })).toBeChecked();
    await expect(form.getByRole("radio", { name: "Prywatne" })).toBeInViewport();
    await form.getByLabel("Nazwa zadania").fill("Umyć okna");
    await page.keyboard.press("Escape");
    await expect(bar).toBeFocused();
    await bar.click();
    await expect(form.getByLabel("Nazwa zadania")).toHaveValue("Umyć okna");
    await form.getByRole("link", { name: "Dodaj cokolwiek" }).click();
    await expect(form).toBeHidden();
    await expect(capture.locator("textarea")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(bar).toBeFocused();
    await page.getByRole("navigation", { name: "Widok zadań" }).getByRole("link", { name: "Prywatne" }).click();
    await expect(page).toHaveURL(/widok=prywatne/);
    await bar.click();
    await expect(form.getByRole("radio", { name: "Prywatne" })).toBeChecked();
    await page.keyboard.press("Escape");
  });

  await test.step("Budżet: wydatek, szkic i przyszły miesiąc", async () => {
    // Without a reload: the bar takes the next module's form over from the last one.
    await more(page).click();
    await page.locator(".shell-menu-panel").getByRole("link", { name: "Budżet" }).click();
    await expect(bar).toHaveAccessibleName("Dodaj wydatek");
    await onlyButton();
    const form = await openExpenseSheet(addButton(page, "wydatek"));
    await form.getByLabel("Opis wydatku").fill("Paliwo");
    await form.getByRole("link", { name: "Dodaj cokolwiek" }).click();
    await expect(capture.locator("textarea")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(bar).toBeFocused();
    await expect(bar).toHaveAccessibleName("Dodaj wydatek, wróć do szkicu");
    await expect(page.locator(".month-status").getByText("Wróć do szkicu wydatku")).toBeVisible();
    await openExpenseSheet(addButton(page, "wydatek"));
    await expect(form.getByLabel("Opis wydatku")).toHaveValue("Paliwo");
    await page.keyboard.press("Escape");
    await page.locator(".month-nav-step").last().click();
    await expect(page.getByText(/Wydatki i wpłaty dodasz od/)).toBeVisible();
    await expect(bar).toHaveAccessibleName("Dodaj cokolwiek");
    await bar.click();
    await expect(capture.locator("textarea")).toBeFocused();
    await page.keyboard.press("Escape");
  });

  await test.step("Przepisy: nowy przepis; Zakupy: „Dodaj cokolwiek”", async () => {
    await page.goto(`/przepisy?dom=${dom}`);
    await expect(bar).toHaveAccessibleName("Dodaj przepis");
    await onlyButton();
    await bar.click();
    await expect(page).toHaveURL(`/przepisy/nowy?dom=${dom}`);
    await page.getByRole("main").getByRole("link", { name: "Dodaj cokolwiek" }).click();
    await expect(capture.locator("textarea")).toBeFocused();
    await page.goto(`/zakupy?dom=${dom}`);
    await expect(page.locator(".shell-add kbd")).toHaveCount(1);
    await expect(bar).toHaveAccessibleName("Dodaj cokolwiek");
    await bar.click();
    await expect(capture.locator("textarea")).toBeFocused();
  });

  await test.step("Szeroki ekran: przyciski modułów w nagłówkach, bez przejścia w formularzu", async () => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await page.goto(`/zadania?dom=${dom}`);
    await page.locator(".task-add > summary").click();
    await expect(page.getByLabel("Nazwa zadania")).toBeFocused();
    await expect(page.locator(".capture-switch")).toBeHidden();
    await page.keyboard.press("Escape");
    await expect(page.locator(".task-add > summary")).toBeFocused();
  });
  await context.close();
});
