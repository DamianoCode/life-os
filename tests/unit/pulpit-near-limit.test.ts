import { describe, expect, it } from "vitest";
import { categoriesNearLimit } from "../../src/app/_pulpit/near-limit";

const row = (category: "housing" | "bills" | "food" | "transport" | "other", limit: number, spent: number) =>
  ({ category, limit: BigInt(limit), spent: BigInt(spent) });

describe("categoriesNearLimit", () => {
  it("ranks over limit, then used up, then by share, at most three", () => {
    const ranked = categoriesNearLimit([
      row("housing", 100_000, 50_000),
      row("bills", 20_000, 20_000),
      row("food", 60_000, 66_000),
      row("transport", 10_000, 9_000),
      row("other", 10_000, 1_000),
    ]);
    expect(ranked.map(({ category, tone }) => [category, tone])).toEqual([
      ["food", "over"], ["bills", "full"], ["transport", "near"],
    ]);
    expect(ranked[0].remaining).toBe(-6_000n);
  });

  it("marks the near-limit threshold at 85%", () => {
    expect(categoriesNearLimit([row("food", 10_000, 8_499)])[0].tone).toBe("ok");
    expect(categoriesNearLimit([row("food", 10_000, 8_500)])[0].tone).toBe("near");
  });

  it("skips categories without a limit or without spending", () => {
    expect(categoriesNearLimit([row("food", 0, 5_000), row("bills", 10_000, 0)])).toEqual([]);
  });

  it("breaks ties in share by the smaller amount left", () => {
    const ranked = categoriesNearLimit([row("housing", 200_000, 100_000), row("food", 2_000, 1_000)], 2);
    expect(ranked.map(({ category }) => category)).toEqual(["food", "housing"]);
  });

  it("honours the limit", () => {
    expect(categoriesNearLimit([row("food", 100, 90), row("bills", 100, 80)], 1)).toHaveLength(1);
    expect(categoriesNearLimit([row("food", 100, 90)], 0)).toEqual([]);
  });
});
