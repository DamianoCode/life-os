import { describe, expect, it } from "vitest";
import { aisleStems, guessAisle } from "../../src/modules/kitchen/aisles";
import { aisleIds } from "../../src/modules/kitchen/vocabulary";

describe("guessAisle", () => {
  it.each([
    ["mleko", "nabial"], ["Mleka", "nabial"], ["mleko 3,2%", "nabial"], ["jogurt naturalny", "nabial"], ["ser żółty", "nabial"],
    ["serek wiejski", "nabial"], ["masło", "nabial"], ["masła", "nabial"], ["śmietana 18%", "nabial"], ["jajka", "nabial"], ["jaj", "nabial"],
    ["chleb", "pieczywo"], ["bułki", "pieczywo"], ["bułek", "pieczywo"], ["bagietka", "pieczywo"],
    ["pomidory", "warzywa-owoce"], ["ogórek", "warzywa-owoce"], ["cebula", "warzywa-owoce"], ["czosnek", "warzywa-owoce"],
    ["ziemniaki", "warzywa-owoce"], ["jabłka", "warzywa-owoce"], ["banany", "warzywa-owoce"], ["sałata", "warzywa-owoce"],
    ["pietruszka", "warzywa-owoce"], ["marchew", "warzywa-owoce"], ["marchwi", "warzywa-owoce"], ["seler", "warzywa-owoce"],
    ["winogrona", "warzywa-owoce"], ["por", "warzywa-owoce"],
    ["kurczak", "mieso-ryby"], ["pierś z kurczaka", "mieso-ryby"], ["schab", "mieso-ryby"], ["mięso mielone", "mieso-ryby"],
    ["łosoś", "mieso-ryby"], ["ryba", "mieso-ryby"], ["szynka", "mieso-ryby"], ["kiełbasa", "mieso-ryby"],
    ["mąka", "suche"], ["mąki", "suche"], ["cukier", "suche"], ["ryż", "suche"], ["makaron", "suche"], ["kasza gryczana", "suche"],
    ["olej", "suche"], ["oliwa", "suche"], ["sól", "suche"], ["pieprz", "suche"], ["przyprawy", "suche"], ["konserwy", "suche"],
    ["bułka tarta", "suche"], ["papryka słodka", "suche"], ["masło orzechowe", "nabial"], ["orzechy włoskie", "suche"],
    ["mrożonki", "mrozonki"], ["mrożone warzywa", "mrozonki"], ["mrożona fasolka szparagowa", "mrozonki"], ["lody", "mrozonki"],
    ["woda", "napoje"], ["woda gazowana", "napoje"], ["sok pomarańczowy", "napoje"], ["kawa", "napoje"], ["herbata", "napoje"],
    ["piwo", "napoje"], ["wino", "napoje"],
    ["papier toaletowy", "chemia"], ["płyn do naczyń", "chemia"], ["proszek do prania", "chemia"], ["gąbki", "chemia"],
    ["worki na śmieci", "chemia"], ["serwetki", "chemia"],
    ["prezent", "inne"], ["baterie", "inne"], ["", "inne"], ["   ", "inne"], ["porcja", "inne"],
  ] as const)("%s → %s", (name, aisle) => {
    expect(guessAisle(name)).toBe(aisle);
  });

  it("ignores case, extra spaces and diacritics", () => {
    expect(guessAisle("  ŁOSOŚ   wędzony ")).toBe("mieso-ryby");
    expect(guessAisle("Maka pszenna")).toBe("suche");
  });

  it("has stems only for real aisles, written without diacritics", () => {
    for (const [aisle, stems] of Object.entries(aisleStems)) {
      expect(aisleIds).toContain(aisle);
      for (const stem of stems) expect(stem).toMatch(/^[a-z ]+$/);
    }
  });
});
