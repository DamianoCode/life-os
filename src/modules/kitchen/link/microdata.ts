/**
 * Recipe out of a page's schema.org microdata (`itemscope itemtype="https://schema.org/Recipe"` with
 * `itemprop` inside), for pages without JSON-LD. The page is scanned once, linearly, with `indexOf` (no HTML
 * library, no backtracking patterns over the page); the items found are turned into the same object shape
 * as JSON-LD and read by the same code (`readRecipeNodes`). Nothing of the page is run or rendered. Pure.
 */
import { isRecipeNode, readRecipeNodes, type JsonObject } from "./json-ld";
import type { LinkRecipeRead } from "./types";

/** Elements open at once that are tracked; deeper ones are ignored (real pages stay far below). */
const maxOpenElements = 512;
/** How far an end tag looks down the stack for its start tag (HTML often leaves `<p>`, `<li>` unclosed). */
const maxEndTagSearch = 32;
/** Items (`itemscope`) read from one page, and values kept per item. */
const maxItems = 2_000;
const maxValuesPerItem = 1_000;
/** Properties collecting their text at the same time (nested `itemprop`). */
const maxOpenCollectors = 16;
/** Longest text kept for one value; the reader cuts further. */
const maxValueLength = 50_000;
/** Longest start tag whose attributes are read. */
const maxTagLength = 4_000;
/** Nesting of items turned into objects; deeper items are left out. */
const maxItemDepth = 8;

const voidTags = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
/** Elements whose content is not text of the page. */
const skippedTags = new Set(["script", "style", "template", "noscript", "textarea"]);
/** Tags that end a line of text (one step or ingredient per line). */
const lineTags = new Set(["p", "div", "li", "ul", "ol", "br", "h1", "h2", "h3", "h4", "h5", "h6", "section", "article", "tr", "table", "blockquote", "dt", "dd"]);

/**
 * Start tags that close an open element left unclosed, as HTML does: a new `<li>` ends the previous `<li>`,
 * a block ends an open `<p>`. The search stops at the list or table that holds them.
 */
const closedBy: Record<string, readonly string[]> = {
  li: ["li"], dt: ["dt", "dd"], dd: ["dt", "dd"], tr: ["tr", "td", "th"], td: ["td", "th"], th: ["td", "th"], option: ["option"],
  p: ["p"], div: ["p"], ul: ["p"], ol: ["p"], table: ["p"], section: ["p"], article: ["p"], blockquote: ["p"],
  h1: ["p"], h2: ["p"], h3: ["p"], h4: ["p"], h5: ["p"], h6: ["p"],
};
const scopeTags = new Set(["ul", "ol", "dl", "table", "tbody", "thead", "select", "div", "section", "article", "body", "html"]);

type Item = { types: string[]; props: Map<string, (string | Item)[]>; count: number };
type Collector = { parts: string[]; length: number; item: Item; names: string[] };
type Open = { name: string; item?: Item; collector?: Collector };

/** Attributes of a start tag (`name="value"`, `name='value'`, `name=value`, `name`), names in lower case. */
export function tagAttributes(tag: string): Map<string, string> {
  const attributes = new Map<string, string>();
  let index = 0;
  const length = tag.length;
  const space = (char: string) => char === " " || char === "\n" || char === "\t" || char === "\r" || char === "\f" || char === "/";
  while (index < length) {
    while (index < length && space(tag[index])) index += 1;
    const start = index;
    while (index < length && !space(tag[index]) && tag[index] !== "=") index += 1;
    const name = tag.slice(start, index).toLowerCase();
    if (!name) {
      index += 1;
      continue;
    }
    while (index < length && (tag[index] === " " || tag[index] === "\n" || tag[index] === "\t")) index += 1;
    let value = "";
    if (tag[index] === "=") {
      index += 1;
      while (index < length && (tag[index] === " " || tag[index] === "\n" || tag[index] === "\t")) index += 1;
      const quote = tag[index];
      if (quote === "\"" || quote === "'") {
        const end = tag.indexOf(quote, index + 1);
        value = tag.slice(index + 1, end < 0 ? length : end);
        index = end < 0 ? length : end + 1;
      } else {
        const start = index;
        // An unquoted value may hold "/" (a URL); only white space ends it.
        while (index < length && !/\s/.test(tag[index])) index += 1;
        value = tag.slice(start, index);
      }
    }
    if (!attributes.has(name)) attributes.set(name, value);
  }
  return attributes;
}

/** The value an element gives its property without its text (`<meta content>`, `<time datetime>`…), else `null`. */
function attributeValue(name: string, attributes: Map<string, string>): string | null {
  if (name === "meta") return attributes.get("content") ?? "";
  if (name === "time" && attributes.has("datetime")) return attributes.get("datetime") ?? "";
  if ((name === "data" || name === "meter") && attributes.has("value")) return attributes.get("value") ?? "";
  if (name === "img" || name === "audio" || name === "video" || name === "source") return attributes.get("src") ?? "";
  if (name === "a" || name === "link" || name === "area") return attributes.get("href") ?? "";
  // Not in the standard, but common: `<span itemprop="totalTime" content="PT30M">30 min</span>`.
  return attributes.get("content") ?? null;
}

function addValue(item: Item, names: readonly string[], value: string | Item) {
  for (const name of names) {
    if (item.count >= maxValuesPerItem) return;
    item.count += 1;
    const values = item.props.get(name);
    if (values) values.push(value);
    else item.props.set(name, [value]);
  }
}

