import { describe, expect, it } from "vitest";
import { parseIngredientLine } from "../../src/modules/kitchen/ingredients";
import { parseRecipeForm } from "../../src/modules/kitchen/recipe-form";
import { parseShoppingTextForm } from "../../src/modules/kitchen/shopping-form";
import { parsePantryTextForm } from "../../src/modules/pantry/pantry-form";

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

/**
 * Typical ingredient lines of Polish cookbooks (written for this test), as the cookbook import passes
 * them to the recipe parser word for word. Units outside the database's vocabulary (pęczek, ząbek,
 * kostka, puszka, garść) stay in the name; the shopping name from the model handles the base form.
 */
const lines: [string, number | null, string | null, string, string | null][] = [
  ["10 dag masła", 100, "g", "masła", null],
  ["5 dag rodzynek", 50, "g", "rodzynek", null],
  ["2 dkg drożdży", 20, "g", "drożdży", null],
  ["1 pęczek koperku", 1, null, "pęczek koperku", null],
  ["2 ząbki czosnku", 2, null, "ząbki czosnku", null],
  ["pół szklanki mleka", 0.5, "szklanka", "mleka", null],
  ["półtorej szklanki wody", 1.5, "szklanka", "wody", null],
  ["ćwierć kostki masła", 0.25, null, "kostki masła", null],
  ["1/2 łyżeczki soli", 0.5, "lyzeczka", "soli", null],
  ["szczypta pieprzu", 1, "szczypta", "pieprzu", null],
  ["1 kg ziemniaków", 1, "kg", "ziemniaków", null],
  ["1/2 kg wołowiny", 0.5, "kg", "wołowiny", null],
  ["0,5 kg mięsa mielonego", 0.5, "kg", "mięsa mielonego", null],
  ["3 jajka", 3, null, "jajka", null],
  ["sól i pieprz do smaku", null, null, "sól i pieprz", "do smaku"],
  ["250 g mąki pszennej typ 650", 250, "g", "mąki pszennej typ 650", null],
  ["1 szklanka cukru", 1, "szklanka", "cukru", null],
  ["2 łyżki oliwy", 2, "lyzka", "oliwy", null],
  ["1 cebula", 1, null, "cebula", null],
  ["1/4 kostki masła", 0.25, null, "kostki masła", null],
  ["ok. 200 g sera żółtego", 200, "g", "sera żółtego", "około"],
  ["2–3 marchewki", 3, null, "marchewki", null],
  ["1 l bulionu", 1, "l", "bulionu", null],
  ["1 litr mleka", 1, "l", "mleka", null],
  ["1 opakowanie drożdży (7 g)", 1, "opak", "drożdży", "7 g"],
  ["1 łyżka masła do smażenia", 1, "lyzka", "masła", "do smażenia"],
  ["olej do smażenia", null, null, "olej", "do smażenia"],
  ["kilka gałązek natki pietruszki", null, null, "kilka gałązek natki pietruszki", null],
  ["1 puszka pomidorów", 1, null, "puszka pomidorów", null],
  ["1 płaska łyżeczka cynamonu", 1, "lyzeczka", "cynamonu", "płaska"],
  ["1 czubata łyżka mąki ziemniaczanej", 1, "lyzka", "mąki ziemniaczanej", "czubata"],
  ["2 duże jabłka", 2, null, "duże jabłka", null],
  ["garść orzechów włoskich", null, null, "garść orzechów włoskich", null],
  ["100 ml śmietany 18%", 100, "ml", "śmietany 18%", null],
  ["3–4 ziela angielskiego", 4, null, "ziela angielskiego", null],
];

const recipe = (line: string) => parseIngredientLine(line, { recipeLine: true });

