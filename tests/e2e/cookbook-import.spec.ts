import { randomUUID } from "node:crypto";
import { chromium, expect, test, type Browser, type Page, type Request } from "./test";

// The cookbook import screen in a real browser with PDF.js (worker from the production build), against the
// fake provider (tests/e2e/receipt-provider.mjs: one recipe per "PRZEPIS: …" line). The PDFs are made up and
// printed by Chromium in the test (`page.pdf()`), so they have a text layer; the "scan" is drawn on a canvas.
// COOKBOOK_SHOTS=<folder> also saves screenshots (390 and 1280 px) for review.

const shots = process.env.COOKBOOK_SHOTS;
const bookTitle = "Kuchnia próbna e2e";
const fragmentPath = "/przepisy/import/fragment";

async function signUpWithHousehold(page: Page) {
  await page.goto("/logowanie");
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill("Iga testowa");
  await page.getByLabel("Adres e-mail").fill(`cookbook-import-${randomUUID()}@example.test`);
  await page.getByLabel("Hasło").fill(randomUUID());
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Mieszkanie testowe");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  return new URL(page.url()).searchParams.get("dom") ?? "";
}

const section = (lines: string[]) => `<section style="break-after: page">${lines.map((line) => `<p>${line}</p>`).join("")}</section>`;

/**
 * Eight pages: chunked as pages 1–6 and (the end of 6 +) 7–8. "Kompot testowy" stands at the end of page 6,
 * so both fragments return it (the overlap) and the preview must show it once.
 */
const bookHtml = `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>${bookTitle}</title></head>
<body style="font: 10pt/1.4 sans-serif">
${section([bookTitle, "Wymyślona książka do testów importu."])}
${section(["PRZEPIS: Zupa z rzepy próbnej", "PORCJE: 4", "10 dag masła = masło", "2 ząbki czosnku", "KROK: Gotuj rzepę z masłem.", "KROK: Dodaj czosnek."])}
${section(["Notatki o zupach i sosach na każdy dzień."])}
${section(["PRZEPIS: Placki testowe", "PORCJE: 2", "3 jajka = jajko", "1 kg ziemniaków = ziemniaki", "KROK: Smaż na złoto."])}
${section(["Kilka słów o smażeniu na patelni."])}
${section(["Rozdział o napojach domowych.", "PRZEPIS: Kompot testowy", "1 l wody = woda"])}
${section(["PRZEPIS: Sos kontrolny", "200 ml śmietany = śmietana", "KROK: Wymieszaj i zagotuj."])}
<section><p>Koniec książki próbnej.</p></section>
</body></html>`;

const scanHtml = `<!doctype html><html><head><meta charset="utf-8"><title>Skan próbny</title></head><body>
${[1, 2, 3].map((number) => `<section style="break-after: page"><canvas id="c${number}" width="400" height="300"></canvas></section>`).join("")}
<script>
for (const canvas of document.querySelectorAll("canvas")) {
  const context = canvas.getContext("2d");
  context.font = "20px sans-serif";
  context.fillText("PRZEPIS: Zupa ze skanu", 20, 40);
  context.fillText("10 dag masła", 20, 80);
}
</script></body></html>`;

/** Only Chromium prints to PDF; the other browsers read what it printed. */
async function makePdf(browser: Browser, html: string): Promise<Buffer> {
  const printer = browser.browserType().name() === "chromium" ? browser : await chromium.launch();
  const page = await printer.newPage();
  try {
    await page.setContent(html);
    return await page.pdf({ format: "A5" });
  } finally {
    await page.close();
    if (printer !== browser) await printer.close();
  }
}

async function shot(page: Page, name: string) {
  if (!shots) return;
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `${shots}/${name}-${width}.png` });
  }
  await page.setViewportSize({ width: 1280, height: 720 });
}

async function noHorizontalScroll(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.setViewportSize({ width: 1280, height: 720 });
}

const fileInput = (page: Page) => page.getByLabel("Plik PDF");
const pdfFile = (buffer: Buffer, name = "kuchnia-probna.pdf") => ({ name, mimeType: "application/pdf", buffer });

function countFragments(page: Page) {
  const sent: { firstPage: number }[] = [];
  page.on("request", (request: Request) => {
    if (new URL(request.url()).pathname === fragmentPath && request.method() === "POST") {
      sent.push({ firstPage: (request.postDataJSON() as { pages: { page: number }[] }).pages[0].page });
    }
  });
  return sent;
}

