import { describe, expect, it } from "vitest";
import { parseIngredientLine } from "../../src/modules/kitchen/ingredients";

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

describe("cookbook ingredient lines", () => {
  it.each(lines)("„%s” → %j %j %j (%j)", (line, quantity, unit, name, note) => {
    expect(parseIngredientLine(line)).toEqual({ quantity, unit, name, note });
  });

  it("keeps a size word as the name when no unit follows", () => {
    expect(parseIngredientLine("2 duże cebule")).toEqual({ quantity: 2, unit: null, name: "duże cebule", note: null });
    expect(parseIngredientLine("pół cebuli")).toEqual({ quantity: 0.5, unit: null, name: "cebuli", note: null });
  });

  it("reads „około” only before an amount", () => {
    expect(parseIngredientLine("około 1 kg mąki")).toEqual({ quantity: 1, unit: "kg", name: "mąki", note: "około" });
    expect(parseIngredientLine("okrasa")).toEqual({ quantity: null, unit: null, name: "okrasa", note: null });
    expect(parseIngredientLine("pół")).toEqual({ quantity: null, unit: null, name: "pół", note: null });
  });
});
