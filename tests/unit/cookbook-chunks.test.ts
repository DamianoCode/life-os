import { describe, expect, it } from "vitest";
import {
  chunkCookbookPages, cutText, fragmentText, pageMarker, pageTail, sourcePageFor, sourcePageInfo, splitCookbookChunk, type CookbookPage,
} from "../../src/modules/kitchen/cookbook/chunks";
import { dedupeCookbookRecipes, mergeCookbookRecipes, sameCookbookRecipe } from "../../src/modules/kitchen/cookbook/dedupe";
import {
  cookbookChunkMaxChars, cookbookFragmentMaxChars, cookbookFragmentMaxPages, cookbookOverlapMaxChars,
} from "../../src/modules/kitchen/cookbook/limits";
import { checkFragmentPages } from "../../src/modules/kitchen/cookbook/request";
import { normalizeCookbookFragment, type CookbookRecipeDraft } from "../../src/modules/kitchen/cookbook/normalize";

const filler = (page: number, length = 1000) => `Strona ${page}. ${"Tekst wymyślonej książki. ".repeat(Math.ceil(length / 26))}`.slice(0, length);
const book = (count: number, length = 1000): CookbookPage[] =>
  Array.from({ length: count }, (_, index) => ({ page: index + 1, text: filler(index + 1, length) }));
const pagesOf = (chunks: ReturnType<typeof chunkCookbookPages>) => chunks.map(({ pages }) => pages.map(({ page }) => page));

describe("splitting a book into fragments", () => {
  const overlapOf = (chunk: ReturnType<typeof chunkCookbookPages>[number]) => chunk.pages[0].text;

  it("starts every fragment after the first with the end of the page before", () => {
    const chunks = chunkCookbookPages(book(10, 3000));
    expect(pagesOf(chunks)).toEqual([[1, 2, 3, 4], [4, 5, 6, 7, 8], [8, 9, 10]]);
    // Only the end of page 4, from a word start, not the whole page again.
    expect(overlapOf(chunks[1]).length).toBeLessThanOrEqual(cookbookOverlapMaxChars);
    expect(book(10, 3000)[3].text.endsWith(overlapOf(chunks[1]))).toBe(true);
    expect(overlapOf(chunks[1])).not.toMatch(/^\S*\s?$/);
  });

  it("takes the overlap from a line start, and a short page whole", () => {
    expect(pageTail("a".repeat(1000) + "\nKoniec strony.", 20)).toBe("Koniec strony.");
    expect(pageTail("Krótka strona.", 1500)).toBe("Krótka strona.");
    expect(pageTail(`${"słowo ".repeat(500)}🍲 koniec`, 30).length).toBeLessThanOrEqual(30);
  });

  it("ends a fragment after the page limit, the overlap not included", () => {
    expect(pagesOf(chunkCookbookPages(book(12, 100), { maxPages: 4 }))).toEqual([[1, 2, 3, 4], [4, 5, 6, 7, 8], [8, 9, 10, 11, 12]]);
  });

  it("leaves out pages without text, also as the overlap, but keeps a short page with words", () => {
    const pages = book(6, 4000).map((page) => (page.page === 3 || page.page === 4 ? { ...page, text: "  12 " } : page));
    expect(pagesOf(chunkCookbookPages(pages))).toEqual([[1, 2, 5], [5, 6]]);
    expect(chunkCookbookPages([{ page: 1, text: "" }])).toEqual([]);
    expect(pagesOf(chunkCookbookPages([{ page: 1, text: "Podawaj gorące." }]))).toEqual([[1]]);
  });

  it("cuts a page longer than a fragment and sends it alone with its overlap", () => {
    const pages = [{ page: 1, text: filler(1, 2000) }, { page: 2, text: filler(2, 25_000) }, { page: 3, text: filler(3, 2000) }];
    const chunks = chunkCookbookPages(pages);
    expect(pagesOf(chunks)).toEqual([[1], [1, 2], [2, 3]]);
    expect(chunks[1]).toMatchObject({ cutPages: [2] });
    expect(chunks[1].pages[1].text).toHaveLength(cookbookChunkMaxChars);
  });

  it("never makes a fragment the server refuses", () => {
    for (const length of [10, 900, 4999, 5001, 9999, 12_001, 30_000]) {
      for (const chunk of chunkCookbookPages(book(25, length))) {
        expect(chunk.pages.length).toBeLessThanOrEqual(cookbookFragmentMaxPages);
        expect(chunk.pages.reduce((sum, { text }) => sum + text.length, 0)).toBeLessThanOrEqual(cookbookFragmentMaxChars);
        expect(checkFragmentPages({ pages: chunk.pages })).toMatchObject({ ok: true });
      }
    }
  });

  it("covers every page with text, in order", () => {
    const chunks = chunkCookbookPages(book(40, 2500));
    expect([...new Set(pagesOf(chunks).flat())]).toEqual(Array.from({ length: 40 }, (_, index) => index + 1));
  });

  // The numbers in docs/rozwoj.md ("Ile porcji ma książka").
  it.each([[1200, 50], [2300, 60], [3300, 100], [5100, 150], [6500, 300]])(
    "makes a 300-page book of %i characters a page into %i fragments",
    (length, count) => expect(chunkCookbookPages(book(300, length))).toHaveLength(count),
  );
});