test("import z książki: PDF czytany w przeglądarce, podgląd, wybór, zapis i przepis wszędzie w aplikacji", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const pdf = await makePdf(browser, bookHtml);
  const householdId = await signUpWithHousehold(page);
  const dom = encodeURIComponent(householdId);

  await test.step("Przepis, który już jest w książce przepisów", async () => {
    await page.goto(`/przepisy/nowy?dom=${dom}`);
    const form = page.getByRole("form", { name: "Nowy przepis" });
    await form.getByLabel("Nazwa przepisu").fill("Placki testowe");
    await form.getByRole("button", { name: "Zapisz przepis" }).click();
    await expect(page.getByRole("heading", { name: "Placki testowe" })).toBeVisible();
  });

  const workers: string[] = [];
  page.on("worker", (worker) => workers.push(new URL(worker.url()).pathname));
  const sent = countFragments(page);

  await test.step("Wejście z Przepisów i wybór pliku; PDF.js w workerze z builda, sprzątanym po odczycie", async () => {
    await page.goto(`/przepisy?dom=${dom}`);
    await page.getByRole("link", { name: "Importuj z książki" }).click();
    await expect(page).toHaveURL(`/przepisy/import?dom=${dom}`);
    await expect(page.getByRole("heading", { name: "Wybierz e-book" })).toBeVisible();
    await shot(page, "1-wybor-pliku");
    await noHorizontalScroll(page);

    await page.getByRole("button", { name: "Wczytaj plik" }).click();
    await expect(page.getByText("Wybierz plik PDF.")).toBeVisible();
    await fileInput(page).setInputFiles(pdfFile(pdf));
    await page.getByRole("button", { name: "Wczytaj plik" }).click();
    await expect(page.getByRole("heading", { name: "Książka gotowa do odczytu" })).toBeFocused();
    await expect(page.getByLabel("Tytuł książki")).toHaveValue(bookTitle);
    await expect(page.getByText("2 porcje do odczytu przez AI")).toBeVisible();
    await expect(page.getByText("8 stron w pliku, 8 z tekstem")).toBeVisible();
    await expect(page.getByText("Plik nie ma numerów stron z książki")).toBeVisible();

    expect(workers.some((path) => path.startsWith("/_next/static/"))).toBe(true);
    await expect.poll(() => page.workers().length).toBe(0);
    expect(sent).toEqual([]);
  });

  await test.step("Odczyt porcji i podgląd: przepis z zakładki raz, istniejący odznaczony", async () => {
    await page.getByRole("button", { name: "Odczytaj przepisy" }).click();
    await expect(page.getByRole("heading", { name: "Podgląd" })).toBeFocused();
    expect(sent.map(({ firstPage }) => firstPage).sort((a, b) => a - b)).toEqual([1, 6]);
    await expect(page.getByText("4 przepisy · 1 już w książce przepisów · zaznaczone: 3")).toBeVisible();

    const titles = page.getByLabel("Tytuł przepisu");
    await expect(titles).toHaveCount(4);
    await expect(titles.nth(0)).toHaveValue("Zupa z rzepy próbnej");
    await expect(titles.nth(1)).toHaveValue("Placki testowe");
    await expect(titles.nth(2)).toHaveValue("Kompot testowy");
    await expect(titles.nth(3)).toHaveValue("Sos kontrolny");
    await expect(page.getByRole("checkbox", { name: "Dodaj: Placki testowe" })).not.toBeChecked();
    await expect(page.getByRole("checkbox", { name: "Dodaj: Zupa z rzepy próbnej" })).toBeChecked();
    const soup = page.locator(".cookbook-recipe").nth(0);
    await expect(soup).toContainText("nowy");
    await expect(soup).toContainText("s. 2 pliku");
    await expect(soup).toContainText("4 porcje");
    await expect(soup).toContainText("2 składniki");
    await expect(page.locator(".cookbook-recipe").nth(1)).toContainText("już w książce przepisów");
    await soup.getByText("Składniki i kroki").click();
    await expect(soup.getByRole("listitem").filter({ hasText: "10 dag masła" })).toBeVisible();
    await expect(soup.getByRole("listitem").filter({ hasText: "Dodaj czosnek." })).toBeVisible();

    await page.getByPlaceholder("Filtruj po tytule").fill("KOMPOT");
    await expect(titles).toHaveCount(1);
    await page.getByPlaceholder("Filtruj po tytule").fill("");
    await expect(titles).toHaveCount(4);

    await page.getByRole("checkbox", { name: "Dodaj: Kompot testowy" }).uncheck();
    await titles.nth(3).fill("Sos kontrolny domowy");
    await expect(page.getByText("zaznaczone: 2")).toBeVisible();
    await shot(page, "3-podglad");
    await noHorizontalScroll(page);
  });

  await test.step("Zapis bez odpowiedzi: ponowienie wysyła to samo i nic nie dubluje", async () => {
    // The save reaches the server, but the answer is lost (a dropped connection on a phone).
    await page.route("**/przepisy/import/zapis", async (route) => {
      await route.fetch();
      await route.abort("connectionreset");
    }, { times: 1 });
    await page.getByRole("button", { name: "Dodaj 2 przepisy" }).click();
    await expect(page.getByText("Nie wiadomo, czy zapis doszedł", { exact: false })).toBeVisible();
    // Frozen: the choice cannot change until the outcome is known, also after a reload.
    await expect(page.getByRole("checkbox", { name: "Dodaj: Kompot testowy" })).toBeDisabled();
    await page.reload();
    await page.getByRole("button", { name: "Pokaż znalezione przepisy" }).click();
    await expect(page.getByRole("button", { name: "Ponów zapis" })).toBeVisible();
    await expect(page.getByLabel("Tytuł przepisu").nth(3)).toHaveValue("Sos kontrolny domowy");
    await page.getByRole("button", { name: "Ponów zapis" }).click();
    await expect(page.getByRole("heading", { name: "Zapisano przepisy" })).toBeFocused();
    await expect(page.getByText(`Ten zapis już doszedł wcześniej: dodano 2 przepisy z książki „${bookTitle}”.`)).toBeVisible();
    // Two recipes stay unsaved (the one the household has, and the one left out): the import stays open until ended.
    await expect(page.getByText("2 przepisy nie zapisano", { exact: false })).toBeVisible();
    await shot(page, "4-po-zapisie");
    await page.getByRole("button", { name: "Zakończ import" }).click();
    await expect(page.getByRole("heading", { name: "Import zakończony" })).toBeVisible();
  });

  await test.step("Lista przepisów tej książki", async () => {
    await page.getByRole("link", { name: "Pokaż przepisy z tej książki" }).click();
    await expect(page).toHaveURL(/ksiazka=/);
    await expect(page.getByText(`Przepisy z książki „${bookTitle}”: 2`)).toBeVisible();
    const list = page.getByRole("list", { name: "Przepisy" });
    await expect(list.getByRole("link")).toHaveCount(2);
    // The PDF has no page labels: the page of the file, said so on the saved recipe too.
    await expect(list.getByRole("link", { name: /Sos kontrolny domowy/ })).toContainText(`${bookTitle}, s. 7 pliku`);
    await expect(list.getByRole("link", { name: /Zupa z rzepy próbnej/ })).toContainText(`${bookTitle}, s. 2 pliku`);
    await expect(list.getByRole("link", { name: /Kompot/ })).toHaveCount(0);
    await shot(page, "5-lista-ksiazki");
    await noHorizontalScroll(page);
  });

  await test.step("Przepis z książki: porcje, lista zakupów (nazwa w mianowniku), „Z tego, co mam”, jadłospis", async () => {
    await page.getByRole("list", { name: "Przepisy" }).getByRole("link", { name: /Zupa z rzepy próbnej/ }).click();
    await expect(page.getByRole("list", { name: "O przepisie" })).toContainText(`${bookTitle}, s. 2 pliku`);
    await page.getByRole("button", { name: "Więcej porcji" }).click();
    await page.getByRole("button", { name: "Więcej porcji" }).click();
    await page.getByRole("button", { name: "Więcej porcji" }).click();
    await page.getByRole("button", { name: "Więcej porcji" }).click();
    await expect(page.getByLabel("Porcje", { exact: true })).toHaveText("8 porcji");
    await expect(page.getByText("200 g")).toBeVisible();

    await page.getByText("Dodaj do listy zakupów", { exact: true }).click();
    const sheet = page.getByRole("form", { name: "Dodaj do listy zakupów" });
    // The base name from the book's reading ("masło"), not the line's "masła".
    await expect(sheet.getByLabel("Nazwa na liście: masła")).toHaveValue("masło");
    await sheet.getByRole("button", { name: "Dodaj 2 pozycje do listy" }).click();
    await expect(sheet.getByText("Dodano 2 pozycje z przepisu „Zupa z rzepy próbnej”.")).toBeVisible();
    await page.goto(`/zakupy?dom=${dom}`);
    await expect(page.getByText("masło", { exact: true })).toBeVisible();

    await page.goto(`/zapasy?dom=${dom}`);
    const pantry = page.getByRole("form", { name: "Szybkie dodawanie do zapasów" });
    await pantry.getByLabel("Dodaj do zapasów", { exact: true }).fill("masło 200 g");
    await pantry.getByLabel("Dodaj do zapasów", { exact: true }).press("Enter");
    await expect(pantry.getByRole("status")).toHaveText("Dodano do zapasów.");
    await page.goto(`/przepisy?dom=${dom}&widok=z-zapasow`);
    await expect(page.getByRole("article", { name: "Zupa z rzepy próbnej" })).toContainText("Masz w domu 1 z 2 składników");

    await page.goto(`/jadlospis?dom=${dom}&tydzien=2030-W10`);
    await page.getByRole("button", { name: "Dodaj danie" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: /Zupa z rzepy próbnej/ }).click();
    await dialog.getByRole("radio", { name: "Środa, 6 marca" }).check();
    await dialog.getByRole("radio", { name: "Obiad" }).check();
    await dialog.getByRole("button", { name: "Dodaj do jadłospisu" }).click();
    await expect(page.getByRole("group", { name: "Środa, obiad", exact: true }).getByRole("link", { name: "Zupa z rzepy próbnej" })).toBeVisible();
  });
});