describe("cookbook ingredient lines (recipe-line mode)", () => {
  it.each(lines)("„%s” → %j %j %j (%j)", (line, quantity, unit, name, note) => {
    expect(recipe(line)).toEqual({ quantity, unit, name, note });
  });

  it("keeps a size word as the name when no unit follows", () => {
    expect(recipe("2 duże cebule")).toEqual({ quantity: 2, unit: null, name: "duże cebule", note: null });
    expect(recipe("pół cebuli")).toEqual({ quantity: 0.5, unit: null, name: "cebuli", note: null });
    expect(recipe("pół na pół")).toEqual({ quantity: null, unit: null, name: "pół na pół", note: null });
  });

  it("reads „około” only before an amount", () => {
    expect(recipe("około 1 kg mąki")).toEqual({ quantity: 1, unit: "kg", name: "mąki", note: "około" });
    expect(recipe("okrasa")).toEqual({ quantity: null, unit: null, name: "okrasa", note: null });
    expect(recipe("pół")).toEqual({ quantity: null, unit: null, name: "pół", note: null });
  });

  it.each([
    ["ok. 5", "ok. 5"],
    ["ok. 2 łyżki", "ok. 2 łyżki"],
    ["1 mała łyżka", "1 mała łyżka"],
    ["pół szklanki", "pół szklanki"],
  ])("gives a line without a product „%s” back whole, without notes", (line, name) => {
    expect(recipe(line)).toEqual({ quantity: null, unit: null, name, note: null });
  });
});

