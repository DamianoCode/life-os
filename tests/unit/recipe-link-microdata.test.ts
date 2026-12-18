import { describe, expect, it } from "vitest";
import { linkWarnings } from "../../src/modules/kitchen/link/json-ld";
import { itemObject, microdataItems, readMicrodataRecipe, tagAttributes } from "../../src/modules/kitchen/link/microdata";
import { recipeInputSchema } from "../../src/modules/kitchen/validation";

// Made-up HTML fragments in the style of Polish recipe sites; nothing copied from real pages.

const fullPage = `<!doctype html><html><head><title>Blog próbny</title>
<script>var recipe = { itemprop: "name" };</script><style>.x::before { content: "<div itemprop=name>"; }</style></head>
<body><header><nav><a href="/">Start</a></nav></header>
<article class="przepis" itemscope="" itemtype="http://schema.org/Recipe">
  <meta itemprop="name" content="Placki z jabłkami &amp; cynamonem"/>
  <div itemprop="author" itemscope itemtype="https://schema.org/Person"><span itemprop="name">Autorka próbna</span></div>
  <div class="porcje">Porcje: <span itemprop="recipeYield">4-5 porcji</span></div>
  <meta itemprop="prepTime" content="PT15M"><time itemprop="cookTime" datetime="PT20M">20 minut</time>
  <!-- <li itemprop="recipeIngredient">ukryty w komentarzu</li> -->
  <h3>Składniki</h3>
  <ul>
    <li itemprop="recipeIngredient">2 szklanki mąki</li>
    <li itemprop="recipeIngredient">1 szklanka mleka
    <li itemprop=recipeIngredient>2 <b>jajka</b></li>
  </ul>
  <div itemprop="recipeInstructions">
    <ol><li>Wymieszaj mąkę z mlekiem.</li><li>Dodaj jajka i jabłka.<br>Smaż na złoto.</li></ol>
  </div>
</article>
<footer><p>Stopka</p></footer></body></html>`;

