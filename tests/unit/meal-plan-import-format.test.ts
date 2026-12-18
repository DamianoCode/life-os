import { describe, expect, it } from "vitest";
import {
  mealPlanImportMaxBytes, parseMealPlanImport,
} from "../../src/modules/meal-plan/import-format";
import example from "../fixtures/jadlospis-przyklad.json";

function document(meal: unknown) {
  return { format: "life-os/jadlospis", version: 1, days: [{ date: "2026-12-14", meals: [meal] }] };
}

const freeMeal = { slot: "obiad", title: "Zupa" };
const recipe = { title: "Placuszki", servings: 2, ingredients: [] };
const raw = JSON.stringify(example);

describe("weekly meal-plan JSON format", () => {
  it("parses the example and normalizes both ingredient forms", () => {
    const result = parseMealPlanImport(raw);
    if (!result.ok) throw new Error(result.errors.join("\n"));
    expect(result.plan.days).toHaveLength(7);
    expect(result.plan.days.flatMap(({ meals }) => meals)).toHaveLength(10);
    expect(result.plan.recipes).toHaveLength(4);
    expect(result.plan.recipes[0].ingredients).toEqual([
      { name: "dyni", quantity: 1, unit: "kg" },
      { name: "cebula", quantity: 1, unit: null, note: "posiekana" },
      { name: "bulion warzywny", quantity: 0.6, unit: "l" },
      { name: "gałka muszkatołowa", quantity: null, unit: null, note: "do smaku" },
    ]);
    expect(result.plan.unresolved).toEqual([]);
  });

  it("ignores unknown keys at each level, recognizes file recipes and returns unresolved references", () => {
    const result = parseMealPlanImport(JSON.stringify({
      ...document(freeMeal),
      extra: true,
      days: [{
        date: "2026-12-14", extra: true,
        meals: [
          { slot: "obiad", recipe: " ZOŁTA   ZUPA ", extra: true },
          { slot: "kolacja", recipe: " Domowa potrawka " },
        ],
      }],
      recipes: [{ title: "Żółta zupa", servings: 2, ingredients: [{ name: "sól", extra: true }], extra: true }],
    }));
    expect(result).toEqual({
      ok: true,
      plan: {
        format: "life-os/jadlospis", version: 1,
        days: [{ date: "2026-12-14", meals: [
          { slot: "obiad", recipe: "ZOŁTA   ZUPA" },
          { slot: "kolacja", recipe: "Domowa potrawka" },
        ] }],
        recipes: [{ title: "Żółta zupa", servings: 2, instructions: "", ingredients: [
          { name: "sól", quantity: null, unit: null },
        ] }],
        unresolved: [{ date: "2026-12-14", meal: 2, title: "Domowa potrawka", key: "domowa potrawka" }],
      },
    });
  });

  it("reads a mixed amount joined with „i” like „2 1/2”, but not „2 i pół” (word amounts are recipe-line only)", () => {
    const result = parseMealPlanImport(JSON.stringify({
      ...document(freeMeal),
      recipes: [{ ...recipe, ingredients: ["2 i 1/2 szklanki mąki", "1 i ½ kg ziemniaków", "2 jajka i 1 żółtko", "2 i pół szklanki mleka"] }],
    }));
    if (!result.ok) throw new Error(result.errors.join("\n"));
    expect(result.plan.recipes[0].ingredients).toEqual([
      { name: "mąki", quantity: 2.5, unit: "szklanka" },
      { name: "ziemniaków", quantity: 1.5, unit: "kg" },
      { name: "jajka i 1 żółtko", quantity: 2, unit: null },
      { name: "i pół szklanki mleka", quantity: 2, unit: null },
    ]);
  });

  it("accepts a UTF-8 BOM and enforces the inclusive limit in bytes", () => {
    expect(parseMealPlanImport(`\uFEFF${raw}`)).toEqual(parseMealPlanImport(raw));
    const padded = raw.padEnd(mealPlanImportMaxBytes - (Buffer.byteLength(raw) - raw.length), " ");
    expect(parseMealPlanImport(padded).ok).toBe(true);
    expect(parseMealPlanImport(`${padded} `)).toEqual({ ok: false, errors: ["JSON może mieć najwyżej 256 KB."] });
    expect(parseMealPlanImport(`\uFEFF${padded}`)).toEqual({ ok: false, errors: ["JSON może mieć najwyżej 256 KB."] });
  });

  it("reports invalid JSON syntax in Polish", () => {
    expect(parseMealPlanImport("{")).toEqual({ ok: false, errors: ["JSON ma nieprawidłową składnię."] });
  });

  it.each([
    ["root", null, "JSON: Oczekiwano obiektu z danymi."],
    ["format", { ...document(freeMeal), format: "other" }, "Pole format: Oczekiwano formatu"],
    ["version", { ...document(freeMeal), version: "1" }, "Pole version: Oczekiwano wersji 1."],
    ["empty days", { ...document(freeMeal), days: [] }, "Pole days: Podaj listę od 1 do 14 dni."],
    ["too many days", { ...document(freeMeal), days: Array(15).fill({ date: "2026-12-14", meals: [] }) }, "Pole days: Podaj listę od 1 do 14 dni."],
    ["bad day", { ...document(freeMeal), days: [null] }, "Dzień 1: Oczekiwano obiektu z danymi."],
    ["bad date", { ...document(freeMeal), days: [{ date: "2026-02-29", meals: [] }] }, "Dzień 2026-02-29 (date): Podaj datę"],
    ["date range", { ...document(freeMeal), days: [{ date: "2101-01-01", meals: [] }] }, "Dzień 2101-01-01 (date): Podaj datę"],
    ["duplicate date", { ...document(freeMeal), days: Array(2).fill({ date: "2026-12-14", meals: [] }) }, "Dzień 2026-12-14 (date): Data występuje więcej niż raz."],
    ["too many meals", { ...document(freeMeal), days: [{ date: "2026-12-14", meals: Array(13).fill(freeMeal) }] }, "Dzień 2026-12-14 (meals): Podaj listę maksymalnie 12 posiłków."],
    ["bad meal", document("Zupa"), "Dzień 2026-12-14, posiłek 1: Oczekiwano obiektu z danymi."],
    ["bad slot", document({ ...freeMeal, slot: "śniadanie" }), "Dzień 2026-12-14, posiłek 1 (slot): Dozwolone wartości"],
    ["both titles", document({ ...freeMeal, recipe: "Zupa" }), "Dzień 2026-12-14, posiłek 1: Podaj dokładnie jedno pole"],
    ["neither title", document({ slot: "obiad" }), "Dzień 2026-12-14, posiłek 1: Podaj dokładnie jedno pole"],
    ["blank title", document({ ...freeMeal, title: "  " }), "Dzień 2026-12-14, posiłek 1 (title): Podaj nazwę"],
    ["bad recipe reference", document({ slot: "obiad", recipe: false }), "Dzień 2026-12-14, posiłek 1 (recipe): Podaj tytuł przepisu"],
    ["fractional servings", document({ ...freeMeal, servings: 2.5 }), "Dzień 2026-12-14, posiłek 1 (servings): Podaj całkowitą liczbę porcji"],
    ["too many servings", document({ ...freeMeal, servings: 51 }), "Dzień 2026-12-14, posiłek 1 (servings): Podaj całkowitą liczbę porcji"],
    ["meal note", document({ ...freeMeal, note: "x".repeat(201) }), "Dzień 2026-12-14, posiłek 1 (note): Podaj tekst"],
    ["invalid DB character", document({ ...freeMeal, title: "Zupa\0" }), "Dzień 2026-12-14, posiłek 1 (title): Tekst zawiera niedozwolony znak."],
    ["too many recipes", { ...document(freeMeal), recipes: Array(41).fill(recipe) }, "Pole recipes: Podaj listę maksymalnie 40 przepisów."],
    ["duplicate recipe", { ...document(freeMeal), recipes: [recipe, { ...recipe, title: " PŁACUSZKI " }] }, "Przepis 2 (title): Tytuł przepisu powtarza się w pliku."],
    ["recipe title", { ...document(freeMeal), recipes: [{ ...recipe, title: "" }] }, "Przepis 1 (title): Podaj nazwę"],
    ["recipe servings", { ...document(freeMeal), recipes: [{ ...recipe, servings: 0 }] }, "Przepis 1 (servings): Podaj całkowitą liczbę porcji"],
    ["recipe time", { ...document(freeMeal), recipes: [{ ...recipe, prepMinutes: -1 }] }, "Przepis 1 (prepMinutes): Podaj całkowity czas"],
    ["recipe instructions", { ...document(freeMeal), recipes: [{ ...recipe, instructions: "x".repeat(20_001) }] }, "Przepis 1 (instructions): Podaj tekst"],
    ["recipe source", { ...document(freeMeal), recipes: [{ ...recipe, sourceUrl: "ftp://example.com" }] }, "Przepis 1 (sourceUrl): Podaj adres HTTP lub HTTPS"],
    ["too many ingredients", { ...document(freeMeal), recipes: [{ ...recipe, ingredients: Array(61).fill("sól") }] }, "Przepis 1 (ingredients): Podaj listę maksymalnie 60 składników."],
    ["ingredient shape", { ...document(freeMeal), recipes: [{ ...recipe, ingredients: [42] }] }, "Przepis 1, składnik 1: Oczekiwano obiektu z danymi."],
    ["ingredient name", { ...document(freeMeal), recipes: [{ ...recipe, ingredients: ["  "] }] }, "Przepis 1, składnik 1 (name): Podaj nazwę składnika"],
    ["ingredient quantity", { ...document(freeMeal), recipes: [{ ...recipe, ingredients: [{ name: "sól", quantity: -1 }] }] }, "Przepis 1, składnik 1 (quantity): Podaj dodatnią ilość"],
    ["ingredient string quantity", { ...document(freeMeal), recipes: [{ ...recipe, ingredients: ["99999999 kg soli"] }] }, "Przepis 1, składnik 1 (quantity): Podaj dodatnią ilość"],
    ["ingredient unit", { ...document(freeMeal), recipes: [{ ...recipe, ingredients: [{ name: "sól", unit: "stone" }] }] }, "Przepis 1, składnik 1 (unit): Podaj jednostkę"],
    ["ingredient note", { ...document(freeMeal), recipes: [{ ...recipe, ingredients: [{ name: "sól", note: "x".repeat(201) }] }] }, "Przepis 1, składnik 1 (note): Podaj tekst"],
  ] as const)("reports %s with a Polish path and message", (_, input, message) => {
    const result = parseMealPlanImport(JSON.stringify(input));
    expect(result).toMatchObject({ ok: false, errors: expect.arrayContaining([expect.stringContaining(message)]) });
  });
});
