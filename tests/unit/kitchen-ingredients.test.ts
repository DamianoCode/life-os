import { describe, expect, it } from "vitest";
import { formatQuantity, parseIngredientLine, parseIngredientList, roundQuantity, scaleIngredients } from "../../src/modules/kitchen/ingredients";

const parsed = (quantity: number | null, unit: string | null, name: string, note: string | null = null) => ({ quantity, unit, name, note });

describe("parseIngredientLine", () => {
  it.each([
    ["200 g mąki", parsed(200, "g", "mąki")],
    ["200g mąki", parsed(200, "g", "mąki")],
    ["0,5 kg ziemniaków", parsed(0.5, "kg", "ziemniaków")],
    ["0.5 kg ziemniaków", parsed(0.5, "kg", "ziemniaków")],
    ["1/2 szklanki mleka", parsed(0.5, "szklanka", "mleka")],
    ["1 1/2 łyżki cukru", parsed(1.5, "lyzka", "cukru")],
    ["½ łyżeczki soli", parsed(0.5, "lyzeczka", "soli")],
    ["1½ szklanki wody", parsed(1.5, "szklanka", "wody")],
    ["2 łyżki oliwy", parsed(2, "lyzka", "oliwy")],
    ["3 jajka", parsed(3, null, "jajka")],
    // Decagrams, as a deli counter counts, become grams in a quick add too.
    ["20 dag szynki", parsed(200, "g", "szynki")],
    ["szynka 20 dkg", parsed(200, "g", "szynka")],
    ["15 deko sera", parsed(150, "g", "sera")],
    ["sól do smaku", parsed(null, null, "sól", "do smaku")],
    ["szczypta pieprzu", parsed(1, "szczypta", "pieprzu")],
    ["1 opakowanie makaronu", parsed(1, "opak", "makaronu")],
    ["2 opak. makaronu", parsed(2, "opak", "makaronu")],
    ["2 ząbki czosnku", parsed(2, null, "ząbki czosnku")],
    ["mleko 2 l", parsed(2, "l", "mleko")],
    ["mleko 2l", parsed(2, "l", "mleko")],
    ["jajka 10", parsed(10, null, "jajka")],
    ["jajka x10", parsed(10, null, "jajka")],
    ["masło (miękkie)", parsed(null, null, "masło", "miękkie")],
    ["cebula, posiekana", parsed(null, null, "cebula", "posiekana")],
    ["1 cebula, drobno posiekana", parsed(1, null, "cebula", "drobno posiekana")],
    ["200 g masła (miękkiego), pokrojonego", parsed(200, "g", "masła", "miękkiego, pokrojonego")],
    ["- 200 g mąki", parsed(200, "g", "mąki")],
    ["• 2 łyżki oliwy", parsed(2, "lyzka", "oliwy")],
    ["1. 3 jajka", parsed(3, null, "jajka")],
    ["2) 1 szklanka mleka", parsed(1, "szklanka", "mleka")],
    ["2-3 ząbki czosnku", parsed(3, null, "ząbki czosnku")],
    ["  Mąka   pszenna  ", parsed(null, null, "Mąka pszenna")],
    ["mąka pszenna typ 650", parsed(null, null, "mąka pszenna typ 650")],
    ["500 g mąki typu 650", parsed(500, "g", "mąki typu 650")],
    ["sok 2 kartony", parsed(null, null, "sok 2 kartony")],
  ])("%s", (line, expected) => {
    expect(parseIngredientLine(line)).toEqual(expected);
  });

  it.each([
    ["3 łyżki", "lyzka"], ["5 łyżek", "lyzka"], ["1 łyżka", "lyzka"],
    ["2 łyżeczki", "lyzeczka"], ["5 łyżeczek", "lyzeczka"], ["1 łyżeczka", "lyzeczka"],
    ["2 szklanki", "szklanka"], ["5 szklanek", "szklanka"],
    ["2 opakowania", "opak"], ["1 opak", "opak"],
    ["2 sztuki", "szt"], ["1 sztuka", "szt"], ["4 szt.", "szt"],
    ["100 gram", "g"], ["100 gramów", "g"],
    ["1 kilogram", "kg"], ["2 kg", "kg"],
    ["100 mililitrów", "ml"], ["100 ml", "ml"],
    ["1 litr", "l"], ["2 litry", "l"], ["5 litrów", "l"], ["1 l", "l"],
    ["2 szczypty", "szczypta"],
  ])("reads the unit word in %s", (amount, unit) => {
    expect(parseIngredientLine(`${amount} cukru`)).toMatchObject({ unit, name: "cukru" });
  });

  it("converts dag and dkg to grams", () => {
    expect(parseIngredientLine("20 dag sera")).toEqual(parsed(200, "g", "sera"));
    expect(parseIngredientLine("15 dkg szynki")).toEqual(parsed(150, "g", "szynki"));
  });

  it("accepts unit words without diacritics", () => {
    expect(parseIngredientLine("2 lyzki oliwy")).toEqual(parsed(2, "lyzka", "oliwy"));
  });

  it("does not take a unit-like start of a longer word", () => {
    expect(parseIngredientLine("1 limonka")).toEqual(parsed(1, null, "limonka"));
    expect(parseIngredientLine("2 gruszki")).toEqual(parsed(2, null, "gruszki"));
  });

  it("returns null for blank lines and bare bullets", () => {
    expect(parseIngredientLine("")).toBeNull();
    expect(parseIngredientLine("   ")).toBeNull();
    expect(parseIngredientLine("- ")).toBeNull();
  });

  it("keeps a line that is only an amount as a name", () => {
    expect(parseIngredientLine("200 g")).toEqual(parsed(null, null, "200 g"));
  });
});

