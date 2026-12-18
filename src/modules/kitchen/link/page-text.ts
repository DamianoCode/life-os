/**
 * The main text of a recipe page for the AI reader: the part of the page a person reads, without menus,
 * sidebars, forms, footers and comments, with headings and list items on their own lines. Plain string
 * work like `html-text.ts`: every scan moves forward with `indexOf` (no backtracking patterns over the
 * page) and never searches the same part of the page twice for the same pattern, so a hostile page of
 * 2 MB is read in milliseconds. Pure and client-safe.
 */
import { decodeEntities, htmlToText } from "./html-text";
import { linkAiPageTextMaxChars } from "./limits";

/** Elements dropped with everything inside, wherever they are. */
const droppedEverywhere = ["script", "style", "noscript", "template", "svg", "iframe", "object", "canvas", "select", "button"];
/** Page furniture: dropped with its content. `header` only outside an `<article>`/`<main>` (there it holds the title). */
const furniture = ["nav", "aside", "form", "footer", "dialog"];
/**
 * Containers dropped by their attributes: readers' comments (`id`/`class` says so) and the furniture
 * marked only by an ARIA role (a `<div role="navigation">` menu). Only elements that always have a
 * closing tag, so a dropped one never swallows the rest of the page.
 */
const markedContainers = new Set(["div", "section", "ol", "ul", "header", "footer"]);
const commentMarker = /\b(?:id|class)\s*=\s*["'][^"']{0,300}?(?:comment|komentarz)/i;
const furnitureRole = /\brole\s*=\s*["']?\s*(?:navigation|banner|contentinfo|complementary|search|menu|menubar)\b/i;
/** An `<article>` with less text than this is a teaser (related posts), not the recipe. */
const articleMinChars = 500;
/** Top-level elements compared when choosing the main part; real pages have a handful. */
const maxCandidates = 50;
/** Longest opening tag read for its attributes. */
const maxTagLength = 1000;

const asciiLower = (text: string) => text.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());

/**
 * `indexOf(">", from)` for calls with growing `from`: the answer is kept and reused while it is still
 * ahead, so many "<" without a ">" (a hostile page) do not make each call scan to the end again.
 */
function closingBrackets(lower: string) {
  let found = -2;
  return (from: number) => {
    if (found === -1 || found >= from) return found;
    found = lower.indexOf(">", from);
    return found;
  };
}

/** Whether the tag name at `end` (just after `<name`) really ends there (`<header` is not `<head`). */
const nameEnds = (lower: string, end: number) => end >= lower.length || /[\s/>]/.test(lower[end]);

/** Elements whose content is raw text: the first `</name` ends them, a `<name` inside is not nesting. */
const rawTextElements = new Set(["script", "style", "noscript", "iframe", "textarea", "xmp", "title"]);

/**
 * `indexOf(pattern, from)` for calls with growing `from`, with `lower.length` as the sentinel for "none
 * left". The answer is reused while it is still ahead and never searched for again once it is the
 * sentinel, so every part of the page is scanned for the pattern at most once.
 */
function occurrences(lower: string, pattern: string) {
  let found = -1;
  return (from: number) => {
    if (found >= from || found === lower.length) return found;
    const at = lower.indexOf(pattern, from);
    found = at < 0 ? lower.length : at;
    return found;
  };
}

/**
 * The searches of one pass over one document, shared by every `elementEnd` of the pass: one
 * `occurrences` per pattern, so many sibling elements (thousands of `<nav></nav>`) do not each search
 * the rest of the page again for a pattern that is not there. Positions asked for only grow within a pass.
 */
type Scanner = { lower: string; bracket: (from: number) => number; find: (pattern: string) => (from: number) => number };

function createScanner(lower: string): Scanner {
  const searches = new Map<string, (from: number) => number>();
  return {
    lower,
    bracket: closingBrackets(lower),
    find(pattern) {
      let search = searches.get(pattern);
      if (!search) searches.set(pattern, search = occurrences(lower, pattern));
      return search;
    },
  };
}

/**
 * Index just after the element whose content starts at `from`: its matching `</name …>`, with nested
 * elements of the same name counted and HTML comments skipped (a `<div>` in a comment is not one). In a
 * raw-text element (`script`, `style`…) the first `</name` ends it. An unclosed element (or comment) runs
 * to the end of the text. Linear over the whole pass: each of `<!--`, `-->`, `<name` and `</name` is
 * searched for over each part of the page at most once (`Scanner`).
 */
function elementEnd(scanner: Scanner, name: string, from: number): { contentEnd: number; end: number } {
  const { lower } = scanner;
  const close = `</${name}`;
  const nextClose = scanner.find(close);
  const rest = { contentEnd: lower.length, end: lower.length };
  const closeTag = (at: number) => {
    const tagEnd = scanner.bracket(at);
    return { contentEnd: at, end: tagEnd < 0 ? lower.length : tagEnd + 1 };
  };
  if (rawTextElements.has(name)) {
    let index = from;
    while (true) {
      const closeAt = nextClose(index);
      if (closeAt === lower.length) return rest;
      if (nameEnds(lower, closeAt + close.length)) return closeTag(closeAt);
      index = closeAt + close.length;
    }
  }
  const nextOpen = scanner.find(`<${name}`);
  const nextComment = scanner.find("<!--");
  const nextCommentEnd = scanner.find("-->");
  let depth = 1;
  let index = from;
  while (true) {
    const open = nextOpen(index);
    const closeAt = nextClose(index);
    const comment = nextComment(index);
    const at = Math.min(open, closeAt, comment);
    if (at === lower.length) return rest;
    if (at === comment) {
      const commentEnd = nextCommentEnd(comment + 4);
      if (commentEnd === lower.length) return rest;
      index = commentEnd + 3;
    } else if (at === closeAt) {
      if (!nameEnds(lower, closeAt + close.length)) {
        index = closeAt + close.length;
        continue;
      }
      depth -= 1;
      const tag = closeTag(closeAt);
      if (depth === 0) return tag;
      index = tag.end;
    } else {
      if (nameEnds(lower, open + name.length + 1)) depth += 1;
      index = open + name.length + 1;
    }
  }
}

type Span = { start: number; contentStart: number; contentEnd: number; end: number };

/** Top-level `<name>` elements of `lower` in page order (at most `limit`); nested ones are inside their parent. */
function topLevel(lower: string, name: string, limit = maxCandidates): Span[] {
  const spans: Span[] = [];
  const open = `<${name}`;
  const scanner = createScanner(lower);
  let index = 0;
  while (spans.length < limit) {
    const start = lower.indexOf(open, index);
    if (start < 0) break;
    if (!nameEnds(lower, start + open.length)) {
      index = start + open.length;
      continue;
    }
    const tagEnd = scanner.bracket(start);
    if (tagEnd < 0) break;
    const { contentEnd, end } = elementEnd(scanner, name, tagEnd + 1);
    spans.push({ start, contentStart: tagEnd + 1, contentEnd, end });
    index = end;
  }
  return spans;
}

/**
 * The page without the named elements and their content, and without HTML comments. One pass: at each
 * `<`, a dropped element is skipped to its end (`elementEnd`), anything else is kept as it is.
 */
function dropElements(html: string, names: ReadonlySet<string>, dropMarked: boolean): string {
  const lower = asciiLower(html);
  const scanner = createScanner(lower);
  let out = "";
  let index = 0;
  while (index < html.length) {
    const open = lower.indexOf("<", index);
    if (open < 0) {
      out += html.slice(index);
      break;
    }
    out += html.slice(index, open);
    if (lower.startsWith("<!--", open)) {
      const end = scanner.find("-->")(open + 4);
      if (end === lower.length) break;
      index = end + 3;
      continue;
    }
    const name = /^<([a-z][a-z\d-]{0,15})(?=[\s/>]|$)/.exec(lower.slice(open, open + 18))?.[1];
    const tagEnd = name ? scanner.bracket(open) : -1;
    const tag = tagEnd < 0 ? "" : html.slice(open, Math.min(tagEnd + 1, open + maxTagLength));
    const marked = name !== undefined && markedContainers.has(name) && (commentMarker.test(tag) || furnitureRole.test(tag));
    if (name && tagEnd >= 0 && (names.has(name) || (dropMarked && marked))) {
      // A self-closing `<svg … />` has no content to skip.
      index = html[tagEnd - 1] === "/" ? tagEnd + 1 : elementEnd(scanner, name, tagEnd + 1).end;
      continue;
    }
    out += "<";
    index = open + 1;
  }
  return out;
}

/**
 * The part of the page that holds the recipe: the `<article>` with the most text (blogs wrap the post in
 * one; related posts are short articles), else the first `<main>`, else `<body>`, else the whole page.
 * `inContent` says whether the choice was an article or main (their own `<header>` holds the title).
 */
function mainPart(html: string): { html: string; inContent: boolean } {
  const lower = asciiLower(html);
  let best: { html: string; length: number } | null = null;
  for (const span of topLevel(lower, "article")) {
    const part = html.slice(span.contentStart, span.contentEnd);
    const length = htmlToText(part).replace(/\s+/g, " ").trim().length;
    if (length >= articleMinChars && (!best || length > best.length)) best = { html: part, length };
  }
  if (best) return { html: best.html, inContent: true };
  const [main] = topLevel(lower, "main", 1);
  if (main) return { html: html.slice(main.contentStart, main.contentEnd), inContent: true };
  const [body] = topLevel(lower, "body", 1);
  return { html: body ? html.slice(body.contentStart, body.contentEnd) : html, inContent: false };
}

/** Text lines: spaces collapsed, blank lines and repeated lines in a row removed. */
function cleanLines(text: string): string {
  const lines: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    // Control characters (except tab) and lone surrogates would only confuse the model.
    const line = raw.replace(/[\u0000-\u0008\u000b-\u001f\u007f]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "")
      .replace(/\s+/g, " ").trim();
    if (line && line !== lines.at(-1)) lines.push(line);
  }
  return lines.join("\n");
}

