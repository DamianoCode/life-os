import { describe, expect, it } from "vitest";
import { decodeEntities, htmlToText } from "../../src/modules/kitchen/link/html-text";
import {
  findRecipeNodes, instructionLines, isoDurationMinutes, jsonLdBlocks, linkWarnings, readJsonLdRecipe, yieldServings,
} from "../../src/modules/kitchen/link/json-ld";
import { recipeUrlKey } from "../../src/modules/kitchen/link/url-key";
import { recipeInputSchema } from "../../src/modules/kitchen/validation";

// Made-up pages only: no content copied from real recipe sites.
const page = (...blocks: (unknown | string)[]) => `<!doctype html><html lang="pl"><head><title>Strona próbna</title>
${blocks.map((block) => `<script type="application/ld+json">${typeof block === "string" ? block : JSON.stringify(block)}</script>`).join("\n")}
</head><body><h1>Coś innego niż przepis</h1></body></html>`;

const soup = {
  "@context": "https://schema.org",
  "@type": "Recipe",
  name: "Zupa z dyni próbnej",
  recipeYield: "4 porcje",
  totalTime: "PT1H10M",
  recipeIngredient: ["500 g dyni", "2 łyżki oliwy", "1 cebula", "sól do smaku"],
  recipeInstructions: [
    { "@type": "HowToStep", text: "Pokrój dynię w kostkę." },
    { "@type": "HowToStep", text: "Podsmaż cebulę na oliwie." },
    { "@type": "HowToStep", text: "Gotuj 30 minut i zmiksuj." },
  ],
};