describe("parseIngredientList", () => {
  it("parses every non-blank line in order", () => {
    expect(parseIngredientList("200 g mąki\r\n\n  \n3 jajka\nsól do smaku\n")).toEqual([
      parsed(200, "g", "mąki"), parsed(3, null, "jajka"), parsed(null, null, "sól", "do smaku"),
    ]);
  });
});

describe("scaleIngredients", () => {
  const items = [
    { quantity: 250, unit: "g" as const, name: "mąki" },
    { quantity: 3, unit: null, name: "jajka" },
    { quantity: 0.5, unit: "szklanka" as const, name: "mleka" },
    { quantity: null, unit: null, name: "sól" },
    { quantity: 1, unit: "ml" as const, name: "ekstraktu" },
  ];

  it("scales known amounts and leaves unspecified ones", () => {
    expect(scaleIngredients(items, 4, 6).map(({ quantity }) => quantity)).toEqual([375, 4.5, 0.75, null, 2]);
  });

  it("rounds grams and millilitres to whole numbers and the rest to two decimals, never to zero", () => {
    expect(scaleIngredients(items, 3, 1).map(({ quantity }) => quantity)).toEqual([83, 1, 0.17, null, 1]);
    expect(scaleIngredients([{ quantity: 0.01, unit: "lyzeczka" as const }], 4, 1)[0].quantity).toBe(0.01);
  });

  it("keeps other fields and does not change the input", () => {
    const result = scaleIngredients(items, 2, 4);
    expect(result[0]).toEqual({ quantity: 500, unit: "g", name: "mąki" });
    expect(items[0].quantity).toBe(250);
  });

  it("rejects servings that are not positive", () => {
    expect(() => scaleIngredients(items, 0, 2)).toThrow(RangeError);
    expect(() => scaleIngredients(items, 2, -1)).toThrow(RangeError);
    expect(() => scaleIngredients(items, 2, Number.NaN)).toThrow(RangeError);
  });

  it("rounds a single value", () => {
    expect(roundQuantity(12.6, "g")).toBe(13);
    expect(roundQuantity(0.2, "ml")).toBe(1);
    expect(roundQuantity(1.236, "kg")).toBe(1.24);
    expect(roundQuantity(0.001, null)).toBe(0.01);
  });
});

describe("formatQuantity", () => {
  it.each([
    [1.5, "kg", "1,5 kg"],
    [200, "g", "200 g"],
    [0.25, "l", "0,25 l"],
    [3, null, "3"],
    [0.5, "szklanka", "½ szkl."],
    [1.5, "lyzka", "1½ łyż."],
    [0.75, "lyzeczka", "¾ łyżecz."],
    [0.33, "szklanka", "⅓ szkl."],
    [2, "lyzka", "2 łyż."],
    [0.5, null, "½"],
    [0.4, "szklanka", "0,4 szkl."],
    [1, "opak", "1 opak."],
    [2, "szt", "2 szt."],
    [1000, "g", "1000 g"],
    // Metric units to the gram or millilitre, without trailing zeros; fractions only for counted units.
    [0.535, "kg", "0,535 kg"],
    [0.001, "kg", "0,001 kg"],
    [1.235, "kg", "1,235 kg"],
    [0.25, "ml", "0,25 ml"],
    [0.333, "l", "0,333 l"],
    [0.5, "kg", "0,5 kg"],
    [0.333, "szklanka", "⅓ szkl."],
    [1.234, "szt", "1,23 szt."],
    [null, "szczypta", "szczypta"],
    [null, null, ""],
  ] as const)("%s %s → %s", (quantity, unit, expected) => {
    expect(formatQuantity(quantity, unit)).toBe(expected);
  });
});

describe("an ingredient line", () => {
  // One request may carry a million characters, and the server has one thread for everybody.
  it.each([")(", "(", ")", "( ", " x1", "a ", "1 1/", "1 i ", "½", ",", "do ", "1–1"])("of many %j is read in linear time", (piece) => {
    const line = piece.repeat(Math.ceil(300_000 / piece.length));
    const started = performance.now();
    for (const options of [{}, { recipeLine: true }, { preserveInvalidValues: true }]) parseIngredientLine(line, options);
    expect(performance.now() - started).toBeLessThan(3_000);
  });

  it("keeps its notes and single spaces", () => {
    expect(parseIngredientLine("200 g masła (miękkie) (82%) solonego")).toEqual({ quantity: 200, unit: "g", name: "masła solonego", note: "miękkie, 82%" });
  });
});