/** Where the ingredient list starts ("Składniki", "Składniki na ciasto:", "Ingredients"); -1 when the text has none. */
function ingredientsHeading(text: string): number {
  const match = /(?:^|\n)(?:składniki|ingredients)\b[^\n]{0,60}(?:\n|$)/i.exec(text);
  return match ? match.index : -1;
}

/** How much text above "Składniki" stays when the window has to move: the title, servings and time are usually there. */
const contextBeforeIngredients = 2_000;

/**
 * At most `max` characters of the page's main text, cut at a line break. When the text is longer and
 * its "Składniki" heading would fall outside the first `max` characters (a long story before the
 * recipe), the window starts a little above that heading instead of at the top.
 */
export function cutPageText(text: string, max = linkAiPageTextMaxChars): string {
  if (text.length <= max) return text;
  const heading = ingredientsHeading(text);
  let start = 0;
  if (heading > max - contextBeforeIngredients * 2) {
    const from = Math.max(0, heading - contextBeforeIngredients);
    const lineStart = text.lastIndexOf("\n", from);
    start = lineStart < 0 ? 0 : lineStart + 1;
  }
  const window = text.slice(start, start + max);
  // A window that reaches the end of the text keeps its last line (often the recipe's last step).
  if (start + max >= text.length) return window;
  const lineEnd = window.lastIndexOf("\n");
  return lineEnd > max / 2 ? window.slice(0, lineEnd) : window;
}

