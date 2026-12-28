import { describe, expect, it } from "vitest";
import { fold, hasSimilar, mark, markAmount, parseQuery, score, snippet } from "../../src/modules/search/query";

const query = (text: string, options = {}) => parseQuery(text, options)!;
const finds = (text: string, title: string, others: string[] = []) => score(query(text), title, others) !== null;
/** The text with what is marked in brackets. */
const shown = ({ text, marks }: { text: string; marks: [number, number][] }) =>
  marks.reduceRight((all, [from, to]) => `${all.slice(0, from)}[${all.slice(from, to)}]${all.slice(to)}`, text);

describe("matching", () => {
  it("ignores case and diacritics on both sides, also accents written as separate characters", () => {
    for (const [text, title] of [["zolw", "Żółw"], ["ŻÓŁW", "zolw"], ["żółw", "Karma dla ŻÓŁWIA"], ["zolw", "Żółw".normalize("NFD")], ["cafe", "Café"]]) {
      expect(finds(text, title), `${text} → ${title}`).toBe(true);
    }
  });

  it("finds a piece inside a word and needs every word, in any order and any field", () => {
    expect(finds("dent", "Wizyta u dentysty")).toBe(true);
    expect(finds("tyst", "Wizyta u dentysty")).toBe(true);
    expect(finds("opony wymienić", "Wymienić opony")).toBe(true);
    expect(finds("opony kraków", "Wymienić opony", ["warsztat w Krakowie"])).toBe(true);
    expect(finds("opony rower", "Wymienić opony")).toBe(false);
    expect(finds("mleko i chleb", "Chleb, mleko")).toBe(true);
  });

  it("knows other forms of a word, only as whole words", () => {
    expect(finds("mąka", "200 g mąki pszennej")).toBe(true);
    expect(finds("jajek", "jajka")).toBe(true);
    expect(finds("dentysta", "Do dentysty")).toBe(true);
    expect(finds("mleka", "Mleko")).toBe(true);
    expect(finds("kraków", "Krakersy")).toBe(false);
    expect(finds("sera", "Sernik")).toBe(false);
  });

  it("treats every character as written, never as a pattern", () => {
    for (const text of ["a.*b", "(((", "[a-z]+", "100%", "c:\\n", "50_50", "'; drop table"]) expect(() => parseQuery(text)).not.toThrow();
    expect(finds("a.*b", "axxb")).toBe(false);
    expect(finds("a.*b", "a.*b")).toBe(true);
    expect(finds("wi-fi", "Hasło do Wi-Fi")).toBe(true);
  });

  it("needs two letters or digits", () => {
    for (const text of ["", " ", "a", "„”", "?!", "z i"]) expect(parseQuery(text)).toBeNull();
    expect(parseQuery("ab")).not.toBeNull();
    expect(parseQuery("x".repeat(500))!.text).toHaveLength(120);
  });

  it("allows one wrong letter in longer words only when asked to", () => {
    for (const text of ["dentsyta", "dentyta", "denttysta", "dentyska"]) {
      expect(finds(text, "Dentysta")).toBe(false);
      expect(score(query(text, { similar: true }), "Dentysta"), text).not.toBeNull();
    }
    expect(score(query("mlkeo", { similar: true }), "Mleko")).not.toBeNull();
    expect(hasSimilar(query("kot"))).toBe(false);
    expect(score(query("kto", { similar: true }), "kot")).toBeNull();
  });
});

describe("ranking", () => {
  it("puts the start of the title first, then starts of words, then the inside, then other fields", () => {
    expect(score(query("ser"), "Ser żółty")).toBe(0);
    expect(score(query("ser"), "Kupić ser")).toBe(1);
    expect(score(query("ser"), "Deser")).toBe(2);
    expect(score(query("ser"), "Kolacja", ["ser i chleb"])).toBe(3);
  });
});

describe("amounts", () => {
  it.each([
    ["120", 12_000n, 0], ["120", 12_099n, 1], ["120", 12_100n, null], ["45,50", 4_550n, 0], ["45.50 zł", 4_550n, 0], ["45,5", 4_559n, 1],
    ["1 200,50", 120_050n, 0], ["45,50", 4_551n, null], ["paliwo", 4_550n, 0], ["paliwo 45,50 zł", 4_550n, 3], ["paliwo 46", 4_550n, null],
  ])("%s against %s", (text, amount, rank) => {
    expect(score(query(text as string), "Paliwo", [], amount as bigint)).toBe(rank);
  });

  it("marks the amount only when it was looked for", () => {
    expect(shown(markAmount(query("45,50"), 4_550n, "45,50 zł"))).toBe("[45,50 zł]");
    expect(shown(markAmount(query("paliwo"), 4_550n, "45,50 zł"))).toBe("45,50 zł");
  });
});

describe("marking", () => {
  it("marks the original text, whatever its accents", () => {
    expect(shown(mark(query("zolw"), "Mały Żółwik"))).toBe("Mały [Żółw]ik");
    expect(shown(mark(query("maka"), "Dwie szklanki mąki"))).toBe("Dwie szklanki [mąki]");
    expect(shown(mark(query("ser sernik"), "Sernik z sera"))).toBe("[Sernik] z [ser]a");
    const separate = "Żółw i coś".normalize("NFD");
    const { marks: [[from, to]] } = mark(query("zolw"), separate);
    expect(separate.slice(from, to).normalize("NFC")).toBe("Żółw");
    expect(fold("Łódź").text).toBe("lodz");
  });

  it("shows the line with what the title does not have, cut around it", () => {
    expect(snippet(query("opony"), "Wymienić opony", ["opony w piwnicy"])).toBeUndefined();
    expect(shown(snippet(query("piwnica opony"), "Wymienić opony", [null, "pierwsza\nleżą w piwnicy"])!)).toBe("leżą w [piwnicy]");
    const long = snippet(query("szukane"), "Tytuł", [`${"słowo ".repeat(40)}szukane ${"dalej ".repeat(40)}`])!;
    expect(long.text.length).toBeLessThanOrEqual(98);
    expect(shown(long)).toMatch(/^….*\[szukane\].*…$/);
  });
});