test("import z książki: oczekiwanie po 429, limit dobowy i wznowienie po odświeżeniu bez ponownego wysyłania porcji", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const pdf = await makePdf(browser, bookHtml);
  const householdId = await signUpWithHousehold(page);
  const dom = encodeURIComponent(householdId);

  // Fragment 1 (from page 1): first "busy", then the fake provider. Fragment 2 (from page 6): the daily limit,
  // answered only after fragment 1 is read, so the order of events is fixed.
  let firstCalls = 0;
  let firstRead!: () => void;
  const firstDone = new Promise<void>((resolve) => { firstRead = resolve; });
  await page.route(`**${fragmentPath}`, async (route) => {
    const firstPage = (route.request().postDataJSON() as { pages: { page: number }[] }).pages[0].page;
    if (firstPage === 1) {
      firstCalls += 1;
      if (firstCalls === 1) {
        return route.fulfill({ status: 429, headers: { "Retry-After": "2" }, json: { ok: false, error: "Trwa już odczyt innych fragmentów. Spróbuję za chwilę.", retryAfterMs: 2000, limit: "busy" } });
      }
      const response = await route.fetch();
      await route.fulfill({ response });
      firstRead();
      return;
    }
    await firstDone;
    return route.fulfill({ status: 429, headers: { "Retry-After": "3600" }, json: { ok: false, error: "Wykorzystano limit odczytu książek. Spróbuj ponownie za 1 godz.", retryAfterMs: 3_600_000, limit: "daily" } });
  });

  await page.goto(`/przepisy/import?dom=${dom}`);
  await fileInput(page).setInputFiles(pdfFile(pdf));
  await page.getByRole("button", { name: "Wczytaj plik" }).click();
  await page.getByLabel("Tytuł książki").fill("Kuchnia próbna wznawiana");
  await page.getByRole("button", { name: "Odczytaj przepisy" }).click();

  await expect(page.getByText(/Trwa już odczyt innych fragmentów\. Spróbuję za chwilę\. Ponawiam za \d s\./)).toBeVisible();
  // The sliding daily window frees a fragment in an hour: the screen says so instead of "tomorrow".
  await expect(page.getByText("Limit na dziś wykorzystany — wróć za 1 godz., import wznowi się od porcji 2.")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Porcja 2 z 2 · znaleziono 3 przepisy")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Porcja 2 z 2. Znaleziono 3 przepisy." })).toBeAttached();
  expect(firstCalls).toBe(2);
  await shot(page, "2-postep-limit");
  await noHorizontalScroll(page);

  await test.step("Zapis tego, co już jest, nie kasuje postępu", async () => {
    await page.getByRole("button", { name: "Przejdź do podglądu" }).click();
    await expect(page.getByText("Nie wszystkie porcje są odczytane", { exact: false })).toBeVisible();
    await page.getByRole("button", { name: "Dodaj 3 przepisy" }).click();
    await expect(page.getByRole("heading", { name: "Zapisano przepisy" })).toBeFocused();
    await expect(page.getByText("Dodano 3 przepisy z książki „Kuchnia próbna wznawiana”.")).toBeVisible();
    await expect(page.getByText("Import tej książki nie jest skończony: 1 porcja do odczytu (wznowi się od porcji 2)", { exact: false })).toBeVisible();
    await page.getByRole("button", { name: "Wróć do odczytu" }).click();
    await expect(page.getByText("Limit na dziś wykorzystany — wróć za 1 godz., import wznowi się od porcji 2.")).toBeVisible();
  });

  await test.step("Po odświeżeniu: ten sam plik, tylko brakująca porcja idzie do dostawcy", async () => {
    await page.unroute(`**${fragmentPath}`);
    const sent = countFragments(page);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Dokończ import" })).toBeVisible();
    await expect(page.getByText(/Przerwany import „Kuchnia próbna wznawiana”: 0 przepisów do zapisania, 1 porcja do odczytu, wznowi się od porcji 2 z 2\./)).toBeVisible();

    // Another edition under the same file name: recognised by its text, never mixed in.
    const otherEdition = await makePdf(browser, bookHtml.replace("Koniec książki próbnej.", "Koniec drugiego wydania."));
    await fileInput(page).setInputFiles(pdfFile(otherEdition));
    await page.getByRole("button", { name: "Wczytaj plik i wznów" }).click();
    await expect(page.getByText("Ten plik albo zakres stron różni się od przerwanego importu („kuchnia-probna.pdf”).", { exact: false })).toBeVisible();
    expect(sent).toEqual([]);

    await fileInput(page).setInputFiles(pdfFile(pdf));
    await page.getByRole("button", { name: "Wczytaj plik i wznów" }).click();
    await expect(page.getByLabel("Tytuł książki")).toHaveValue("Kuchnia próbna wznawiana");
    await expect(page.getByText("2 porcje do odczytu przez AI, już odczytane: 1")).toBeVisible();
    await page.getByRole("button", { name: "Wznów od porcji 2" }).click();
    await expect(page.getByRole("heading", { name: "Podgląd" })).toBeVisible();
    // "Kompot testowy" comes back from the overlap: saved already, so it is not offered again.
    await expect(page.getByText("1 przepis · zaznaczone: 1")).toBeVisible();
    expect(sent).toEqual([{ firstPage: 6 }]);

    await page.getByRole("button", { name: "Dodaj 1 przepis" }).click();
    // A new request key after the partial save: this is a save, not a repeat of the first one.
    await expect(page.getByText("Dodano 1 przepis z książki „Kuchnia próbna wznawiana”.")).toBeVisible();
    await page.getByRole("link", { name: "Pokaż przepisy z tej książki" }).click();
    await expect(page.getByText("Przepisy z książki „Kuchnia próbna wznawiana”: 4")).toBeVisible();
    // The progress and the preview's edits are gone from the tab once the import is over.
    expect(await page.evaluate(() => Object.keys(sessionStorage).filter((key) => key.startsWith("life-os:import-ksiazki:")))).toEqual([]);
    await page.goto(`/przepisy/import?dom=${dom}`);
    await expect(page.getByRole("heading", { name: "Wybierz e-book" })).toBeVisible();
  });
});

