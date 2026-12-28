import { describe, expect, it, vi } from "vitest";
import { createRateLimiter } from "../../src/lib/rate-limit";
import { deviceName } from "../../src/modules/account/device-name";
import { exportLimits, handleExportPost } from "../../src/modules/account/export-http";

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

describe("POST /konto/eksport", () => {
  const post = (headers: Record<string, string>) => new Request("http://localhost/konto/eksport", { method: "POST", headers });
  const own = { host: "localhost", origin: "http://localhost", "sec-fetch-site": "same-origin" };
  const deps = (signedIn = true) => ({
    user: vi.fn(async () => signedIn ? { id: "a" } : null),
    build: vi.fn(async () => ({ version: 1 })),
    limiter: createRateLimiter(exportLimits),
  });

  it("sends an uncached attachment", async () => {
    const response = await handleExportPost(post(own), deps());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-disposition")).toMatch(/^attachment; filename="life-os-eksport-\d{4}-\d\d-\d\d\.json"$/);
    expect(await response.json()).toEqual({ version: 1 });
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
    const given = deps();
    for (let i = 0; i < exportLimits[0].max; i++) expect((await handleExportPost(post(own), given)).status).toBe(200);
    const refused = await handleExportPost(post(own), given);
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(given.build).toHaveBeenCalledTimes(exportLimits[0].max);
  });
});