describe("splitting a fragment the model could not take", () => {
  it("splits the pages in half, the second half starting with the end of the first", () => {
    const [chunk] = chunkCookbookPages(book(4, 2000));
    const [first, second] = splitCookbookChunk(chunk)!;
    expect(pagesOf([first, second])).toEqual([[1, 2], [2, 3, 4]]);
    expect(second.pages[0].text.length).toBeLessThanOrEqual(cookbookOverlapMaxChars);
    expect(checkFragmentPages({ pages: second.pages })).toMatchObject({ ok: true });
  });

  it("splits a single page at a line break near its middle, and keeps the cut-page mark", () => {
    const text = Array.from({ length: 80 }, (_, index) => `Linia ${index} tekstu wymyślonej książki kucharskiej.`).join("\n");
    const [first, second] = splitCookbookChunk({ pages: [{ page: 7, text }], cutPages: [7] })!;
    expect(first.pages[0].text.endsWith("kucharskiej.")).toBe(true);
    expect(second.pages[0].text.startsWith("Linia")).toBe(true);
    expect(`${first.pages[0].text}\n${second.pages[0].text}`).toBe(text);
    expect([first.cutPages, second.cutPages]).toEqual([[7], [7]]);
  });

  it("gives up on a fragment too small to split", () => {
    expect(splitCookbookChunk({ pages: [{ page: 1, text: "x".repeat(1999) }], cutPages: [] })).toBeNull();
  });
});

describe("fragment text and pages", () => {
  it("writes a marker before each page", () => {
    expect(fragmentText([{ page: 3, text: "Zupa" }, { page: 4, text: "Placki" }])).toBe(`${pageMarker(3)}\nZupa\n\n${pageMarker(4)}\nPlacki`);
  });

  it("cuts text without splitting a surrogate pair", () => {
    expect(cutText("ab🍲cd", 3)).toBe("ab");
    expect(cutText("ab🍲cd", 4)).toBe("ab🍲");
    expect(cutText("abc", 5)).toBe("abc");
  });

  it("saves the printed page number when the PDF has one", () => {
    const pages = [{ page: 7, printedPage: 5 }, { page: 8, printedPage: null }];
    expect(sourcePageFor(7, pages)).toBe(5);
    expect(sourcePageFor(8, pages)).toBe(8);
    expect(sourcePageFor(9, pages)).toBe(9);
    expect(sourcePageInfo(7, pages)).toEqual({ page: 5, printed: true });
    expect(sourcePageInfo(8, pages)).toEqual({ page: 8, printed: false });
  });
});

/**
 * A stand-in for the model that follows the prompt's rules: it returns recipes whose title is in the
 * fragment, with the page of the title's marker, and says when a recipe runs past the fragment.
 */
function fakeModel(text: string) {
  const recipes = [];
  let page: number | null = null;
  const lines = text.split("\n");
  for (const [index, line] of lines.entries()) {
    const marker = line.match(/^\[\[strona (\d+)\]\]$/);
    if (marker) page = Number(marker[1]);
    const title = line.match(/^PRZEPIS: (.+)$/);
    if (!title) continue;
    const rest = lines.slice(index + 1);
    const end = rest.findIndex((item) => item === `KONIEC: ${title[1]}`);
    const body = (end === -1 ? rest : rest.slice(0, end)).filter((item) => !item.startsWith("[[") && item);
    recipes.push({
      title: title[1], page, servings: 2, prepMinutes: null,
      ingredients: body.filter((item) => /^\d/.test(item)).map((item) => ({ line: item, baseName: null })),
      steps: body.filter((item) => item.startsWith("Krok")),
      continuesAfterText: end === -1,
    });
  }
  return { recipes };
}

function importBook(pages: CookbookPage[]) {
  let recipes: CookbookRecipeDraft[] = [];
  for (const chunk of chunkCookbookPages(pages)) {
    const answer = fakeModel(fragmentText(chunk.pages));
    recipes = mergeCookbookRecipes(recipes, normalizeCookbookFragment(answer, chunk.pages.map(({ page }) => page)).recipes);
  }
  return recipes;
}