test("import z książki: skan bez tekstu nie idzie na serwer; bez JavaScriptu jest tylko informacja", async ({ page, browser }) => {
  const scan = await makePdf(browser, scanHtml);
  const householdId = await signUpWithHousehold(page);
  const dom = encodeURIComponent(householdId);
  const sent = countFragments(page);

  await page.goto(`/przepisy/import?dom=${dom}`);
  await fileInput(page).setInputFiles(pdfFile(scan, "skan.pdf"));
  await page.getByRole("button", { name: "Wczytaj plik" }).click();
  await expect(page.getByRole("form", { name: "Wybierz e-book" }).getByRole("alert")).toHaveText("Ten PDF to skan bez warstwy tekstu. Import czyta tylko pliki PDF z tekstem (np. e-booki).");
  await expect(page.getByRole("heading", { name: "Wybierz e-book" })).toBeVisible();
  await expect.poll(() => page.workers().length).toBe(0);
  expect(sent).toEqual([]);

  const context = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() });
  const plain = await context.newPage();
  const base = new URL(page.url()).origin;
  await plain.goto(`${base}/przepisy?dom=${dom}`);
  await expect(plain.getByRole("link", { name: "Importuj z książki" })).toHaveCount(0);
  // Chromium with scripts disabled by Playwright still parses <noscript> as text, so the note is checked in the HTML.
  const html = await (await page.request.get(`/przepisy?dom=${dom}`)).text();
  expect(html).toContain('<noscript><p class="recipes-header-note">Import z książki wymaga JavaScriptu.</p></noscript>');
  await plain.goto(`${base}/przepisy/import?dom=${dom}`);
  await expect(plain.getByRole("heading", { name: "Import wymaga JavaScriptu" })).toBeVisible();
  await context.close();
});

