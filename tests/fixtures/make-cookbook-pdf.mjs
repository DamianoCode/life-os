// Generates the made-up cookbook PDFs used by tests/unit/cookbook-pdf.test.ts (no real book in the repo):
// a sample book, a "scan", two columns, an illustrated book and one with page labels.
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

// Two recipes side by side under a full-width chapter heading, as many cookbooks set them.
const columns = `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>Kolumny próbne</title></head><body style="font: 10pt/1.4 sans-serif">
<h1 style="font-size: 14pt">Rozdział próbny: zupy i ciasta</h1>
<div style="display: flex; gap: 40px">
<div style="flex: 1"><h2 style="font-size: 12pt">Zupa lewa</h2><p>2 ząbki czosnku<br>1 l bulionu<br>pół szklanki śmietany</p><p>Gotuj bulion z czosnkiem i zabiel.</p></div>
<div style="flex: 1"><h2 style="font-size: 12pt">Ciasto prawe</h2><p>200 g mąki<br>3 jajka<br>100 g cukru</p><p>Utrzyj jajka z cukrem i dodaj mąkę.</p></div>
</div>
<p>Stopka rozdziału pod obiema kolumnami.</p>
</body></html>`;

// An illustrated book: a recipe, two photo pages (one with only a page number) and a short ending.
const photo = (label) => `<section style="break-after: page"><canvas width="300" height="200"></canvas>${label}</section>`;
const illustrated = `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>Ilustrowana próbna</title></head><body style="font: 11pt/1.4 sans-serif">
<section style="break-after: page"><h2>Placki próbne</h2><p>3 jajka<br>200 g mąki<br>szklanka mleka</p><p>Wymieszaj składniki na gładkie ciasto i smaż na złoto.</p></section>
${photo("")}${photo("<p>12</p>")}
<section><p>Podawaj gorące.</p></section>
<script>for (const canvas of document.querySelectorAll("canvas")) { const c = canvas.getContext("2d"); c.fillStyle = "#c84"; c.fillRect(0, 0, 300, 200); }</script>
</body></html>`;

/**
 * A two-page PDF written by hand with page labels starting at 42 (Chromium does not write labels):
 * the book's own page numbers, as some e-books have them.
 */
function labelledPdf() {
  const page = (text, content) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << /Font << /F1 3 0 R >> >> /Contents ${content} 0 R >>`;
  const stream = (text) => { const body = `BT /F1 14 Tf 30 250 Td (${text}) Tj ET`; return `<< /Length ${body.length} >>\nstream\n${body}\nendstream`; };
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R /PageLabels << /Nums [0 << /S /D /St 42 >>] >> >>",
    "<< /Type /Pages /Kids [4 0 R 5 0 R] /Count 2 >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    page("", 6), page("", 7),
    stream("Zupa testowa z etykieta strony 42"), stream("Ciasto testowe z etykieta strony 43"),
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

await writeFile(new URL("cookbook-labels.pdf", import.meta.url), labelledPdf());

const browser = await chromium.launch();
try {
  const tab = await browser.newPage();
  for (const [file, html] of [["cookbook-sample.pdf", book], ["cookbook-scan.pdf", scan], ["cookbook-columns.pdf", columns], ["cookbook-illustrated.pdf", illustrated]]) {
    await tab.setContent(html);
    await writeFile(new URL(file, import.meta.url), await tab.pdf({ format: "A6", tagged: false }));
  }
} finally {
  await browser.close();
}
