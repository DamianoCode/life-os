// Stand-in for an OpenAI-compatible Chat Completions endpoint, started by playwright.config.ts.
// The app reads receipts through it (AI_PROVIDER=openai-compatible), so e2e tests never call
// a real provider. The scenario is chosen by the size of the image the browser sends: the browser
// shrinks every photo to 2000 px on the longer side, and the other side says what to answer.
// Anything else (no JPEG, not shrunk) gets HTTP 400, so the shrinking is checked too.
// Cookbook fragments (schema `cookbook_recipes`, text only) get one recipe per "PRZEPIS: <title>" line,
// on the page of the "[[strona N]]" marker above it; a title "BŁĄD" makes the provider fail. Below the
// title, lines starting with a digit are ingredients ("10 dag masła = masło" gives the base name after
// " = "), "PORCJE: N" the servings and "KROK: …" a step.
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
      const [image = ""] = images(body);
      const match = /^data:image\/jpeg;base64,(.+)$/.exec(image);
      const size = match && jpegSize(Buffer.from(match[1], "base64"));
      const key = size && `${size.width}x${size.height}`;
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
