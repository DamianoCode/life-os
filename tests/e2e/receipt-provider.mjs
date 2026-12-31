// Stand-in for an OpenAI-compatible Chat Completions endpoint, started by playwright.config.ts.
// The app reads receipts through it (AI_PROVIDER=openai-compatible), so e2e tests never call
// a real provider. The scenario is chosen by the size of the image the browser sends: the browser
// shrinks every photo to 2000 px on the longer side, and the other side says what to answer.
// Anything else (no JPEG, not shrunk) gets HTTP 400, so the shrinking is checked too.
// Cookbook fragments (schema `cookbook_recipes`, text only) get one recipe per "PRZEPIS: <title>" line,
// on the page of the "[[strona N]]" marker above it; a title "BŁĄD" makes the provider fail. Below the
// title, lines starting with a digit are ingredients ("10 dag masła = masło" gives the base name after
// " = "), "PORCJE: N" the servings and "KROK: …" a step.
// Receipts read in Zakupy (schema `shopping_receipt`) get the same five fields plus `lines`: the sizes below have
// product lines whose `match` names a shopping list entry; the mock gives back that entry's number from the numbered
// list in the prompt (or null). A list carrying anything like an id gets HTTP 400: the model sees names only.
// 2000x1800 answers `finish_reason: "length"` with lines, so the app falls back to reading the total only.
// Other sizes answer with their five fields and no lines.
// "Dodaj cokolwiek" (schema `capture_entries`, text only): see `captureAnswer`. Its days come from the prompt.
// Dates come from RECEIPT_MOCK_DAY (set once by playwright.config.ts), not from the clock, so a
// test running over midnight gets the same answers. Requests must carry the synthetic test key.
import { createServer } from "node:http";

const port = Number(process.env.RECEIPT_MOCK_PORT ?? 4010);
const day = process.env.RECEIPT_MOCK_DAY;
const expectedKey = process.env.RECEIPT_MOCK_EXPECTED_KEY;
if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !expectedKey) {
  throw new Error("RECEIPT_MOCK_DAY and RECEIPT_MOCK_EXPECTED_KEY are required (see playwright.config.ts).");
}

/** Width and height from a JPEG's start-of-frame segment, or null. */
function jpegSize(bytes) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    const marker = bytes[offset + 1];
    const length = bytes.readUInt16BE(offset + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7) };
    }
    offset += 2 + length;
  }
  return null;
}

function previousMonthDay(today) {
  const [year, month] = today.split("-").map(Number);
  return new Date(Date.UTC(year, month - 2, 15)).toISOString().slice(0, 10);
}

/** Answers by the shrunk photo's size; `null` means a provider failure. */
const answers = {
  "2000x400": { seller: "Sklep Testowy", purchaseDate: day, totalAmount: "123,45", currency: null, category: "food" },
  "2000x600": { seller: "Apteka Testowa", purchaseDate: previousMonthDay(day), totalAmount: "45,60", currency: "PLN", category: null },
  "2000x800": null,
  "2000x1000": { seller: "Café Berlin", purchaseDate: null, totalAmount: "9,50", currency: "EUR", category: null },
  "2000x1200": { seller: null, purchaseDate: day, totalAmount: "56,78", currency: "PLN", category: "transport" },
  // A photo stored sideways with EXIF orientation 6: only an upright shrink gives this size.
  "400x2000": { seller: "Sklep Obrócony", purchaseDate: day, totalAmount: "7,00", currency: "PLN", category: "other" },
};

// The total-only fallback of a receipt too long to match (its lines answer is cut, see below).
answers["2000x1800"] = { seller: "Market Długi", purchaseDate: day, totalAmount: "456,78", currency: "PLN", category: "food" };

