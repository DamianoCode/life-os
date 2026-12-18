import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  checkPageUrl, embeddedIpv4, fetchPublicPage, isPublicAddress, requestPinned, SafeFetchError, type ResolveHost, type Transport,
  type TransportResponse,
} from "../../src/lib/safe-fetch";

const publicV4 = "93.184.216.34";
const publicV6 = "2606:4700:4700::1111";

describe("isPublicAddress", () => {
  it.each([
    ["0.0.0.0"], ["0.1.2.3"], ["10.0.0.1"], ["10.255.255.255"], ["100.64.0.1"], ["100.127.255.254"], ["127.0.0.1"], ["127.255.0.9"],
    ["169.254.169.254"], ["172.16.0.1"], ["172.31.255.255"], ["192.0.0.8"], ["192.0.2.10"], ["192.88.99.1"], ["192.168.1.1"],
    ["198.18.0.1"], ["198.19.255.255"], ["198.51.100.7"], ["203.0.113.9"], ["224.0.0.1"], ["239.255.255.250"], ["240.0.0.1"],
    ["255.255.255.255"],
  ])("refuses the IPv4 address %s", (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each([
    ["::"], ["::1"], ["fc00::1"], ["fd12:3456:789a::1"], ["fe80::1"], ["febf::1"], ["ff02::1"], ["100::1"],
    ["64:ff9b::7f00:1"], ["64:ff9b::808:808"], ["64:ff9b:1::1"], ["2001::1"], ["2001:0:4136:e378::1"], ["2001:db8::1"],
    ["2002:7f00:1::1"], ["2002:808:808::1"], ["3fff::1"], ["fe80::1%eth0"],
  ])("refuses the IPv6 address %s", (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each([
    ["::ffff:127.0.0.1"], ["::ffff:7f00:1"], ["::ffff:10.0.0.1"], ["::ffff:169.254.169.254"], ["::127.0.0.1"], ["::a00:1"],
    ["::ffff:0:192.168.0.1"], ["[::ffff:127.0.0.1]"],
  ])("judges IPv4-mapped and -compatible %s by the IPv4 address inside", (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each([[publicV4], ["8.8.8.8"], ["1.1.1.1"], ["172.32.0.1"], ["100.128.0.1"], ["::ffff:8.8.8.8"], ["::ffff:808:808"], [publicV6], ["2a00:1450:4001:80b::200e"]])(
    "lets the public address %s through", (address) => {
      expect(isPublicAddress(address)).toBe(true);
    },
  );

  it("refuses what is not an address", () => {
    expect(isPublicAddress("przepisy.example")).toBe(false);
    expect(isPublicAddress("")).toBe(false);
    expect(isPublicAddress("1.2.3")).toBe(false);
  });

  it("finds the IPv4 address inside mapped, compatible and translated forms only", () => {
    expect(embeddedIpv4("::ffff:1.2.3.4")).toBe("1.2.3.4");
    expect(embeddedIpv4("::ffff:102:304")).toBe("1.2.3.4");
    expect(embeddedIpv4("::1.2.3.4")).toBe("1.2.3.4");
    expect(embeddedIpv4("::ffff:0:1.2.3.4")).toBe("1.2.3.4");
    expect(embeddedIpv4("2001:db8::1.2.3.4")).toBeNull();
  });
});

describe("checkPageUrl", () => {
  it.each([
    ["", "invalid_url"], ["przepis bez adresu", "invalid_url"], ["ftp://przepisy.example/a", "invalid_url"], ["file:///etc/passwd", "invalid_url"],
    ["javascript:alert(1)", "invalid_url"], ["https://ala:haslo@przepisy.example/", "invalid_url"], ["https://ala@przepisy.example/", "invalid_url"],
    [`https://przepisy.example/${"a".repeat(2000)}`, "invalid_url"],
    ["http://przepisy.example:8080/", "blocked_address"], ["https://przepisy.example:80/", "blocked_address"], ["http://przepisy.example:443/", "blocked_address"],
    ["http://127.0.0.1/", "blocked_address"], ["http://2130706433/", "blocked_address"], ["http://0x7f.1/", "blocked_address"],
    ["http://[::1]/", "blocked_address"], ["http://[::ffff:127.0.0.1]/", "blocked_address"], ["http://169.254.169.254/latest/meta-data/", "blocked_address"],
    ["http://10.0.0.1/", "blocked_address"], ["http://0.0.0.0/", "blocked_address"],
  ])("refuses %s (%s)", (url, code) => {
    expect(() => checkPageUrl(url)).toThrowError(expect.objectContaining({ code }));
  });

  it("accepts public http and https links with their default ports", () => {
    expect(checkPageUrl(" https://Przepisy.Example/zupa?porcje=4#krok ").href).toBe("https://przepisy.example/zupa?porcje=4#krok");
    expect(checkPageUrl("http://przepisy.example:80/").href).toBe("http://przepisy.example/");
    expect(checkPageUrl("https://przepisy.example:443/").href).toBe("https://przepisy.example/");
    expect(checkPageUrl(`http://${publicV4}/`).hostname).toBe(publicV4);
    expect(checkPageUrl(`https://[${publicV6}]/`).hostname).toBe(`[${publicV6}]`);
  });
});

type FakeAnswer = { status?: number; headers?: Record<string, string>; body?: string | Uint8Array | Uint8Array[] };

function answer({ status = 200, headers = { "content-type": "text/html; charset=utf-8" }, body = "<html></html>" }: FakeAnswer = {}): TransportResponse {
  const chunks = Array.isArray(body) ? body : [typeof body === "string" ? new TextEncoder().encode(body) : body];
  return {
    status,
    headers,
    body: (async function* () {
      for (const chunk of chunks) yield chunk;
    })(),
    close: vi.fn(),
  };
}

/** A fake web: host → address, URL → answer. Records every connection. */
function fakeWeb(pages: Record<string, FakeAnswer | (() => Promise<TransportResponse>)>, dns: Record<string, string[]> = {}) {
  const connections: { url: string; address: string; headers: Record<string, string> }[] = [];
  const resolve: ResolveHost = vi.fn(async (host: string) => (dns[host] ?? [publicV4]).map((address) => ({ address, family: address.includes(":") ? 6 as const : 4 as const })));
  const transport: Transport = vi.fn(async ({ url, address, headers }) => {
    connections.push({ url: url.href, address, headers });
    const page = pages[url.href];
    if (!page) return answer({ status: 404 });
    return typeof page === "function" ? page() : answer(page);
  });
  return { resolve, transport, connections };
}

const failsWith = (promise: Promise<unknown>, code: string) => expect(promise).rejects.toMatchObject({ name: "SafeFetchError", code });

describe("fetchPublicPage", () => {
  it("fetches a page from the checked address with a generic client and no cookies", async () => {
    const web = fakeWeb({ "https://przepisy.example/zupa": { body: "<h1>Zupa</h1>" } });
    const page = await fetchPublicPage("https://przepisy.example/zupa", web);
    expect(page).toEqual({ url: "https://przepisy.example/zupa", html: "<h1>Zupa</h1>" });
    expect(web.connections).toHaveLength(1);
    expect(web.connections[0].address).toBe(publicV4);
    expect(web.connections[0].headers["user-agent"]).toMatch(/^Mozilla\/5\.0 \(compatible; LifeOS/);
    expect(Object.keys(web.connections[0].headers).map((name) => name.toLowerCase())).not.toContain("cookie");
  });

  it("refuses a host when any of its addresses is private, before connecting", async () => {
    const web = fakeWeb({}, { "przepisy.example": [publicV4, "10.0.0.5"] });
    await failsWith(fetchPublicPage("https://przepisy.example/", web), "blocked_address");
    expect(web.transport).not.toHaveBeenCalled();
    const loopback = fakeWeb({}, { "localhost.example": ["::1"] });
    await failsWith(fetchPublicPage("https://localhost.example/", loopback), "blocked_address");
  });

  it("refuses an IP address in the URL without asking DNS", async () => {
    const web = fakeWeb({});
    await failsWith(fetchPublicPage("http://192.168.0.1/admin", web), "blocked_address");
    expect(web.resolve).not.toHaveBeenCalled();
  });

  it("follows up to five redirects, each checked again, and resolves relative ones", async () => {
    const web = fakeWeb({
      "http://przepisy.example/a": { status: 301, headers: { location: "https://przepisy.example/b" } },
      "https://przepisy.example/b": { status: 302, headers: { location: "/c?x=1" } },
      "https://przepisy.example/c?x=1": { status: 307, headers: { location: "https://inny.example/d" } },
      "https://inny.example/d": { status: 200, body: "ok" },
    }, { "inny.example": [publicV6] });
    const page = await fetchPublicPage("http://przepisy.example/a", web);
    expect(page.url).toBe("https://inny.example/d");
    expect(web.connections.map(({ address }) => address)).toEqual([publicV4, publicV4, publicV4, publicV6]);
  });

  it("stops after five redirects", async () => {
    const pages = Object.fromEntries(Array.from({ length: 7 }, (_, index) => [
      `https://przepisy.example/${index}`, { status: 302, headers: { location: `/${index + 1}` } },
    ]));
    const web = fakeWeb(pages);
    await failsWith(fetchPublicPage("https://przepisy.example/0", web), "too_many_redirects");
    expect(web.connections).toHaveLength(6);
  });

  it.each([
    ["http://127.0.0.1/", "blocked_address"], ["http://[::1]/", "blocked_address"], ["http://przepisy.example:22/", "blocked_address"],
    ["file:///etc/passwd", "invalid_url"], ["https://wewnetrzny.example/", "blocked_address"],
  ])("refuses a redirect to %s", async (location, code) => {
    const web = fakeWeb({ "https://przepisy.example/": { status: 302, headers: { location } } }, { "wewnetrzny.example": ["172.17.0.2"] });
    await failsWith(fetchPublicPage("https://przepisy.example/", web), code);
    expect(web.connections).toHaveLength(1);
  });

  it("refuses a page over the size limit by its declared length and while streaming", async () => {
    const declared = fakeWeb({ "https://przepisy.example/": { headers: { "content-type": "text/html", "content-length": "3000" }, body: "" } });
    await failsWith(fetchPublicPage("https://przepisy.example/", { ...declared, maxBytes: 2000 }), "too_large");
    const chunk = new Uint8Array(800).fill(97);
    const streamed = fakeWeb({ "https://przepisy.example/": { headers: { "content-type": "text/html" }, body: [chunk, chunk, chunk] } });
    await failsWith(fetchPublicPage("https://przepisy.example/", { ...streamed, maxBytes: 2000 }), "too_large");
  });

  it.each([["application/pdf"], ["image/jpeg"], ["application/json"], [""]])("refuses content of type %j", async (type) => {
    const web = fakeWeb({ "https://przepisy.example/": { headers: type ? { "content-type": type } : {} } });
    await failsWith(fetchPublicPage("https://przepisy.example/", web), "not_html");
  });

  it("accepts XHTML", async () => {
    const web = fakeWeb({ "https://przepisy.example/": { headers: { "content-type": "application/xhtml+xml" }, body: "<html/>" } });
    expect((await fetchPublicPage("https://przepisy.example/", web)).html).toBe("<html/>");
  });

  it.each([[404], [500], [403], [304]])("reports HTTP %s as http_error", async (status) => {
    const web = fakeWeb({ "https://przepisy.example/": { status } });
    await failsWith(fetchPublicPage("https://przepisy.example/", web), "http_error");
  });

  it("decodes the charset from the header, then from <meta>, else UTF-8", async () => {
    // "Żurek" in windows-1250: Ż = 0xAF.
    const cp1250 = Uint8Array.from([0xaf, 0x75, 0x72, 0x65, 0x6b]);
    const fromHeader = fakeWeb({ "https://przepisy.example/": { headers: { "content-type": "text/html; charset=windows-1250" }, body: cp1250 } });
    expect((await fetchPublicPage("https://przepisy.example/", fromHeader)).html).toBe("Żurek");
    const meta = new Uint8Array([...new TextEncoder().encode('<meta charset="iso-8859-2">'), 0xac, 0x72, 0xf3, 0x64, 0xb3, 0x6f]);
    const fromMeta = fakeWeb({ "https://przepisy.example/": { headers: { "content-type": "text/html" }, body: meta } });
    expect((await fetchPublicPage("https://przepisy.example/", fromMeta)).html).toBe('<meta charset="iso-8859-2">Źródło');
    const unknown = fakeWeb({ "https://przepisy.example/": { headers: { "content-type": "text/html; charset=nie-ma-takiego" }, body: "Żurek" } });
    expect((await fetchPublicPage("https://przepisy.example/", unknown)).html).toBe("Żurek");
  });

  it("gives up after the deadline, also while DNS hangs", async () => {
    const slowDns = { resolve: () => new Promise<never>(() => {}), transport: vi.fn() };
    await failsWith(fetchPublicPage("https://przepisy.example/", { ...slowDns, timeoutMs: 30 }), "timeout");
    expect(slowDns.transport).not.toHaveBeenCalled();
    const slowPage = fakeWeb({ "https://przepisy.example/": () => new Promise<never>(() => {}) });
    await failsWith(fetchPublicPage("https://przepisy.example/", { ...slowPage, timeoutMs: 30 }), "timeout");
  });

  it("stops when the person's request is aborted", async () => {
    const controller = new AbortController();
    const web = fakeWeb({ "https://przepisy.example/": () => new Promise<never>((_, reject) => {
      controller.signal.addEventListener("abort", () => reject(new Error("aborted")));
    }) });
    const pending = fetchPublicPage("https://przepisy.example/", { ...web, signal: controller.signal });
    controller.abort();
    await failsWith(pending, "network");
  });

  it("reports DNS failures as network errors", async () => {
    const web = { resolve: async () => { throw new Error("ENOTFOUND"); }, transport: vi.fn() };
    await failsWith(fetchPublicPage("https://nie-istnieje.example/", web), "network");
  });

  it("is a SafeFetchError with a Polish message only through the code", async () => {
    const error = await fetchPublicPage("ftp://x").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(SafeFetchError);
  });
});

describe("requestPinned (the real transport)", () => {
  let server: Server;
  let port: number;
  let seen: IncomingHttpHeaders[] = [];

  beforeAll(async () => {
    server = createServer((request, response) => {
      seen.push(request.headers);
      if (request.url === "/gzip") {
        response.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-encoding": "gzip" });
        response.end(gzipSync("<p>Spakowany żurek</p>"));
        return;
      }
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end("<p>Przepis próbny</p>");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  // The made-up host does not exist in DNS: the request reaches the server only through the pinned address.
  const localTransport: Transport = (request) => requestPinned({ ...request, address: "127.0.0.1", family: 4 }, { port });
  const publicDns: ResolveHost = async () => [{ address: publicV4, family: 4 }];

  it("connects to the pinned address and keeps the page's host in the Host header", async () => {
    seen = [];
    const page = await fetchPublicPage("http://przepisy-nieistniejace.test/zupa", { resolve: publicDns, transport: localTransport });
    expect(page.html).toBe("<p>Przepis próbny</p>");
    expect(seen[0].host).toBe("przepisy-nieistniejace.test");
    expect(seen[0].cookie).toBeUndefined();
  });

  it("undoes gzip", async () => {
    const page = await fetchPublicPage("http://przepisy-nieistniejace.test/gzip", { resolve: publicDns, transport: localTransport });
    expect(page.html).toBe("<p>Spakowany żurek</p>");
  });
});