test("import z książki: porcja z błędem dostawcy nie zatrzymuje importu i można ją ponowić", async ({ page, browser }) => {
  const pdf = await makePdf(browser, `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>Książka z błędem</title></head>
<body style="font: 10pt/1.4 sans-serif">${section(["PRZEPIS: BŁĄD", "1 kg mąki", "Wymyślony przepis, na którym atrapa dostawcy zawodzi."])}
<section><p>Druga strona bez przepisu, z kilkoma zdaniami tekstu.</p></section></body></html>`);
  const householdId = await signUpWithHousehold(page);
  const sent = countFragments(page);
  await page.goto(`/przepisy/import?dom=${encodeURIComponent(householdId)}`);
  await fileInput(page).setInputFiles(pdfFile(pdf, "blad.pdf"));
  await page.getByRole("button", { name: "Wczytaj plik" }).click();
  await page.getByRole("button", { name: "Odczytaj przepisy" }).click();
  await expect(page.getByRole("heading", { name: "Odczyt zakończony" })).toBeVisible();
  await expect(page.getByText("Odczytano 0 z 1 porcji · znaleziono 0 przepisów")).toBeVisible();
  const failure = page.locator(".import-errors");
  await expect(failure).toContainText("Nie odczytano 1 porcji:");
  await expect(failure).toContainText("s. 1–2 pliku: Nie udało się odczytać przepisów z tego fragmentu. Spróbuj ponownie później.");
  await page.getByRole("button", { name: "Ponów 1 porcję" }).click();
  await expect.poll(() => sent.length).toBe(2);
  await expect(failure).toContainText("Nie odczytano 1 porcji:");
});