/** Receipts with product lines, read in Zakupy; `match` is the list entry the line is, by name, or null. */
const lineAnswers = {
  "2000x1400": {
    seller: "Sklep Testowy", purchaseDate: day, totalAmount: "23,45", currency: "PLN", category: "food",
    lines: [
      { receiptName: "MLEKO UHT3,2% 1L", name: "Mleko UHT 3,2%", quantity: 1, unit: "l", amount: "3,49", match: "mleko" },
      { receiptName: "CHLEB ZYTNI 500G", name: "Chleb żytni", quantity: null, unit: null, amount: "5,99", match: "chleb" },
      { receiptName: "JAJKA L 10SZT", name: "Jajka", quantity: 10, unit: "szt", amount: "8,99", match: "jajka" },
      { receiptName: "BATON CZEKOL. 50G", name: "Baton czekoladowy", quantity: 2, unit: "szt", amount: "4,98", match: null },
    ],
  },
  "2000x1600": {
    seller: "Piekarnia Testowa", purchaseDate: day, totalAmount: "7,50", currency: "PLN", category: "food",
    lines: [{ receiptName: "KAJZERKA", name: "Kajzerka", quantity: 5, unit: "szt", amount: "7,50", match: "bułki" }],
  },
  // Amounts that differ from the list: two pieces of milk, cheese weighed to the gram, bananas not on the list.
  "2000x1900": {
    seller: "Mleczarnia Testowa", purchaseDate: day, totalAmount: "19,87", currency: "PLN", category: "food",
    lines: [
      { receiptName: "MLEKO 2% 1L 2X", name: "Mleko 2%", quantity: 2, unit: "szt", amount: "7,98", match: "mleko" },
      { receiptName: "SER GOUDA WAG.", name: "Ser gouda", quantity: 0.535, unit: "kg", amount: "8,99", match: "ser" },
      { receiptName: "BANANY", name: "Banany", quantity: 1.235, unit: "kg", amount: "2,90", match: null },
    ],
  },
};

/** The numbered shopping list between `<lista>` and `</lista>` in the prompt: name (without the amount) → number. */
function shoppingList(text) {
  const block = /<lista>\n([\s\S]*?)\n<\/lista>/.exec(text)?.[1] ?? "";
  const numbers = new Map();
  for (const line of block.split("\n")) {
    const entry = /^(\d+)\. (.+?)(?: \([^)]*\))?$/.exec(line);
    if (entry && !numbers.has(entry[2])) numbers.set(entry[2], Number(entry[1]));
  }
  return numbers;
}

function textOf(body) {
  return (body.messages ?? []).flatMap((message) => Array.isArray(message.content) ? message.content : [])
    .filter((part) => part?.type === "text").map((part) => part.text).join("\n");
}

/** Every image the request carries, wherever the prompt puts it. */
function images(body) {
  return (body.messages ?? []).flatMap((message) => Array.isArray(message.content) ? message.content : [])
    .filter((part) => part?.type === "image_url").map((part) => part.image_url?.url ?? "");
}

/** Recipes from a cookbook fragment, as the prompt asks: title, page of its marker, lines below it. */
function cookbookAnswer(body) {
  const text = (body.messages ?? []).flatMap((message) => Array.isArray(message.content) ? message.content : [])
    .filter((part) => part?.type === "text").map((part) => part.text).join("\n");
  const recipes = [];
  let page = null;
  for (const line of text.split("\n")) {
    const marker = /^\[\[strona (\d+)\]\]$/.exec(line);
    if (marker) page = Number(marker[1]);
    const title = /^PRZEPIS: (.+)$/.exec(line);
    const last = recipes.at(-1);
    if (title) recipes.push({ title: title[1], page, servings: null, prepMinutes: null, ingredients: [], steps: [], continuesAfterText: false });
    else if (last && /^PORCJE: \d+$/.test(line)) last.servings = Number(line.slice(8));
    else if (last && line.startsWith("KROK: ")) last.steps.push(line.slice(6));
    else if (last && /^\d/.test(line)) {
      const [text, baseName = null] = line.split(" = ");
      last.ingredients.push({ line: text, baseName });
    }
  }
  return recipes.some(({ title }) => title === "BŁĄD") ? null : { recipes };
}

const captureEntry = (values) => ({
  kind: "task", text: "", day: null, startTime: null, endTime: null, repeat: null, person: null, amount: null, category: null,
  quantity: null, unit: null, location: null, expiresOn: null, private: false, unsure: [], ...values,
});

/**
 * Entries for a note of "Dodaj cokolwiek": one per part between " potem ". A part with "dentyst" is an event tomorrow at
 * 17:00, with "kupić" a shopping item (its last word), "Ania" a task for her; anything else a task with its words. "BŁĄD"
 * makes the provider fail, "WOLNO" answer after 5 s. Only the note, the date and the app's own sentences may be sent: a
 * member's surname, an e-mail or an id gets HTTP 400 (`null` here is a failure, `undefined` a refusal).
 */
