// Stand-in for an OpenAI-compatible Chat Completions endpoint, started by playwright.config.ts.
// The app reads receipts through it (RECEIPT_PROVIDER=openai-compatible), so e2e tests never call
// a real provider. The scenario is chosen by the size of the image the browser sends: the test
// uploads a 3000 px wide PNG, the browser shrinks it to a 2000 px wide JPEG, and its height says
// what to answer. Anything else (no JPEG, not shrunk) gets HTTP 400, so the shrinking is checked too.
import { createServer } from "node:http";

const port = Number(process.env.RECEIPT_MOCK_PORT ?? 4010);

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

const warsawDay = (date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Warsaw" }).format(date);

function previousMonthDay(today) {
  const [year, month] = today.split("-").map(Number);
  const previous = new Date(Date.UTC(year, month - 2, 15));
  return previous.toISOString().slice(0, 10);
}

function answer(height) {
  const today = warsawDay(new Date());
  switch (height) {
    case 400:
      return { seller: "Sklep Testowy", purchaseDate: today, totalAmount: "123,45", currency: null, category: "food" };
    case 600:
      return { seller: "Apteka Testowa", purchaseDate: previousMonthDay(today), totalAmount: "45,60", currency: "PLN", category: null };
    default:
      return null;
  }
}

function send(response, status, body) {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify(body));
}

createServer((request, response) => {
  if (request.method !== "POST" || request.url !== "/v1/chat/completions") return send(response, 404, { error: "not found" });
  const chunks = [];
  request.on("data", (chunk) => chunks.push(chunk));
  request.on("end", () => {
    try {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const image = body.messages?.[1]?.content?.find((part) => part.type === "image_url")?.image_url?.url ?? "";
      const match = /^data:image\/jpeg;base64,(.+)$/.exec(image);
      const size = match && jpegSize(Buffer.from(match[1], "base64"));
      if (!size || size.width !== 2000) return send(response, 400, { error: "expected a JPEG shrunk to 2000 px" });
      const draft = answer(size.height);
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