describe("a recipe cut by a fragment boundary", () => {
  const recipePage = (page: number, text: string) => ({ page, text: `${filler(page, 2800)}\n${text}` });

  it("comes out once, whole, from the fragment that has all of it", () => {
    const pages = book(10, 2800);
    // Fragment 1 is pages 1–4, fragment 2 starts with the end of page 4: the recipe starts there and ends on 5.
    pages[3] = recipePage(4, "PRZEPIS: Zupa graniczna\n2 ziemniaki\n1 marchewka");
    pages[4] = recipePage(5, "1 l wody\nKrok 1: gotuj.\nKoniec przepisu.\nKONIEC: Zupa graniczna");
    expect(pagesOf(chunkCookbookPages(pages)).slice(0, 2)).toEqual([[1, 2, 3, 4], [4, 5, 6, 7, 8]]);

    const recipes = importBook(pages);
    expect(recipes).toHaveLength(1);
    expect(recipes[0]).toMatchObject({ title: "Zupa graniczna", page: 4, incomplete: false });
    expect(recipes[0].ingredients.map(({ name }) => name)).toEqual(["ziemniaki", "marchewka", "wody"]);
    expect(recipes[0].warnings).not.toContain(expect.stringContaining("niepełny"));
  });

  it("comes out once when it sits at the end of the last page of a fragment", () => {
    const pages = book(10, 2800);
    pages[3] = recipePage(4, "PRZEPIS: Placki na styku\n3 jajka\nKrok 1: smaż.\nKONIEC: Placki na styku");
    const recipes = importBook(pages);
    expect(recipes).toHaveLength(1);
    expect(recipes[0]).toMatchObject({ page: 4, incomplete: false });
  });

  it("comes out once, marked incomplete, when it starts higher up than the overlap", () => {
    const pages = book(10, 2800);
    pages[3] = { page: 4, text: `PRZEPIS: Długi gulasz\n1 kg wołowiny\n${filler(4, 2800)}` };
    pages[4] = recipePage(5, "KONIEC: Długi gulasz");
    const recipes = importBook(pages);
    expect(recipes).toHaveLength(1);
    expect(recipes[0]).toMatchObject({ page: 4, incomplete: true });
  });
});

describe("one recipe once per book", () => {
  const ingredient = (name: string) => ({ name, quantity: null, unit: null, note: null, shoppingName: null, line: name });
  const draft = (patch: Partial<CookbookRecipeDraft>): CookbookRecipeDraft => ({
    title: "Zupa", page: 3, servings: 2, prepMinutes: null, instructions: "", ingredients: [], incomplete: false, warnings: [], ...patch,
  });

  function permutations<T>(items: readonly T[]): T[][] {
    if (items.length <= 1) return [[...items]];
    return items.flatMap((item, index) => permutations([...items.slice(0, index), ...items.slice(index + 1)]).map((rest) => [item, ...rest]));
  }

  /** Every arrival order, also fragment by fragment, gives the same list. */
  function expectSameInEveryOrder(recipes: CookbookRecipeDraft[], expected: CookbookRecipeDraft[]) {
    for (const order of permutations(recipes)) {
      expect(dedupeCookbookRecipes(order)).toEqual(expected);
      expect(order.reduce<CookbookRecipeDraft[]>((merged, recipe) => mergeCookbookRecipes(merged, [recipe]), [])).toEqual(expected);
    }
  }

  it("compares titles without case, spaces and diacritics, on the same or the next page", () => {
    expect(sameCookbookRecipe(draft({ title: "Żurek  Babci" }), draft({ title: "zurek babci" }))).toBe(true);
    expect(sameCookbookRecipe(draft({ page: 3 }), draft({ page: 4 }))).toBe(true);
    expect(sameCookbookRecipe(draft({ page: 3 }), draft({ page: 5 }))).toBe(false);
    expect(sameCookbookRecipe(draft({ title: "Zupa" }), draft({ title: "Zupa II" }))).toBe(false);
  });

  it("never lets a recipe without a page swallow one with a page", () => {
    expect(sameCookbookRecipe(draft({ page: 3 }), draft({ page: null }))).toBe(false);
    const placed = draft({ title: "Sos", page: 12, ingredients: [ingredient("a")] });
    const unplaced = draft({ title: "Sos", page: null, ingredients: [ingredient("a"), ingredient("b"), ingredient("c")] });
    expectSameInEveryOrder([placed, unplaced], [placed, unplaced]);
  });

  it("keeps the most complete copy of a recipe read twice across the overlap, whatever the order", () => {
    const cut = draft({ page: 10, incomplete: true, ingredients: [ingredient("a"), ingredient("b"), ingredient("c")] });
    const whole = draft({ page: 10, ingredients: [ingredient("a"), ingredient("b")], instructions: "Gotuj." });
    const nextPage = draft({ page: 11, ingredients: [ingredient("a")] });
    const other = draft({ title: "Placki", page: 10 });
    expectSameInEveryOrder([cut, whole, nextPage, other], [other, whole]);
  });

  it("keeps same-titled variants pages apart, and identical unplaced copies once", () => {
    const sauces = [
      draft({ title: "Sos", page: 10, ingredients: [ingredient("czosnek")] }),
      draft({ title: "Sos", page: 40, ingredients: [ingredient("koperek")] }),
      draft({ title: "Sos", page: null, ingredients: [ingredient("chrzan")] }),
      draft({ title: "Sos", page: null, ingredients: [ingredient("chrzan")] }),
      draft({ title: "Sos", page: null, ingredients: [ingredient("musztarda")] }),
    ];
    const expected = dedupeCookbookRecipes(sauces);
    expect(expected.map(({ page, ingredients }) => [page, ingredients[0].name])).toEqual([
      [10, "czosnek"], [40, "koperek"], [null, "chrzan"], [null, "musztarda"],
    ]);
    expectSameInEveryOrder(sauces, expected);
  });
});