function captureAnswer(text) {
  if (/testow|@|[0-9a-f]{8}-[0-9a-f]{4}-/i.test(text)) return undefined;
  const note = /<notatka>\n([\s\S]*)\n<\/notatka>/.exec(text)?.[1] ?? "";
  if (note.includes("BŁĄD")) return null;
  const tomorrow = /Najbliższe dni: \S+ (\d{4}-\d{2}-\d{2})/.exec(text)?.[1] ?? null;
  return {
    entries: note.split(/ potem /).map((part) => {
      if (part.includes("dentyst")) return captureEntry({ kind: "event", text: "Dentysta", day: tomorrow, startTime: "17:00" });
      if (part.includes("kupić")) return captureEntry({ kind: "shopping", text: part.trim().split(" ").at(-1) });
      if (part.includes("Ania")) return captureEntry({ text: "odebrać paczkę", person: "Ania", unsure: ["day"] });
      return captureEntry({ text: part.trim(), unsure: ["kind"] });
    }),
  };
}

function send(response, status, body) {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify(body));
}

createServer((request, response) => {
  if (request.method !== "POST" || request.url !== "/v1/chat/completions") return send(response, 404, { error: "not found" });
  if (request.headers.authorization !== `Bearer ${expectedKey}`) return send(response, 401, { error: "expected the synthetic test key" });
  const chunks = [];
  request.on("data", (chunk) => chunks.push(chunk));
  request.on("end", () => {
    try {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      if (body.response_format?.json_schema?.name === "cookbook_recipes") {
        const recipes = cookbookAnswer(body);
        if (!recipes) return send(response, 500, { error: "provider failure" });
        return send(response, 200, {
          choices: [{ finish_reason: "stop", message: { content: JSON.stringify(recipes) } }],
          usage: { prompt_tokens: 1, completion_tokens: 1 },
        });
      }
      if (body.response_format?.json_schema?.name === "capture_entries") {
        const text = textOf(body);
        const answer = captureAnswer(text);
        if (!answer) return send(response, answer === null ? 500 : 400, { error: "no answer for this note" });
        const reply = { choices: [{ finish_reason: "stop", message: { content: JSON.stringify(answer) } }], usage: { prompt_tokens: 1, completion_tokens: 1 } };
        if (text.includes("WOLNO")) return void setTimeout(() => send(response, 200, reply), 5_000);
        return send(response, 200, reply);
      }
      const [image = ""] = images(body);
      const match = /^data:image\/jpeg;base64,(.+)$/.exec(image);
      const size = match && jpegSize(Buffer.from(match[1], "base64"));
      const key = size && `${size.width}x${size.height}`;
      if (body.response_format?.json_schema?.name === "shopping_receipt") {
        const text = textOf(body);
        if (/[0-9a-f]{8}-[0-9a-f]{4}-/i.test(text)) return send(response, 400, { error: "the list must carry names only" });
        if (key === "2000x1800") {
          return send(response, 200, { choices: [{ finish_reason: "length", message: { content: "{\"lines\": [" } }], usage: {} });
        }
        const list = shoppingList(text);
        const answer = key && Object.hasOwn(lineAnswers, key) ? lineAnswers[key]
          : key && answers[key] ? { ...answers[key], lines: [] } : null;
        if (!answer) return send(response, key && Object.hasOwn(answers, key) ? 500 : 400, { error: `unexpected image ${key ?? "(none)"}` });
        const lines = answer.lines.map(({ match: name, ...line }) => ({ ...line, item: name === null ? null : list.get(name) ?? null }));
        return send(response, 200, {
          choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ ...answer, lines }) } }],
          usage: { prompt_tokens: 1, completion_tokens: 1 },
        });
      }
      if (!key || !Object.hasOwn(answers, key)) return send(response, 400, { error: `unexpected image ${key ?? "(none)"}` });
      const draft = answers[key];
      if (!draft) return send(response, 500, { error: "provider failure" });
      send(response, 200, {
        choices: [{ finish_reason: "stop", message: { content: JSON.stringify(draft) } }],
        usage: { prompt_tokens: 1, completion_tokens: 1 },
      });
    } catch {
      send(response, 400, { error: "bad request" });
    }
  });
}).listen(port, "127.0.0.1");
