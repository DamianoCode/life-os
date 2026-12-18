import { describe, expect, it } from "vitest";
import { loginPath, safeReturnPath } from "../../src/lib/return-path";
import {
  autoReadAllowed, firstWebAddress, isWebAddress, linkParam, pickSharedLink, sharedFieldMaxChars, sharedLinkMaxChars,
  sharedLinkRedirect,
} from "../../src/modules/kitchen/link/shared";

describe("pickSharedLink", () => {
  it("prefers url, then the first address in text, then in title", () => {
    expect(pickSharedLink({ url: "https://a.example/x", text: "https://b.example/y", title: "https://c.example/z" })).toBe("https://a.example/x");
    expect(pickSharedLink({ url: "", text: "Naleśniki https://b.example/y", title: "https://c.example/z" })).toBe("https://b.example/y");
    expect(pickSharedLink({ url: null, text: "Bez adresu", title: "Gulasz https://c.example/z" })).toBe("https://c.example/z");
  });

  it("reads Chrome on Android's text: page title and address together", () => {
    expect(pickSharedLink({ text: "Naleśniki z serem - Kwestia Smaku\nhttps://www.kwestiasmaku.com/przepis/nalesniki" }))
      .toBe("https://www.kwestiasmaku.com/przepis/nalesniki");
    expect(pickSharedLink({ text: "Zobacz: https://przepisy.example/zupa?porcje=4&x=1." })).toBe("https://przepisy.example/zupa?porcje=4&x=1");
    expect(pickSharedLink({ text: "(https://przepisy.example/zupa)" })).toBe("https://przepisy.example/zupa");
    expect(pickSharedLink({ text: "https://pl.wikipedia.org/wiki/Bigos_(potrawa)" })).toBe("https://pl.wikipedia.org/wiki/Bigos_(potrawa)");
    expect(pickSharedLink({ text: "HTTPS://PRZEPISY.EXAMPLE/Zupa" })).toBe("HTTPS://PRZEPISY.EXAMPLE/Zupa");
  });

  it("keeps positions right after letters whose lowercase is longer", () => {
    expect(pickSharedLink({ text: "İmam bayıldı İİİ https://przepisy.example/imam" })).toBe("https://przepisy.example/imam");
  });

  it("takes the first of several addresses", () => {
    expect(pickSharedLink({ text: "https://pierwszy.example/a i https://drugi.example/b" })).toBe("https://pierwszy.example/a");
  });

  it("finds no link in text without an address, or with other schemes only", () => {
    expect(pickSharedLink({ title: "Naleśniki", text: "Babcine naleśniki, http bez adresu, httpx://x" })).toBeNull();
    expect(pickSharedLink({ url: "javascript:alert(1)", text: "javascript:alert(1)//https" })).toBeNull();
    expect(pickSharedLink({ text: "file:///etc/passwd data:text/html,x ftp://x.example/" })).toBeNull();
    expect(pickSharedLink({ text: "https:// http://" })).toBeNull();
    expect(pickSharedLink({})).toBeNull();
  });

  it("skips a broken address and takes the next one", () => {
    expect(pickSharedLink({ text: "https://[zly http://dobry.example/ok" })).toBe("http://dobry.example/ok");
  });

  it("looks only at the first 4 KB of a field and never returns an address cut by that limit", () => {
    const filler = "a ".repeat(sharedFieldMaxChars);
    expect(pickSharedLink({ text: `${filler}https://za-daleko.example/` })).toBeNull();
    const cut = `${"x ".repeat((sharedFieldMaxChars - 30) / 2)}https://przepisy.example/${"d".repeat(100)}`;
    expect(pickSharedLink({ text: cut })).toBeNull();
  });

  it("refuses a link longer than the field allows", () => {
    expect(pickSharedLink({ text: `https://przepisy.example/${"a".repeat(sharedLinkMaxChars)}` })).toBeNull();
    const longest = `https://przepisy.example/${"a".repeat(sharedLinkMaxChars - 25)}`;
    expect(longest).toHaveLength(sharedLinkMaxChars);
    expect(pickSharedLink({ text: longest })).toBe(longest);
  });

  it("stays fast on a hostile long line", () => {
    const hostile = "http".repeat(200_000) + "https://".repeat(50_000) + "(".repeat(100_000);
    const started = performance.now();
    expect(firstWebAddress(hostile)).toBeNull();
    expect(pickSharedLink({ url: hostile, text: hostile, title: hostile })).toBeNull();
    expect(performance.now() - started).toBeLessThan(200);
  });
});