/** Every item of the page; `recipes` are the Recipe items in page order (at most 20). */
export function microdataItems(html: string): { recipes: Item[]; items: number } {
  const recipes: Item[] = [];
  const open: Open[] = [];
  const items: Item[] = [];
  const collectors: Collector[] = [];
  let itemCount = 0;

  const collect = (text: string) => {
    for (const collector of collectors) {
      if (collector.length >= maxValueLength) continue;
      const part = text.slice(0, maxValueLength - collector.length);
      collector.parts.push(part);
      collector.length += part.length;
    }
  };
  const close = (entry: Open) => {
    if (entry.collector) {
      collectors.pop();
      addValue(entry.collector.item, entry.collector.names, entry.collector.parts.join(""));
    }
    if (entry.item) items.pop();
    if (lineTags.has(entry.name)) collect("\n");
  };

  let index = 0;
  while (index < html.length) {
    const lt = html.indexOf("<", index);
    if (lt < 0) {
      collect(html.slice(index));
      break;
    }
    if (lt > index) collect(html.slice(index, lt));
    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      if (end < 0) break;
      index = end + 3;
      continue;
    }
    const gt = html.indexOf(">", lt);
    if (gt < 0) break;
    const ending = html[lt + 1] === "/";
    let nameEnd = lt + (ending ? 2 : 1);
    const nameStart = nameEnd;
    while (nameEnd < gt && /[a-zA-Z0-9-]/.test(html[nameEnd])) nameEnd += 1;
    const name = html.slice(nameStart, nameEnd).toLowerCase();
    index = gt + 1;
    if (!name || !/^[a-z]/.test(name)) {
      // "<" that starts no tag ("< 100°C", "<!doctype>").
      if (!html.startsWith("<!", lt)) collect(html.slice(lt, gt + 1));
      continue;
    }

    if (ending) {
      const bottom = Math.max(0, open.length - maxEndTagSearch);
      for (let at = open.length - 1; at >= bottom; at -= 1) {
        if (open[at].name !== name) continue;
        while (open.length > at) close(open.pop() as Open);
        break;
      }
      if (name === "br" || name === "p") collect("\n");
      continue;
    }

    if (skippedTags.has(name)) {
      let end = html.indexOf("</", gt);
      while (end >= 0 && html.slice(end + 2, end + 2 + name.length).toLowerCase() !== name) end = html.indexOf("</", end + 2);
      if (end < 0) break;
      const after = html.indexOf(">", end);
      index = after < 0 ? html.length : after + 1;
      continue;
    }

    const closes = closedBy[name];
    if (closes) {
      const bottom = Math.max(0, open.length - maxEndTagSearch);
      for (let at = open.length - 1; at >= bottom; at -= 1) {
        if (closes.includes(open[at].name)) {
          while (open.length > at) close(open.pop() as Open);
          break;
        }
        if (scopeTags.has(open[at].name)) break;
      }
    }
    if (lineTags.has(name)) collect("\n");
    const selfClosing = voidTags.has(name) || html[gt - 1] === "/";
    const tracked = open.length < maxOpenElements;
    const attributes = gt - lt <= maxTagLength ? tagAttributes(html.slice(nameEnd, gt)) : new Map<string, string>();
    const owner = items.at(-1) ?? null;
    const props = (attributes.get("itemprop") ?? "").split(/\s+/).filter(Boolean).slice(0, 8);
    const entry: Open = { name };

    if (attributes.has("itemscope") && tracked && !selfClosing && itemCount < maxItems) {
      itemCount += 1;
      const item: Item = { types: (attributes.get("itemtype") ?? "").split(/\s+/).filter(Boolean).slice(0, 8), props: new Map(), count: 0 };
      if (owner && props.length > 0) addValue(owner, props, item);
      if (recipes.length < 20 && isRecipeNode({ "@type": item.types })) recipes.push(item);
      entry.item = item;
      items.push(item);
    } else if (owner && props.length > 0) {
      const value = attributeValue(name, attributes);
      if (value !== null || selfClosing) addValue(owner, props, value ?? "");
      else if (tracked && collectors.length < maxOpenCollectors) {
        entry.collector = { parts: [], length: 0, item: owner, names: props };
        collectors.push(entry.collector);
      }
    }
    if (!selfClosing && tracked) open.push(entry);
  }
  while (open.length > 0) close(open.pop() as Open);
  return { recipes, items: itemCount };
}

/** An item in the JSON-LD shape: `@type` from `itemtype`, one value as itself, several as a list. */
export function itemObject(item: Item, depth = 0): JsonObject {
  const object: JsonObject = { "@type": item.types };
  for (const [name, values] of item.props) {
    const converted = values
      .filter((value) => typeof value === "string" || depth < maxItemDepth)
      .map((value) => typeof value === "string" ? value : itemObject(value, depth + 1));
    if (converted.length > 0) object[name] = converted.length === 1 ? converted[0] : converted;
  }
  return object;
}

/**
 * The page's recipe from microdata, or `null`. A Recipe item that gives neither ingredients nor steps is not
 * taken: some sites mark only the title and description, and a form with just a title would look read.
 */
export function readMicrodataRecipe(html: string): LinkRecipeRead | null {
  const nodes = microdataItems(html).recipes.map((item) => itemObject(item))
    .filter((node) => node.recipeIngredient !== undefined || node.ingredients !== undefined || node.recipeInstructions !== undefined);
  return readRecipeNodes(nodes);
}