describe("readMicrodataRecipe", () => {
  it("reads name, yield, times, ingredients and steps of a microdata recipe", () => {
    const read = readMicrodataRecipe(fullPage);
    expect(read).not.toBeNull();
    expect(read!.recipe).toEqual({
      title: "Placki z jabłkami & cynamonem", servings: 4, prepMinutes: 35, sourceUrl: null, sourceBook: null, sourcePage: null,
      instructions: "Wymieszaj mąkę z mlekiem.\nDodaj jajka i jabłka.\nSmaż na złoto.",
      ingredients: [
        { quantity: 2, unit: "szklanka", name: "mąki", note: null, usuallyAtHome: false },
        { quantity: 1, unit: "szklanka", name: "mleka", note: null, usuallyAtHome: false },
        { quantity: 2, unit: null, name: "jajka", note: null, usuallyAtHome: false },
      ],
    });
    expect(read!.warnings).toEqual([]);
    expect(recipeInputSchema.safeParse(read!.recipe).success).toBe(true);
  });

  it("reads a title wrapped in a heading, totalTime from a content attribute and the older `ingredients`", () => {
    const html = `<div itemscope itemtype="https://schema.org/Recipe">
<div itemprop=name><h1 class="tytul">Puszyste naleśniki</h1></div>
<span itemprop="totalTime" content="PT45M">45 min</span>
<p itemprop="ingredients">500 ml mleka</p><p itemprop="ingredients">szczypta soli</p>
<div itemprop="recipeInstructions">Wymieszaj wszystko i smaż.</div></div>`;
    const read = readMicrodataRecipe(html)!;
    expect(read.recipe.title).toBe("Puszyste naleśniki");
    expect(read.recipe.prepMinutes).toBe(45);
    expect(read.recipe.ingredients.map(({ name }) => name)).toEqual(["mleka", "soli"]);
    expect(read.warnings).toContain(linkWarnings.noServings);
  });

  it("reads nested HowToSection and HowToStep items", () => {
    const html = `<div itemscope itemtype="https://schema.org/Recipe"><h1 itemprop="name">Pierogi próbne</h1>
<span itemprop="recipeIngredient">500 g mąki</span>
<div itemprop="recipeInstructions" itemscope itemtype="https://schema.org/HowToSection"><h3 itemprop="name">Ciasto</h3>
  <div itemprop="itemListElement" itemscope itemtype="https://schema.org/HowToStep"><p itemprop="text">Zagnieć ciasto.</p></div>
  <div itemprop="itemListElement" itemscope itemtype="https://schema.org/HowToStep"><p itemprop="text">Rozwałkuj.</p></div>
</div></div>`;
    expect(readMicrodataRecipe(html)!.recipe.instructions).toBe("Ciasto:\nZagnieć ciasto.\nRozwałkuj.");
  });

  it("takes no recipe that marks only its title and description (no ingredients, no steps)", () => {
    const titleOnly = `<article itemscope itemtype="http://schema.org/Recipe"><meta itemprop="name" content="Sernik próbny"/>
<meta itemprop="description" content="Opis."/><ul><li>1 kg twarogu</li></ul></article>`;
    expect(readMicrodataRecipe(titleOnly)).toBeNull();
    expect(readMicrodataRecipe("<html><body><p>Bez mikrodanych</p></body></html>")).toBeNull();
    expect(readMicrodataRecipe(`<div itemscope itemtype="https://schema.org/Article"><span itemprop="recipeIngredient">1 jajko</span></div>`)).toBeNull();
  });

  it("takes the fullest of several recipes and says so", () => {
    const html = `<div itemscope itemtype="https://schema.org/Recipe"><b itemprop="name">Sos</b><i itemprop="recipeIngredient">1 łyżka masła</i></div>
<div itemscope itemtype="https://schema.org/Recipe"><b itemprop="name">Zupa</b><i itemprop="recipeIngredient">1 l wody</i>
<i itemprop="recipeIngredient">2 marchewki</i><p itemprop="recipeInstructions">Gotuj.</p></div>`;
    const read = readMicrodataRecipe(html)!;
    expect(read.recipe.title).toBe("Zupa");
    expect(read.warnings).toContain(linkWarnings.severalRecipes("Zupa"));
  });

  it("keeps a property inside its own item: the author's name is not the recipe's", () => {
    const [recipe] = microdataItems(fullPage).recipes;
    const object = itemObject(recipe);
    expect(object.name).toBe("Placki z jabłkami &amp; cynamonem");
    expect(object.author).toEqual({ "@type": ["https://schema.org/Person"], name: "Autorka próbna" });
  });

  it("stays fast and bounded on hostile 2 MB pages", () => {
    const size = 2 * 1024 * 1024;
    const recipeOpen = '<div itemscope itemtype="https://schema.org/Recipe">';
    const hostile = [
      recipeOpen.repeat(size / recipeOpen.length),
      "<div>".repeat(size / 5),
      `${recipeOpen}<b itemprop="name">x</b>${'<span itemprop="recipeIngredient">'.repeat(size / 36)}`,
      `${recipeOpen}${"<i itemprop=recipeIngredient itemscope>".repeat(size / 40)}`,
      "<".repeat(size),
      `<div ${"a".repeat(size)}>`,
      `${recipeOpen}<b itemprop="name">x</b><p itemprop="recipeInstructions">${"tekst ".repeat(size / 6)}`,
      `<script>${"<div itemscope>".repeat(size / 16)}`,
      "<!--".repeat(size / 4),
      `${recipeOpen}${"</".repeat(size / 2)}`,
    ];
    const started = performance.now();
    for (const html of hostile) expect(() => readMicrodataRecipe(html)).not.toThrow();
    expect(performance.now() - started).toBeLessThan(3_000);
    expect(microdataItems(hostile[0]).recipes.length).toBeLessThanOrEqual(20);
  });
});

describe("tagAttributes", () => {
  it("reads quoted, unquoted and bare attributes", () => {
    const attributes = tagAttributes(` itemprop=name itemscope="" itemtype='http://schema.org/Recipe' content=https://x.example/a/b data-x / `);
    expect(Object.fromEntries(attributes)).toEqual({
      itemprop: "name", itemscope: "", itemtype: "http://schema.org/Recipe", content: "https://x.example/a/b", "data-x": "",
    });
  });
});
