import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createRateLimiter } from "../../src/lib/rate-limit";
import { deviceName } from "../../src/modules/account/device-name";
import { writeExportFile } from "../../src/modules/account/export-file";
import { exportLimits, handleExportPost } from "../../src/modules/account/export-http";
import { inParts, jsonPieces, Later, Rows } from "../../src/modules/account/export-json";

const webkit = "AppleWebKit/605.1.15 (KHTML, like Gecko)";
const blink = "AppleWebKit/537.36 (KHTML, like Gecko)";

describe("deviceName", () => {
  it.each([
    [`Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) ${webkit} Version/18.5 Mobile/15E148 Safari/604.1`, "iPhone · Safari"],
    [`Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) ${webkit} Mobile/15E148`, "iPhone"],
    [`Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) ${webkit} CriOS/140.0.0.0 Mobile/15E148 Safari/604.1`, "iPhone · Chrome"],
    [`Mozilla/5.0 (Linux; Android 10; K) ${blink} Chrome/140.0.0.0 Mobile Safari/537.36`, "Android · Chrome"],
    [`Mozilla/5.0 (Linux; Android 10; K) ${blink} SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36`, "Android · Samsung Internet"],
    [`Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${blink} Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0`, "Windows · Edge"],
    ["Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0", "Linux · Firefox"],
    [`Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${webkit} Version/18.5 Safari/605.1.15`, "Mac · Safari"],
    ["<script>alert(1)</script>", "Nieznane urządzenie"],
    ["", "Nieznane urządzenie"],
    [null, "Nieznane urządzenie"],
  ])("%s", (userAgent, name) => expect(deviceName(userAgent)).toBe(name));
});

describe("the export's text", () => {
  const long = Array.from({ length: 1_200 }, (_, index) => ({ index, at: new Date(index), note: "linia\nlinia", none: null, gone: undefined }));
  const textOf = async (value: unknown) => {
    let text = "";
    for await (const piece of jsonPieces(value)) text += piece;
    return text;
  };

  it("is what JSON.stringify gives, however the parts are read", async () => {
    const plain = { a: 1, gone: undefined, empty: [], long, home: [{ name: "Dom", list: long, later: { none: [], long }, end: [1, [2]] }] };
    const parts = inParts(long.map(({ index }) => index), 7, async (part) => part.map((index) => long[index]));
    const read = {
      a: 1, gone: undefined, empty: new Rows(async function* () {}), long,
      home: new Rows(async function* () { yield { name: "Dom", list: parts, later: new Later(async () => ({ none: new Later(async () => []), long })), end: [1, [2]] }; }),
    };
    const expected = JSON.stringify(plain, null, 2);
    expect(await textOf(read) === expected).toBe(true);
    expect(await textOf(plain) === expected).toBe(true);
  });
});

describe("POST /konto/eksport", () => {
  const nextTurn = () => new Promise((resolve) => { setTimeout(resolve, 50); });
  const post = (headers: Record<string, string>) => new Request("http://localhost/konto/eksport", { method: "POST", headers });
  const own = { host: "localhost", origin: "http://localhost", "sec-fetch-site": "same-origin" };
  const deps = (signedIn = true) => ({
    user: vi.fn(async () => signedIn ? { id: randomUUID() } : null),
    build: vi.fn(() => writeExportFile((write) => write(JSON.stringify({ version: 1, name: "Żółć" })))),
    limiter: createRateLimiter(exportLimits),
  });

  it("sends an uncached attachment", async () => {
    const response = await handleExportPost(post(own), deps());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-disposition")).toMatch(/^attachment; filename="life-os-eksport-\d{4}-\d\d-\d\d\.json"$/);
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({ version: 1, name: "Żółć" });
    expect(response.headers.get("content-length")).toBe(String(Buffer.byteLength(text)));
  });

  it.each([
    { ...own, origin: "https://obca.example" },
    { ...own, "sec-fetch-site": "cross-site" },
    { host: "localhost" },
  ])("refuses a request from another site before it looks at the session: %j", async (headers) => {
    const given = deps();
    const response = await handleExportPost(post(headers as Record<string, string>), given);
    expect(response.status).toBe(403);
    expect(given.user).not.toHaveBeenCalled();
  });

  it("needs a session", async () => {
    const given = deps(false);
    expect((await handleExportPost(post(own), given)).status).toBe(401);
    expect(given.build).not.toHaveBeenCalled();
  });

  it("limits how often one account exports", async () => {
    const given = { ...deps(), user: async () => ({ id: "a" }) };
    for (let i = 0; i < exportLimits[0].max; i++) {
      const response = await vi.waitFor(async () => {
        const answer = await handleExportPost(post(own), given);
        expect(answer.status).toBe(200);
        return answer;
      });
      await response.text();
    }
    await nextTurn();
    const refused = await handleExportPost(post(own), given);
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(given.build).toHaveBeenCalledTimes(exportLimits[0].max);
  });

  it("prepares one file per person at a time, also while it is being downloaded, and two on the instance", async () => {
    const as = (id: string, build = deps().build) => ({ ...deps(), user: async () => ({ id }), build });
    const first = await handleExportPost(post(own), as("ola"));
    expect((await handleExportPost(post(own), as("ola"))).status).toBe(429);
    // A download given up frees the place as well.
    await first.body!.cancel();
    await vi.waitFor(async () => {
      const again = await handleExportPost(post(own), as("ola"));
      expect(again.status).toBe(200);
      await again.text();
    });

    const failing = vi.fn(async () => { throw new Error("no database"); });
    await expect(handleExportPost(post(own), as("ewa", failing))).rejects.toThrow("no database");
    let open = () => {};
    const gate = new Promise<void>((resolve) => { open = resolve; });
    const slow = vi.fn(async () => { await gate; return deps().build(); });
    const running = ["jan", "ewa"].map((id) => handleExportPost(post(own), as(id, slow)));
    await vi.waitFor(() => expect(slow).toHaveBeenCalledTimes(2));
    expect((await handleExportPost(post(own), as("ala"))).status).toBe(429);
    open();
    for (const response of await Promise.all(running)) await response.text();
    expect((await handleExportPost(post(own), as("ala"))).status).toBe(200);
  });
});
