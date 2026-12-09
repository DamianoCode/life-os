import { describe, expect, it } from "vitest";
import {
  chunkCookbookPages, cutText, fragmentText, pageMarker, sourcePageFor, type CookbookPage,
} from "../../src/modules/kitchen/cookbook/chunks";
import { dedupeCookbookRecipes, mergeCookbookRecipes, sameCookbookRecipe } from "../../src/modules/kitchen/cookbook/dedupe";
import { cookbookChunkMaxChars, cookbookFragmentMaxChars, cookbookFragmentMaxPages } from "../../src/modules/kitchen/cookbook/limits";
import { normalizeCookbookFragment, type CookbookRecipeDraft } from "../../src/modules/kitchen/cookbook/normalize";

const filler = (page: number, length = 1000) => `Strona ${page}. ${"Tekst wymyślonej książki. ".repeat(Math.ceil(length / 26))}`.slice(0, length);
const book = (count: number, length = 1000): CookbookPage[] =>
  Array.from({ length: count }, (_, index) => ({ page: index + 1, text: filler(index + 1, length) }));
const pagesOf = (chunks: ReturnType<typeof chunkCookbookPages>) => chunks.map(({ pages }) => pages.map(({ page }) => page));

describe("splitting a book into fragments", () => {
  it("overlaps every fragment with the last page of the one before", () => {
    expect(pagesOf(chunkCookbookPages(book(10, 3000)))).toEqual([[1, 2, 3], [3, 4, 5, 6], [6, 7, 8, 9], [9, 10]]);
  });

  it("ends a fragment after the page limit, the overlap page included", () => {
    expect(pagesOf(chunkCookbookPages(book(12, 100), { maxPages: 4 }))).toEqual([[1, 2, 3, 4], [4, 5, 6, 7], [7, 8, 9, 10], [10, 11, 12]]);
  });

  it("leaves out pages without text, also as the overlap", () => {
    const pages = book(6, 3000).map((page) => (page.page === 3 || page.page === 4 ? { ...page, text: "  12 " } : page));
    expect(pagesOf(chunkCookbookPages(pages))).toEqual([[1, 2, 5], [5, 6]]);
    expect(chunkCookbookPages([{ page: 1, text: "" }])).toEqual([]);
  });

  it("cuts a page longer than a fragment and sends it alone with its overlap page", () => {
    const pages = [{ page: 1, text: filler(1, 2000) }, { page: 2, text: filler(2, 25_000) }, { page: 3, text: filler(3, 2000) }];
    const chunks = chunkCookbookPages(pages);
    expect(pagesOf(chunks)).toEqual([[1], [1, 2], [2, 3]]);
    expect(chunks[1]).toMatchObject({ cutPages: [2] });
    expect(chunks[1].pages[1].text).toHaveLength(cookbookChunkMaxChars);
  });

  it("never makes a fragment the server refuses", () => {
    for (const length of [10, 900, 4999, 5001, 9999, 10_001, 30_000]) {
      for (const chunk of chunkCookbookPages(book(25, length))) {
        expect(chunk.pages.length).toBeLessThanOrEqual(cookbookFragmentMaxPages);
        expect(chunk.pages.reduce((sum, { text }) => sum + text.length, 0)).toBeLessThanOrEqual(cookbookFragmentMaxChars);
      }
    }
  });

  it("covers every page with text, in order", () => {
    const chunks = chunkCookbookPages(book(40, 2500));
    expect([...new Set(pagesOf(chunks).flat())]).toEqual(Array.from({ length: 40 }, (_, index) => index + 1));
  });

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
    // Fragment 1 is pages 1–3, fragment 2 starts with page 3 again: the recipe starts on 3 and ends on 4.
    pages[2] = recipePage(3, "PRZEPIS: Zupa graniczna\n2 ziemniaki\n1 marchewka");
    pages[3] = recipePage(4, "1 l wody\nKrok 1: gotuj.\nKoniec przepisu.\nKONIEC: Zupa graniczna");
    expect(pagesOf(chunkCookbookPages(pages)).slice(0, 2)).toEqual([[1, 2, 3], [3, 4, 5, 6]]);

    const recipes = importBook(pages);
    expect(recipes).toHaveLength(1);
    expect(recipes[0]).toMatchObject({ title: "Zupa graniczna", page: 3, incomplete: false });
    expect(recipes[0].ingredients.map(({ name }) => name)).toEqual(["ziemniaki", "marchewka", "wody"]);
    expect(recipes[0].warnings).not.toContain(expect.stringContaining("niepełny"));
  });

  it("comes out once when it sits on the overlap page itself", () => {
    const pages = book(10, 2800);
    pages[5] = recipePage(6, "PRZEPIS: Placki na styku\n3 jajka\nKrok 1: smaż.\nKONIEC: Placki na styku");
    const recipes = importBook(pages);
    expect(recipes).toHaveLength(1);
    expect(recipes[0]).toMatchObject({ page: 6, incomplete: false });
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
