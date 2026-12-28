import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { parseTheme, themeFromCookies } from "../../src/lib/theme";
import { proxy } from "../../src/proxy";

describe("the chosen theme", () => {
  it("is one of the two, anything else means the system's", () => {
    expect(["light", "dark", "", "ciemny", undefined, null, ["dark"]].map(parseTheme)).toEqual(["light", "dark", null, null, null, null, null]);
  });

  it("is found among the page's cookies", () => {
    expect(themeFromCookies("a=1; life-os-motyw=dark; b=2")).toBe("dark");
    expect(themeFromCookies("x-life-os-motyw=dark; life-os-motyw=<script>")).toBeNull();
    expect(themeFromCookies("")).toBeNull();
  });
});

describe("the life of the cookie", () => {
  const visit = (cookie: string, { method = "GET", dest = "document" } = {}) =>
    proxy(new NextRequest("http://localhost/konto", { method, headers: { cookie, "Sec-Fetch-Dest": dest } })).cookies.get("life-os-motyw");

  it("starts again with a page the person opens", () => {
    expect(visit("life-os-motyw=dark")).toMatchObject({ value: "dark", path: "/", maxAge: 34_560_000, sameSite: "lax" });
  });

  it("never overwrites a choice being made and never writes a value that is not a theme", () => {
    expect(visit("life-os-motyw=dark", { method: "POST" })).toBeUndefined();
    expect(visit("life-os-motyw=dark", { dest: "empty" })).toBeUndefined();
    expect(visit("life-os-motyw=x")).toBeUndefined();
    expect(visit("")).toBeUndefined();
  });
});