test("zapis importu ponad 1 MB idzie jednym zapytaniem, jedną transakcją i kilkoma zapytaniami wielowierszowymi", async ({ page, baseURL }) => {
  const householdId = await signUpWithHousehold(page);
  const book = "Duża książka próbna";
  // 300 made-up recipes with long steps: well over the 1 MB limit of a Server Action.
  const recipes = Array.from({ length: 300 }, (_, index) => ({
    title: `Przepis próbny ${index + 1}`, servings: 4, prepMinutes: 30, sourcePage: index + 1, sourcePageInFile: false,
    instructions: Array.from({ length: 20 }, (__, step) => `Krok ${step + 1}: wymieszaj składniki w misce i odstaw na chwilę.`).join("\n").repeat(3),
    ingredients: Array.from({ length: 8 }, (__, item) => ({ name: `składnik próbny ${item + 1}`, quantity: 100, unit: "g", note: null, shoppingName: null })),
  }));
  const body = JSON.stringify({ householdId, requestKey: randomUUID(), book, recipes, allowDuplicates: [] });
  const bytes = Buffer.byteLength(body);
  expect(bytes).toBeGreaterThan(1024 * 1024);
  const started = Date.now();
  const response = await page.request.post("/przepisy/import/zapis", { data: body, headers: { origin: baseURL ?? "", "content-type": "application/json" } });
  const took = Date.now() - started;
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ ok: true, replayed: false, created: 300, book });
  console.log(`[zapis importu] ${recipes.length} przepisów, ${(bytes / 1024 / 1024).toFixed(2)} MB, ${took} ms`);
  await page.goto(`/przepisy?dom=${encodeURIComponent(householdId)}&ksiazka=${encodeURIComponent(book)}`);
  await expect(page.getByText(`Przepisy z książki „${book}”: 300`)).toBeVisible();
});

