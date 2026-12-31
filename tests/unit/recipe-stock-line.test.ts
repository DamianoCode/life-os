import { describe, expect, it } from "vitest";
import { stockLine, stockOf } from "../../src/app/_recipes/stock-line";
import { compareNeeds, stockByProduct, type Need, type StockBatch } from "../../src/modules/kitchen/amounts";

const has = (quantity: number, unit: StockBatch["unit"], packageQuantity: number | null = null): StockBatch =>
  ({ name: "mąka", quantity, unit, packageQuantity, packageUnit: packageQuantity === null ? null : "g" });
const line = (quantity: number | null, unit: Need["unit"], ...batches: StockBatch[]) => {
  const [need, stock] = [{ name: "mąki", quantity, unit }, stockByProduct(batches)];
  const { text, askSize } = stockLine(need, compareNeeds([need], stock)[0], stock);
  return [text, askSize];
};

describe("the line under an ingredient", () => {
  it.each([
    ["enough", line(300, "g", has(2, "opak", 500)), "w domu 2 opak. po 500 g"],
    ["enough by weight of a volume", line(2, "szklanka", has(1, "kg")), "w domu 1 kg, ok. 6¼ szkl."],
    ["too little", line(500, "g", has(200, "g")), "masz 200 g z 500 g"],
    ["too little, approximately", line(2, "szklanka", has(200, "g")), "masz ok. 1¼ szkl. z 2 szkl."],
    ["nothing", line(500, "g"), "brak w zapasach"],
    ["no amount in the recipe", line(null, null, has(1, "kg")), "w domu 1 kg"],
    ["grams against spoonless pieces", line(2, "szt", has(1, "kg")), "w domu 1 kg, nie wiadomo, czy wystarczy"],
    ["some of it known", line(500, "g", has(200, "g"), has(1, "opak")), "masz 200 g z 500 g i 1 opak., nie wiadomo, czy wystarczy"],
  ])("%s", (_, answer, text) => expect(answer).toEqual([text, false]));

  it("asks for the size of a package when that would answer it", () => {
    expect(line(300, "g", has(2, "opak"))).toEqual(["w domu 2 opak., nie wiadomo, ile w środku", true]);
  });

  it("does not call missing what an earlier line used up", () => {
    const [needs, stock] = [[{ name: "mąka", quantity: 200, unit: "g" as const }, { name: "mąka", quantity: 1, unit: "lyzka" as const }], stockByProduct([has(200, "g")])];
    expect(stockLine(needs[1], compareNeeds(needs, stock)[1], stock).text).toBe("zapas idzie na wcześniejszy składnik");
  });
});

it("gives a page only the batches of its recipe, by the shopping name", () => {
  const rows = [has(1, "kg"), { ...has(1, "kg"), name: "dynia" }, { ...has(1, "kg"), name: "sekret" }, has(0, "kg")];
  expect(stockOf([{ name: "mąki", shoppingName: null }, { name: "dyni", shoppingName: "dynia" }], rows).map(({ name }) => name)).toEqual(["mąka", "dynia"]);
});
