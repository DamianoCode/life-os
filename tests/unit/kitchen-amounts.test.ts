import { describe, expect, it } from "vitest";
import { compareNeeds, coverageOf, stockByProduct, type Need, type StockBatch } from "../../src/modules/kitchen/amounts";
import { densityOf } from "../../src/modules/kitchen/density";
import { purchaseAmount, readable } from "../../src/modules/kitchen/units";

const need = (name: string, quantity: number | null, unit: Need["unit"] = null): Need => ({ name, quantity, unit });
const has = (name: string, quantity: number, unit: StockBatch["unit"] = null, size?: [number, NonNullable<StockBatch["packageUnit"]>]): StockBatch =>
  ({ name, quantity, unit, packageQuantity: size?.[0] ?? null, packageUnit: size?.[1] ?? null });
const compare = (one: Need, ...batches: StockBatch[]) => compareNeeds([one], stockByProduct(batches))[0];
/** What is there, what is missing, what each batch gives, and the verdict. */
const brief = (one: Need, ...batches: StockBatch[]) => {
  const answer = compare(one, ...batches);
  return answer.kind === "incomparable" ? [answer.kind, answer.reason, coverageOf(answer)]
    : [answer.kind, answer.available, answer.missing, answer.uses.map(({ quantity }) => quantity), coverageOf(answer)];
};

describe("exact amounts", () => {
  it.each([
    ["grams in a kilogram", need("mąki", 500, "g"), has("mąka", 1, "kg"), ["exact", 1000, 0, [0.5], "enough"]],
    ["half a litre in two", need("mleko", 500, "ml"), has("mleko", 2, "l"), ["exact", 2000, 0, [0.5], "enough"]],
    ["too little", need("mąka", 0.5, "kg"), has("mąka", 200, "g"), ["exact", 0.2, 0.3, [200], "short"]],
    ["a part of a package", need("ryżu", 300, "g"), has("ryż", 2, "opak", [500, "g"]), ["exact", 1000, 0, [0.6], "enough"]],
    ["a carton counted in pieces", need("mleko", 1.5, "l"), has("mleko", 2, "szt", [1, "l"]), ["exact", 2, 0, [1.5], "enough"]],
    ["eggs in a box", need("jajka", 3), has("jajka", 1, "opak", [10, "szt"]), ["exact", 10, 0, [0.3], "enough"]],
    ["packages by count", need("drożdże", 1, "opak"), has("drożdże", 2, "opak", [7, "g"]), ["exact", 2, 0, [1], "enough"]],
    ["a number is a number of pieces", need("jajek", 3, "szt"), has("jajka", 10), ["exact", 10, 0, [3], "enough"]],
    ["spoons of oil", need("oliwy", 2, "lyzka"), has("oliwa", 0.5, "l"), ["exact", 33.333, 0, [0.03], "enough"]],
    ["a glass is 250 ml", need("mleka", 1, "szklanka"), has("mleko", 200, "ml"), ["exact", 0.8, 0.2, [200], "short"]],
  ] as const)("%s", (_, one, batch, expected) => expect(brief(one, batch)).toEqual(expected));

  it("has nothing of a product that is not there or ran out", () => {
    expect(brief(need("ryż", 100, "g"))).toEqual(["exact", 0, 100, [], "none"]);
    expect(brief(need("ryż", 100, "g"), has("ryż", 0, "kg"), has("mąka", 1, "kg"))).toEqual(["exact", 0, 100, [], "none"]);
  });
});

describe("weight against volume", () => {
  it("is approximate, by the product's density", () => {
    expect(brief(need("mąki pszennej", 1, "szklanka"), has("mąka pszenna", 1, "kg"))).toEqual(["approximate", 6.25, 0, [0.163], "enough"]);
    expect(brief(need("masła", 2, "lyzka"), has("masło", 1, "opak", [200, "g"]))).toEqual(["approximate", 14, 0, [0.143], "enough"]);
    expect(brief(need("oliwa", 200, "g"), has("oliwa", 100, "ml"))).toEqual(["approximate", 92, 108, [100], "short"]);
  });

  it("never rounds too little up to the whole need", () => {
    expect(brief(need("mąka", 2, "szklanka"), has("mąka", 310, "g"))).toEqual(["approximate", 1.91, 0.25, [310], "short"]);
  });

  it("does not guess a product without a listed density", () => {
    expect(brief(need("mleko w proszku", 2, "lyzka"), has("mleko w proszku", 500, "g"))).toEqual(["incomparable", "units", "unknown"]);
    expect(densityOf("ryż dmuchany")).toBeNull();
  });

  it("knows a product under its grade", () => {
    expect(densityOf("mąka pszenna typ 450")).toBe(densityOf("mąki"));
    expect(densityOf("mleko 3,2%")).toBe(1.03);
  });
});

