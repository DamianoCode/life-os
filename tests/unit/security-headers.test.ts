import { describe, expect, it } from "vitest";
import { contentSecurityPolicy, servedOverHttps } from "../../src/lib/security-headers";

const directives = (policy: string) => new Map(policy.split("; ").map((part) => {
  const [name, ...values] = part.split(" ");
  return [name, values] as const;
}));

describe("contentSecurityPolicy", () => {
  it("allows the app's own scripts and the nonce, never inline scripts or eval, in production", () => {
    const policy = directives(contentSecurityPolicy({ nonce: "abc", dev: false, https: true }));
    expect(policy.get("script-src")).toEqual(["'self'", "'nonce-abc'"]);
    expect(policy.get("connect-src")).toEqual(["'self'"]);
    expect(policy.get("worker-src")).toEqual(["'self'"]);
    expect(policy.get("frame-ancestors")).toEqual(["'none'"]);
    expect(policy.has("upgrade-insecure-requests")).toBe(true);
  });

  it("adds what `next dev` needs only there, and upgrades requests only over HTTPS", () => {
    const policy = directives(contentSecurityPolicy({ nonce: "abc", dev: true, https: false }));
    expect(policy.get("script-src")).toContain("'unsafe-eval'");
    expect(policy.get("connect-src")).toContain("ws:");
    expect(policy.has("upgrade-insecure-requests")).toBe(false);
  });
});

describe("servedOverHttps", () => {
  it("is true only for a production server with an https:// public address", () => {
    expect(servedOverHttps("https://life.example.test", true)).toBe(true);
    expect(servedOverHttps("https://life.example.test", false)).toBe(false);
    expect(servedOverHttps("http://localhost:3000", true)).toBe(false);
    expect(servedOverHttps(undefined, true)).toBe(false);
  });
});