describe("sharedLinkRedirect", () => {
  it("leads to Nowy przepis with the link, encoded", () => {
    expect(sharedLinkRedirect({ text: "Naleśniki https://example.test/x?a=1&b=2" }))
      .toBe("/przepisy/nowy?link=https%3A%2F%2Fexample.test%2Fx%3Fa%3D1%26b%3D2");
  });

  it("without a link leads to Nowy przepis with the note", () => {
    expect(sharedLinkRedirect({ title: "Coś", text: "bez linku" })).toBe("/przepisy/nowy?bez-linku=1");
  });
});

describe("linkParam and isWebAddress", () => {
  it("takes the first value, trimmed, within the limit", () => {
    expect(linkParam(" https://a.example/ ")).toBe("https://a.example/");
    expect(linkParam(["https://a.example/", "https://b.example/"])).toBe("https://a.example/");
    expect(linkParam(undefined)).toBe("");
    expect(linkParam("x".repeat(sharedLinkMaxChars + 1))).toBe("");
  });

  it("accepts only absolute http(s) addresses", () => {
    expect(isWebAddress("https://a.example/x")).toBe(true);
    expect(isWebAddress("http://a.example")).toBe(true);
    for (const value of ["", "javascript:alert(1)", "/przepisy", "a.example/x", "file:///etc/passwd", "data:text/html,x"]) {
      expect(isWebAddress(value), value).toBe(false);
    }
  });
});

describe("autoReadAllowed", () => {
  const headers = (values: Record<string, string>) => new Headers(values);
  const navigation = { "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" };

  it("reads on its own only for a page load the browser made itself", () => {
    expect(autoReadAllowed(headers({ ...navigation, "sec-fetch-site": "none" }))).toBe(true);
  });

  it("only fills the field from another site, the app itself, or without the header", () => {
    for (const site of ["cross-site", "same-site", "same-origin", "NONE", ""]) {
      expect(autoReadAllowed(headers({ ...navigation, "sec-fetch-site": site })), site).toBe(false);
    }
    expect(autoReadAllowed(headers(navigation))).toBe(false);
    expect(autoReadAllowed(headers({}))).toBe(false);
  });

  it("does not read for in-app fetches or frames", () => {
    expect(autoReadAllowed(headers({ "sec-fetch-site": "none", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" }))).toBe(false);
    expect(autoReadAllowed(headers({ "sec-fetch-site": "none", "sec-fetch-mode": "navigate", "sec-fetch-dest": "iframe" }))).toBe(false);
  });
});

describe("safeReturnPath", () => {
  it("keeps Nowy przepis with its query, including an encoded link with its own query", () => {
    const path = "/przepisy/nowy?dom=abc&link=https%3A%2F%2Fexample.test%2Fx%3Fa%3D1%26b%3D2";
    expect(safeReturnPath(path)).toBe(path);
    expect(safeReturnPath("/przepisy/nowy")).toBe("/przepisy/nowy");
    // The login link round-trips through the query.
    const login = new URL(loginPath(path), "http://localhost");
    expect(safeReturnPath(login.searchParams.get("powrot"))).toBe(path);
  });

  it("refuses other sites and anything that could become one", () => {
    for (const value of [
      "https://zly.example/przepisy/nowy", "//zly.example/przepisy/nowy", "/\\zly.example", "/\tzly.example", "\\\\zly.example",
      "/przepisy/nowy\n", " /przepisy/nowy", "przepisy/nowy", "javascript:alert(1)", "/%2F%2Fzly.example",
    ]) {
      expect(safeReturnPath(value), JSON.stringify(value)).toBeNull();
    }
  });

  it("refuses pages that are not on the list, and non-strings", () => {
    expect(safeReturnPath("/")).toBeNull();
    expect(safeReturnPath("/przepisy")).toBeNull();
    expect(safeReturnPath("/gospodarstwo")).toBeNull();
    expect(safeReturnPath("/przepisy/nowy/../../gospodarstwo")).toBeNull();
    expect(safeReturnPath(["/przepisy/nowy"])).toBeNull();
    expect(safeReturnPath(undefined)).toBeNull();
    expect(safeReturnPath(`/przepisy/nowy?link=${"a".repeat(5000)}`)).toBeNull();
  });

  it("drops the fragment", () => {
    expect(safeReturnPath("/przepisy/nowy?link=x#link")).toBe("/przepisy/nowy?link=x");
  });
});