test("import z książki: zapis części po błędzie porcji zostawia porcję do ponowienia, także po odświeżeniu", async ({ page, browser }) => {
  // Eight pages: the first fragment reads a recipe, the second (pages 6–8) makes the fake provider fail.
  const html = bookHtml.replace("PRZEPIS: Sos kontrolny", "PRZEPIS: BŁĄD");
  const pdf = await makePdf(browser, html);
  const householdId = await signUpWithHousehold(page);
  await page.goto(`/przepisy/import?dom=${encodeURIComponent(householdId)}`);
  await fileInput(page).setInputFiles(pdfFile(pdf, "z-bledem.pdf"));
  await page.getByRole("button", { name: "Wczytaj plik" }).click();
  await page.getByRole("button", { name: "Odczytaj przepisy" }).click();
  await expect(page.getByText("Nie odczytano 1 porcji:")).toBeVisible();
  await page.getByRole("button", { name: "Przejdź do podglądu" }).click();
  await expect(page.getByText("1 porcja czeka na odczyt albo ponowienie", { exact: false })).toBeVisible();

  // A corrected title survives a reload.
  // The preview starts at its heading; text typed before that would land nowhere.
  await expect(page.locator("h2:focus")).toHaveCount(1);
  await page.getByLabel("Tytuł przepisu").first().fill("Zupa z rzepy, poprawiona");
  await expect.poll(() => page.evaluate(() => JSON.stringify(sessionStorage))).toContain("Zupa z rzepy, poprawiona");
  await page.reload();
  await expect(page.getByText(/1 porcja do odczytu/)).toBeVisible();
  await page.getByRole("button", { name: "Pokaż znalezione przepisy" }).click();
  await expect(page.getByLabel("Tytuł przepisu").first()).toHaveValue("Zupa z rzepy, poprawiona");

  await page.getByRole("button", { name: "Dodaj 3 przepisy" }).click();
  await expect(page.getByText("Import tej książki nie jest skończony: 1 porcja do odczytu", { exact: false })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Dokończ import" })).toBeVisible();
  await expect(page.getByText(/0 przepisów do zapisania, 1 porcja do odczytu, wznowi się od porcji 2 z 2/)).toBeVisible();
  const sent = countFragments(page);
  await fileInput(page).setInputFiles(pdfFile(pdf, "z-bledem.pdf"));
  await page.getByRole("button", { name: "Wczytaj plik i wznów" }).click();
  await page.getByRole("button", { name: "Wznów od porcji 2" }).click();
  await expect(page.getByRole("button", { name: "Ponów 1 porcję" })).toBeVisible();
  expect(sent).toEqual([{ firstPage: 6 }]);
});

test("import z książki: „Przejdź do podglądu” czeka na porcje w toku zamiast je przerywać", async ({ page, browser }) => {
  const pdf = await makePdf(browser, bookHtml);
  const householdId = await signUpWithHousehold(page);
  let release!: () => void;
  const released = new Promise<void>((resolve) => { release = resolve; });
  const sent = countFragments(page);
  await page.route(`**${fragmentPath}`, async (route) => {
    const firstPage = (route.request().postDataJSON() as { pages: { page: number }[] }).pages[0].page;
    if (firstPage !== 1) await released;
    await route.fulfill({ response: await route.fetch() });
  });
  await page.goto(`/przepisy/import?dom=${encodeURIComponent(householdId)}`);
  await fileInput(page).setInputFiles(pdfFile(pdf));
  await page.getByRole("button", { name: "Wczytaj plik" }).click();
  await page.getByRole("button", { name: "Odczytaj przepisy" }).click();
  await expect(page.getByText("Porcja 2 z 2 · znaleziono 3 przepisy")).toBeVisible();
  await page.getByRole("button", { name: "Wstrzymaj" }).click();
  await page.getByRole("button", { name: "Przejdź do podglądu" }).click();
  await expect(page.getByText("Kończę 1 trwającą porcję, potem otworzę podgląd…")).toBeVisible();
  release();
  await expect(page.getByRole("heading", { name: "Podgląd" })).toBeVisible();
  // The fragment already sent was finished, not aborted and sent again.
  await expect(page.getByText("4 przepisy · zaznaczone: 4")).toBeVisible();
  expect(sent.map(({ firstPage }) => firstPage).sort((a, b) => a - b)).toEqual([1, 6]);
});