describe("readJsonLdRecipe", () => {
  it("reads a plain Recipe block into the form's values", () => {
    const read = readJsonLdRecipe(page(soup));
    expect(read).not.toBeNull();
    expect(read!.recipe).toEqual({
      title: "Zupa z dyni próbnej", servings: 4, prepMinutes: 70, sourceUrl: null, sourceBook: null, sourcePage: null,
      instructions: "Pokrój dynię w kostkę.\nPodsmaż cebulę na oliwie.\nGotuj 30 minut i zmiksuj.",
      ingredients: [
        { quantity: 500, unit: "g", name: "dyni", note: null, usuallyAtHome: false, shoppingName: null },
        { quantity: 2, unit: "lyzka", name: "oliwy", note: null, usuallyAtHome: false, shoppingName: null },
        { quantity: 1, unit: null, name: "cebula", note: null, usuallyAtHome: false, shoppingName: null },
        expect.objectContaining({ quantity: null, name: "sól" }),
      ],
    });
    expect(read!.warnings).toEqual([]);
    expect(recipeInputSchema.safeParse(read!.recipe).success).toBe(true);
  });

  it("finds the recipe inside @graph, with @type as a list and a schema.org URL", () => {
    const graph = {
      "@context": "https://schema.org",
      "@graph": [
        { "@type": "WebSite", name: "Blog próbny" },
        { "@type": "BreadcrumbList", itemListElement: [] },
        { ...soup, "@type": ["Recipe", "NewsArticle"], name: "Placki z grafu" },
      ],
    };
    expect(readJsonLdRecipe(page(graph))?.recipe.title).toBe("Placki z grafu");
    expect(readJsonLdRecipe(page({ ...soup, "@type": "https://schema.org/Recipe", name: "Pełny adres typu" }))?.recipe.title).toBe("Pełny adres typu");
    expect(readJsonLdRecipe(page({ "@type": "WebPage", mainEntity: { ...soup, name: "W środku strony" } }))?.recipe.title).toBe("W środku strony");
    expect(readJsonLdRecipe(page([{ "@type": "Organization" }, { ...soup, name: "Z tablicy" }]))?.recipe.title).toBe("Z tablicy");
  });

  it("keeps reading when one block is broken JSON", () => {
    const html = page("{ to nie jest json", { ...soup, name: "Po zepsutym bloku" });
    expect(readJsonLdRecipe(html)?.recipe.title).toBe("Po zepsutym bloku");
  });

  it("reads HowToSection steps with the section name as a heading line", () => {
    const sections = {
      ...soup,
      recipeInstructions: [
        { "@type": "HowToSection", name: "Ciasto", itemListElement: [
          { "@type": "HowToStep", text: "Wymieszaj mąkę z jajkami." },
          { "@type": "HowToStep", text: "Odstaw na 30 minut." },
        ] },
        { "@type": "HowToSection", name: "Farsz:", itemListElement: [{ "@type": "HowToStep", name: "Podsmaż pieczarki." }] },
      ],
    };
    expect(readJsonLdRecipe(page(sections))?.recipe.instructions).toBe("Ciasto:\nWymieszaj mąkę z jajkami.\nOdstaw na 30 minut.\nFarsz:\nPodsmaż pieczarki.");
  });

  it("reads steps given as HTML text, a list of strings or one string with line breaks", () => {
    expect(instructionLines("<p>Krok pierwszy.</p><p>Krok&nbsp;drugi &amp; ostatni.</p>")).toEqual(["Krok pierwszy.", "Krok drugi & ostatni."]);
    expect(instructionLines(["Umyj.", "  Pokrój. ", ""])).toEqual(["Umyj.", "Pokrój."]);
    expect(instructionLines("Gotuj.\r\nOdcedź.<br>Podawaj.")).toEqual(["Gotuj.", "Odcedź.", "Podawaj."]);
    expect(instructionLines({ "@type": "ItemList", itemListElement: [{ "@type": "HowToStep", text: "Z listy." }] })).toEqual(["Z listy."]);
    expect(instructionLines("&lt;p&gt;Dwa razy zakodowany&lt;/p&gt;")).toEqual(["Dwa razy zakodowany"]);
  });

  it("decodes HTML entities and strips tags from every text", () => {
    const encoded = {
      ...soup,
      name: "Pierogi z &quot;ruskim&quot; farszem &#8211; wersja <b>próbna</b>",
      recipeIngredient: ["200 g m&#261;ki", "1 szklanka mleka &amp; wody", "<a href=\"/x\">sól</a>"],
    };
    const read = readJsonLdRecipe(page(encoded))!;
    expect(read.recipe.title).toBe("Pierogi z \"ruskim\" farszem – wersja próbna");
    expect(read.recipe.ingredients.map(({ name }) => name)).toEqual(["mąki", "mleka & wody", "sól"]);
    expect(decodeEntities("&oacute;&#xF3;&#243;&amp;lt;&nieznana;")).toBe("óóó&lt;&nieznana;");
    expect(htmlToText("<script>alert(1)</script>Tekst<!-- ukryty -->")).toBe("Tekst");
    expect(htmlToText("<STYLE>p{}</Style>Gotuj < 100°C, potem <b>mieszaj</b>")).toBe("Gotuj < 100°C, potem mieszaj");
    expect(htmlToText("Tekst <a href=\"x\" bez końca")).toBe("Tekst <a href=\"x\" bez końca");
  });

  it("drops ingredient sub-headings and keeps at most 60 ingredients", () => {
    const many = { ...soup, recipeIngredient: ["Ciasto:", ...Array.from({ length: 70 }, (_, index) => `${index + 1} g składnika ${index + 1}`)] };
    const read = readJsonLdRecipe(page(many))!;
    expect(read.recipe.ingredients).toHaveLength(60);
    expect(read.recipe.ingredients[0].name).toBe("składnika 1");
    expect(read.warnings).toContain(linkWarnings.tooManyIngredients);
  });

  it("cuts long texts to the database's limits with warnings", () => {
    const long = { ...soup, name: "Bardzo ".repeat(30), recipeInstructions: ["Mieszaj. ".repeat(3000)] };
    const read = readJsonLdRecipe(page(long))!;
    expect(read.recipe.title.length).toBeLessThanOrEqual(120);
    expect(read.recipe.instructions.length).toBeLessThanOrEqual(20_000);
    expect(read.warnings).toEqual(expect.arrayContaining([linkWarnings.titleCut, linkWarnings.instructionsCut]));
  });

  it("assumes 4 servings with a warning when the page gives none, and clamps out-of-range ones", () => {
    const none = readJsonLdRecipe(page({ ...soup, recipeYield: undefined }))!;
    expect(none.recipe.servings).toBe(4);
    expect(none.warnings).toContain(linkWarnings.noServings);
    const many = readJsonLdRecipe(page({ ...soup, recipeYield: "120 ciasteczek" }))!;
    expect(many.recipe.servings).toBe(50);
    expect(many.warnings).toContain(linkWarnings.servingsOutOfRange);
  });

  it("adds prep and cook time without a total, and skips a time out of range", () => {
    expect(readJsonLdRecipe(page({ ...soup, totalTime: undefined, prepTime: "PT15M", cookTime: "PT1H" }))!.recipe.prepMinutes).toBe(75);
    const year = readJsonLdRecipe(page({ ...soup, totalTime: "P1Y" }))!;
    expect(year.recipe.prepMinutes).toBeNull();
    expect(year.warnings).toContain(linkWarnings.prepOutOfRange);
    expect(readJsonLdRecipe(page({ ...soup, totalTime: "P0Y0M0DT0H35M0S" }))!.recipe.prepMinutes).toBe(35);
    const long = readJsonLdRecipe(page({ ...soup, totalTime: "P2DT1H" }))!;
    expect(long.recipe.prepMinutes).toBeNull();
    expect(long.warnings).toContain(linkWarnings.prepOutOfRange);
    expect(readJsonLdRecipe(page({ ...soup, totalTime: "nie wiem" }))!.recipe.prepMinutes).toBeNull();
  });

  it("takes the fullest of several recipes and says so", () => {
    const small = { ...soup, name: "Sos do zupy", recipeIngredient: ["1 łyżka masła"], recipeInstructions: "Roztop." };
    const read = readJsonLdRecipe(page(small, { ...soup, name: "Zupa główna" }))!;
    expect(read.recipe.title).toBe("Zupa główna");
    expect(read.warnings).toContain(linkWarnings.severalRecipes("Zupa główna"));
  });

  it("returns null without a readable recipe", () => {
    expect(readJsonLdRecipe("<html><body><h1>Zupa</h1><p>200 g dyni</p></body></html>")).toBeNull();
    expect(readJsonLdRecipe(page({ "@type": "Article", name: "Artykuł" }))).toBeNull();
    expect(readJsonLdRecipe(page("{ zepsuty")) ).toBeNull();
    expect(readJsonLdRecipe(page({ "@type": "Recipe", name: "   " }))).toBeNull();
    expect(readJsonLdRecipe("")).toBeNull();
  });

  it("only reads script blocks of type application/ld+json", () => {
    const html = `<script>var recipe = ${JSON.stringify(soup)}</script>
<script type="text/template">${JSON.stringify(soup)}</script>
<SCRIPT TYPE='application/ld+json; charset=utf-8'>${JSON.stringify({ ...soup, name: "Wielkie litery" })}</SCRIPT>`;
    expect(jsonLdBlocks(html)).toHaveLength(1);
    expect(readJsonLdRecipe(html)?.recipe.title).toBe("Wielkie litery");
  });

  it("stays fast on hostile 2 MB pages (no backtracking over the page)", () => {
    const size = 2 * 1024 * 1024;
    const hostile = [
      '<script type="application/ld+json">'.repeat(size / 35),
      "<script ".repeat(size / 8),
      `<script${" a".repeat(size / 2)}`,
      page({ ...soup, recipeIngredient: [`1 ${"a ".repeat(size / 4)}`], recipeInstructions: "<p ".repeat(size / 6), recipeYield: `1${" ".repeat(size / 4)}x` }),
    ];
    const started = performance.now();
    for (const html of hostile) readJsonLdRecipe(html);
    for (const text of ["<a ".repeat(size / 3), "<!--".repeat(size / 4), "<script>".repeat(size / 8), "&".repeat(size), "&lt;p ".repeat(size / 6)]) htmlToText(text);
    expect(performance.now() - started).toBeLessThan(2_000);
  });

  it("reads each of many Recipe nodes once and at most 20 (one huge recipe among thousands of small ones)", () => {
    const huge = { ...soup, name: "Duży", recipeInstructions: Array.from({ length: 26 }, () => "Mieszaj. ".repeat(5_500)) };
    const small = Array.from({ length: 20_000 }, () => ({ "@type": "Recipe", name: "a" }));
    const started = performance.now();
    const read = readJsonLdRecipe(page([huge, ...small]));
    expect(performance.now() - started).toBeLessThan(3_000);
    expect(read?.recipe.title).toBe("Duży");
  });

  it("survives arrays nested 200 000 levels deep in any field", () => {
    const deep = (inner: string) => `${"[".repeat(200_000)}${inner}${"]".repeat(200_000)}`;
    for (const field of ["name", "recipeYield", "recipeIngredient", "recipeInstructions"]) {
      const node = `{"@type":"Recipe","name":"Głęboki","recipeIngredient":["1 jajko"],"${field}":${deep('"4"')}}`;
      expect(() => readJsonLdRecipe(page(node)), field).not.toThrow();
    }
  });

  it("warns when no ingredient has an amount (names only)", () => {
    const names = readJsonLdRecipe(page({ ...soup, recipeIngredient: ["mąka", "mleko", "jajka"] }))!;
    expect(names.warnings).toContain(linkWarnings.noQuantities);
    expect(readJsonLdRecipe(page(soup))!.warnings).not.toContain(linkWarnings.noQuantities);
  });

  it("adds prep and cook time when the total is zero", () => {
    expect(readJsonLdRecipe(page({ ...soup, totalTime: "PT0M", prepTime: "PT10M", cookTime: "PT20M" }))!.recipe.prepMinutes).toBe(30);
  });

  it("does not loop on shared or deep structures", () => {
    const deep: Record<string, unknown> = { "@type": "Thing" };
    let cursor = deep;
    for (let index = 0; index < 50; index += 1) {
      cursor.child = { "@type": "Thing" };
      cursor = cursor.child as Record<string, unknown>;
    }
    cursor.child = soup;
    expect(findRecipeNodes([deep])).toEqual([]);
  });
});

