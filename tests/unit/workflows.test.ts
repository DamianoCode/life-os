import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("GitHub workflows", () => {
  it("use actions pinned to a full commit", () => {
    const folder = ".github/workflows";
    const used = readdirSync(folder).flatMap((file) => [...readFileSync(`${folder}/${file}`, "utf8").matchAll(/^\s*-?\s*uses:\s*(\S+)/gm)].map(([, action]) => action));
    expect(used.length).toBeGreaterThan(0);
    expect(used.filter((action) => !/@[0-9a-f]{40}$/.test(action))).toEqual([]);
  });
});