/**
 * The page's main text for the AI reader: scripts, styles, menus, sidebars, forms, footers, comment
 * sections and HTML comments removed; `<header>` too, unless it is inside the chosen article or main;
 * headings, paragraphs and list items on their own lines; entities decoded; cut by `cutPageText`.
 */
export function mainPageText(html: string, max = linkAiPageTextMaxChars): string {
  const withoutCode = dropElements(html, new Set(droppedEverywhere), true);
  const part = mainPart(withoutCode);
  const names = new Set(part.inContent ? furniture : [...furniture, "header"]);
  return cutPageText(cleanLines(htmlToText(dropElements(part.html, names, true))), max);
}

/** `content` of a `<meta>` tag whose `property` or `name` is `key`, decoded and on one line. */
function metaContent(html: string, lower: string, key: string): string | null {
  let index = 0;
  for (let seen = 0; seen < 500; seen += 1) {
    const start = lower.indexOf("<meta", index);
    if (start < 0) return null;
    const end = lower.indexOf(">", start);
    if (end < 0) return null;
    index = end + 1;
    const tag = html.slice(start, Math.min(end + 1, start + maxTagLength));
    const property = /\b(?:property|name)\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1];
    if (property?.trim().toLowerCase() !== key) continue;
    const content = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    const value = decodeEntities(content?.[1] ?? content?.[2] ?? "").replace(/\s+/g, " ").trim();
    if (value) return value;
  }
  return null;
}

/**
 * The page's own title for the model as a hint: OpenGraph `og:title`, else the first `<h1>`, else
 * `<title>`. At most 200 characters; `null` when the page names none.
 */
export function pageTitleHint(html: string): string | null {
  const lower = asciiLower(html);
  const fromOpenGraph = metaContent(html, lower, "og:title");
  if (fromOpenGraph) return fromOpenGraph.slice(0, 200);
  // A "<h1>" written in a script or comment is not the page's heading.
  const page = dropElements(html, new Set(droppedEverywhere), false);
  const pageLower = asciiLower(page);
  const fromElement = (name: string) => {
    const [span] = topLevel(pageLower, name, 1);
    return span ? htmlToText(page.slice(span.contentStart, Math.min(span.contentEnd, span.contentStart + 2_000))).replace(/\s+/g, " ").trim() : "";
  };
  const title = fromElement("h1") || fromElement("title");
  return title ? title.slice(0, 200) : null;
}