describe("yieldServings", () => {
  it.each([
    [4, 4], ["4", 4], ["4 porcje", 4], ["4-6 osób", 4], ["6–8", 6], ["2 do 3 porcji", 2], ["Serves 2", 2], [["6", "6 porcji"], 6],
    [["porcje", "na 3 osoby"], 3], ["dużo", null], [null, null], [2.5, 2],
  ])("reads %j as %j", (value, servings) => {
    expect(yieldServings(value)).toBe(servings);
  });
});

describe("isoDurationMinutes", () => {
  it.each([
    ["PT1H30M", 90], ["PT90M", 90], ["PT45S", 1], ["PT0.5H", 30], ["P1DT2H", 1560], ["P0DT0H20M", 20], ["pt20m", 20], ["PT", null], ["P", null],
    ["30 minut", null], [30, null], ["P0Y0M0DT0H35M0S", 35], ["P1W", 10_080], ["P0Y0M1DT1H", 1500], ["P1M", 43_200], ["P1Y", 525_600],
    ["P0Y0M0D", 0], ["PT20M1H", null],
  ])("reads %j as %j", (value, minutes) => {
    expect(isoDurationMinutes(value)).toBe(minutes);
  });
});

describe("recipeUrlKey", () => {
  it("ignores the fragment, the host's case and a trailing slash", () => {
    const key = recipeUrlKey("https://przepisy.example/zupa");
    expect(recipeUrlKey("https://PRZEPISY.example/zupa/#komentarze")).toBe(key);
    expect(recipeUrlKey("https://przepisy.example/zupa//")).toBe(key);
    expect(recipeUrlKey("https://przepisy.example/zupa?porcje=2")).not.toBe(key);
    expect(recipeUrlKey("nie adres")).toBeNull();
  });
});