describe("what cannot be compared", () => {
  it.each([
    ["a package of an unknown size", need("ryż", 300, "g"), has("ryż", 2, "opak"), "package-size"],
    ["pieces against grams", need("mąka", 200, "g"), has("mąka", 3), "package-size"],
    ["eggs in a box nobody counted", need("jajka", 3), has("jajka", 1, "opak"), "package-size"],
    ["grams against pieces", need("cebula", 2, "szt"), has("cebula", 1, "kg"), "units"],
    ["a package against grams", need("makaron", 1, "opak"), has("makaron", 500, "g"), "units"],
    ["cloves against heads", need("ząbki czosnku", 2), has("czosnek", 2), "units"],
  ] as const)("%s is never enough", (_, one, batch, reason) => expect(brief(one, batch)).toEqual(["incomparable", reason, "unknown"]));

  it("takes any stock for „do smaku” and a pinch", () => {
    expect(brief(need("sól", null), has("sól", 1, "opak"))).toEqual(["incomparable", "no-amount", "enough"]);
    expect(brief(need("soli", 1, "szczypta"), has("sól", 1, "kg"))).toEqual(["incomparable", "no-amount", "enough"]);
    expect(brief(need("sól", null))).toEqual(["incomparable", "no-amount", "none"]);
  });
});

describe("several batches", () => {
  it("adds up what can be compared and names the rest", () => {
    const unsized = has("ryż", 1, "opak");
    const answer = compare(need("ryż", 800, "g"), has("ryż", 0.2, "kg"), unsized, has("ryż", 1, "opak", [500, "g"]));
    expect(answer).toMatchObject({ kind: "exact", available: 700, missing: 100, uncompared: [unsized] });
    // It may well be enough, so nobody says it is too little.
    expect(coverageOf(answer)).toBe("unknown");
    expect(coverageOf(compare(need("ryż", 700, "g"), has("ryż", 0.2, "kg"), unsized, has("ryż", 1, "opak", [500, "g"])))).toBe("enough");
  });

  it("takes from the batches in the order given", () => {
    expect(brief(need("ryż", 400, "g"), has("ryż", 1, "opak", [300, "g"]), has("ryż", 1, "kg"))).toEqual(["exact", 1300, 0, [1, 0.1], "enough"]);
  });

  it("gives one stock out once", () => {
    const stock = stockByProduct([has("mąka", 1, "opak", [500, "g"])]);
    const answers = compareNeeds([need("mąka", 300, "g"), need("mąki", 300, "g")], stock);
    expect(answers.map((answer) => answer.kind === "exact" && [answer.available, answer.missing])).toEqual([[500, 0], [200, 100]]);
    // The stock itself stays as it was.
    expect(brief(need("mąka", 500, "g"), ...stock.get("maka")!.batches)[2]).toBe(0);
  });

  it("does not lose the last third of a package to rounding", () => {
    expect(coverageOf(compare(need("ryż", 100, "g"), has("ryż", 0.333, "opak", [300, "g"])))).toBe("enough");
    expect(coverageOf(compare(need("ryż", 100, "g"), has("ryż", 0.33, "opak", [300, "g"])))).toBe("short");
  });
});

describe("amounts as people say and buy them", () => {
  it("says kilograms and litres from a thousand up", () => {
    expect(readable(1000, "g")).toEqual({ quantity: 1, unit: "kg" });
    expect(readable(0.3, "l")).toEqual({ quantity: 300, unit: "ml" });
    expect(readable(1000.5, "g")).toEqual({ quantity: 1000.5, unit: "g" });
    expect(readable(3, "opak")).toEqual({ quantity: 3, unit: "opak" });
  });

  it.each([
    [1.17, "szt", 2], [2, "szt", 2], [0.6, "opak", 1], [4.5, null, 5], [0.833, "kg", 0.85], [0.125, "kg", 0.125], [1.01, "kg", 1.05], [2, "l", 2],
    [333, "ml", 350], [42, "g", 45], [7, "g", 7], [0.4, "g", 1], [1.2, "lyzka", 1.5], [0.77, "szklanka", 1],
  ] as const)("%s %s is bought as %s", (quantity, unit, bought) => expect(purchaseAmount(quantity, unit)).toBe(bought));

  it("never proposes less than what is missing", () => {
    for (const unit of ["g", "kg", "ml", "l", "szt", "opak", "lyzka", null] as const) {
      for (let quantity = 0.001; quantity < 3000; quantity = quantity * 1.37 + 0.001) {
        const amount = Math.round(quantity * 1000) / 1000;
        expect(purchaseAmount(amount, unit)).toBeGreaterThanOrEqual(amount);
      }
    }
  });
});
