// Generates the made-up cookbook PDFs used by tests/unit/cookbook-pdf.test.ts (no real book in the repo):
//   node tests/fixtures/make-cookbook-pdf.mjs
// Chromium (Playwright) prints HTML to PDF with a text layer; the "scan" prints the same kind of page
// drawn on a canvas, so it has pictures and no text. The output is committed, because the unit tests
// run without a browser.
import { writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";

const page = (body) => `<section style="break-after: page; font: 11pt/1.4 sans-serif">${body}</section>`;

const book = `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>Kuchnia próbna</title></head><body>
${page("<h1>Kuchnia próbna</h1><p>Wymyślona książka do testów importu.</p><p>Wydanie zerowe.</p>")}
${page("<h2>Spis treści</h2><p>Zupa z rzepy próbnej 3</p><p>Placki testowe 4</p><p>Sos kontrolny 5</p>")}
${page(`<h2>Zupa z rzepy próbnej</h2><p>Porcje: 4. Czas: 40 min.</p>
<p>10 dag masła<br>1 pęczek koperku<br>2 ząbki czosnku<br>pół szklanki mleka<br>sól i pieprz do smaku</p>
<p>1. Rzepę obierz i pokrój w kostkę.</p><p>2. Gotuj z masłem i czosnkiem 30 minut.</p><p>3. Dodaj mleko i koperek.</p>`)}
${page(`<h2>Placki testowe</h2><p>Dla 2 osób.</p>
<p>1 kg ziemniaków<br>3 jajka<br>1/2 łyżeczki soli<br>szczypta pieprzu</p><p>1. Ziemniaki zetrzyj na tarce.</p>`)}
${page(`<p>2. Wymieszaj z jajkami i przyprawami.</p><p>3. Smaż na złoto.</p>
<h2>Sos kontrolny</h2><p>200 ml śmietany<br>1 łyżka mąki</p><p>Wymieszaj i zagotuj.</p>`)}
<section></section>
</body></html>`;

const scan = `<!doctype html><html><head><meta charset="utf-8"><title>Skan próbny</title></head><body>
${[1, 2, 3].map((number) => `<section style="break-after: page"><canvas id="c${number}" width="400" height="300"></canvas></section>`).join("")}
<script>
for (const canvas of document.querySelectorAll("canvas")) {
  const context = canvas.getContext("2d");
  context.font = "20px sans-serif";
  context.fillText("Zupa z rzepy próbnej", 20, 40);
  context.fillText("10 dag masła", 20, 80);
}
</script></body></html>`;

const browser = await chromium.launch();
try {
  const tab = await browser.newPage();
  for (const [file, html] of [["cookbook-sample.pdf", book], ["cookbook-scan.pdf", scan]]) {
    await tab.setContent(html);
    await writeFile(new URL(file, import.meta.url), await tab.pdf({ format: "A6", tagged: false }));
  }
} finally {
  await browser.close();
}