describe("mixed amounts joined with „i”", () => {
  it.each([
    ["2 i 1/2 szklanki mąki pszennej (np. tortowej)", 2.5, "szklanka", "mąki pszennej", "np. tortowej"],
    ["1 i 1/4 łyżeczki soli", 1.25, "lyzeczka", "soli", null],
    ["2 i ½ szklanki mleka", 2.5, "szklanka", "mleka", null],
    ["2i1/2 szklanki wody", 2.5, "szklanka", "wody", null],
    ["2I½ szklanki wody", 2.5, "szklanka", "wody", null],
    ["2   i   1 / 2 szklanki wody", 2.5, "szklanka", "wody", null],
    ["2 I 1/2 szklanki wody", 2.5, "szklanka", "wody", null],
    ["ok. 2 i 1/2 szklanki mąki", 2.5, "szklanka", "mąki", "około"],
    ["2 i pół szklanki mąki", 2.5, "szklanka", "mąki", null],
    ["2 I PÓŁ szklanki mąki", 2.5, "szklanka", "mąki", null],
    ["1 i ćwierć kostki masła", 1.25, null, "kostki masła", null],
    ["ok. 2 i pół szklanki mąki", 2.5, "szklanka", "mąki", "około"],
    ["3 i pół jabłka", 3.5, null, "jabłka", null],
  ])("„%s” → %j %j %j (%j)", (line, quantity, unit, name, note) => {
    expect(recipe(line)).toEqual({ quantity, unit, name, note });
  });

  it("reads the digit forms the same as „2 1/2” in every mode", () => {
    for (const options of [undefined, { preserveInvalidValues: true }, { recipeLine: true }]) {
      expect(parseIngredientLine("2 i 1/2 szklanki mąki", options)).toMatchObject({ quantity: 2.5, unit: "szklanka", name: "mąki" });
      expect(parseIngredientLine("2 i ½ kg mąki", options)).toMatchObject({ quantity: 2.5, unit: "kg", name: "mąki" });
      expect(parseIngredientLine("mąka 2 i 1/2 kg", options)).toMatchObject({ quantity: 2.5, unit: "kg", name: "mąka" });
    }
    expect(parseIngredientLine("-2 i 1/2 kg mąki", { preserveInvalidValues: true })).toMatchObject({ quantity: -2.5, name: "mąki" });
  });

  it.each([
    ["2-3 ząbki czosnku", 3, null, "ząbki czosnku", null],
    ["2 jajka i 1 żółtko", 2, null, "jajka i 1 żółtko", null],
    ["2 imbiry", 2, null, "imbiry", null],
    ["2 i 1 żółtko", 2, null, "i 1 żółtko", null],
    ["2 i półtorej szklanki", 2, null, "i półtorej szklanki", null],
    ["2 i pół na pół", 2, null, "i pół na pół", null],
    ["sól i pieprz", null, null, "sól i pieprz", null],
    ["1/2 i 1/2 szklanki", 0.5, null, "i 1/2 szklanki", null],
    ["1,5 i 1/2 szklanki", 1.5, null, "i 1/2 szklanki", null],
  ])("leaves „%s” as before", (line, quantity, unit, name, note) => {
    expect(recipe(line)).toEqual({ quantity, unit, name, note });
    expect(parseIngredientLine(line)).toMatchObject({ quantity, unit, name });
  });

  it("keeps word fractions after „i” to recipe lines, like „pół” itself", () => {
    expect(parseIngredientLine("2 i pół szklanki mąki")).toMatchObject({ quantity: 2, unit: null, name: "i pół szklanki mąki" });
    expect(parseShoppingTextForm(form({ householdId: "dom-1", text: "2 i 1/2 kg mąki" })).data?.items)
      .toEqual([{ name: "mąki", quantity: 2.5, unit: "kg" }]);
    expect(parsePantryTextForm(form({ householdId: "dom-1", text: "2 i 1/2 kg mąki" })).data?.items)
      .toMatchObject([{ name: "mąki", quantity: 2.5, unit: "kg" }]);
  });

  it("stays fast on long hostile lines full of „i” and fractions", () => {
    const hostile = [
      `${"1 i 1/2 i ".repeat(20_000)}mąki`,
      `${"1".repeat(50_000)} i ${"1".repeat(50_000)} / ${"1".repeat(50_000)}x`,
      `mąka ${"2 i 1/ ".repeat(20_000)}`,
      `mąka ${"2i".repeat(30_000)}½ ${"i".repeat(30_000)}`,
      `${"2 i ".repeat(30_000)}pół`,
    ];
    const started = performance.now();
    for (const line of hostile) {
      parseIngredientLine(line);
      parseIngredientLine(line, { recipeLine: true });
      parseIngredientLine(line, { preserveInvalidValues: true });
    }
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});

describe("quick adds keep the earlier reading", () => {
  it.each([
    ["olej do smażenia", null, null, "olej do smażenia"],
    ["masło do posmarowania", null, null, "masło do posmarowania"],
    ["pół szklanki mleka", null, null, "pół szklanki mleka"],
    ["ok. 200 g sera", null, null, "ok. 200 g sera"],
    ["1 płaska łyżeczka cynamonu", 1, null, "płaska łyżeczka cynamonu"],
    ["sól do smaku", null, null, "sól"],
    ["10 dag masła", 100, "g", "masła"],
  ])("„%s” → %j %j „%s”", (line, quantity, unit, name) => {
    expect(parseIngredientLine(line)).toMatchObject({ quantity, unit, name });
    expect(parseIngredientLine(line, { preserveInvalidValues: true })).toMatchObject({ quantity, unit, name });
  });
});

describe("where recipe-line mode applies", () => {
  const text = "olej do smażenia\npół szklanki mleka";

  it("shopping list and pantry quick adds keep „olej do smażenia” as the product", () => {
    expect(parseShoppingTextForm(form({ householdId: "dom-1", text })).data?.items).toEqual([
      { name: "olej do smażenia", quantity: null, unit: null },
      { name: "pół szklanki mleka", quantity: null, unit: null },
    ]);
    expect(parsePantryTextForm(form({ householdId: "dom-1", text })).data?.items.map(({ name }) => name))
      .toEqual(["olej do smażenia", "pół szklanki mleka"]);
  });

  it("the recipe editor reads them as recipe lines", () => {
    const result = parseRecipeForm(form({ title: "Zupa", servings: "2", instructions: "", ingredientsText: text }));
    expect(result).toMatchObject({ success: true, data: { ingredients: [
      { name: "olej", quantity: null, unit: null, note: "do smażenia" },
      { name: "mleka", quantity: 0.5, unit: "szklanka", note: null },
    ] } });
  });
});
