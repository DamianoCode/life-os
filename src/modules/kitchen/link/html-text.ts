/**
 * Text out of HTML fragments found in a page's data (recipe steps often come as `<p>…</p>`): tags
 * removed, block tags turned into line breaks, entities decoded. Plain string work, nothing is rendered
 * or run. Every function here is linear in its input (scans with `indexOf`, no backtracking patterns),
 * so a hostile page of 2 MB cannot stall the server. Pure and client-safe.
 */

/** Named entities seen in recipe pages; any other `&name;` is left as it is. */
const namedEntities: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", ensp: " ", emsp: " ", thinsp: " ", shy: "",
  ndash: "–", mdash: "—", hellip: "…", lsquo: "‘", rsquo: "’", sbquo: "‚", ldquo: "“", rdquo: "”", bdquo: "„",
  laquo: "«", raquo: "»", middot: "·", bull: "•", deg: "°", times: "×", divide: "÷", minus: "−", plusmn: "±",
  frac12: "½", frac14: "¼", frac34: "¾", frac13: "⅓", frac23: "⅔", sup2: "²", sup3: "³", micro: "µ",
  copy: "©", reg: "®", trade: "™", euro: "€", cent: "¢", pound: "£",
  oacute: "ó", Oacute: "Ó", eacute: "é", Eacute: "É", aacute: "á", Aacute: "Á", iacute: "í", uacute: "ú",
  auml: "ä", Auml: "Ä", ouml: "ö", Ouml: "Ö", uuml: "ü", Uuml: "Ü", szlig: "ß", ccedil: "ç", ntilde: "ñ",
  agrave: "à", egrave: "è", ecirc: "ê", acirc: "â", ocirc: "ô",
  // Polish letters as some editors write them.
  aogon: "ą", Aogon: "Ą", cacute: "ć", Cacute: "Ć", eogon: "ę", Eogon: "Ę", lstrok: "ł", Lstrok: "Ł",
  nacute: "ń", Nacute: "Ń", sacute: "ś", Sacute: "Ś", zacute: "ź", Zacute: "Ź", zdot: "ż", Zdot: "Ż",
};

function codePoint(value: number, original: string) {
  if (!Number.isInteger(value) || value <= 0 || value > 0x10ffff || (value >= 0xd800 && value <= 0xdfff)) return original;
  return String.fromCodePoint(value);
}

/** `&amp;`, `&#243;`, `&#xF3;`, `&oacute;` → characters. Decoded once, so `&amp;lt;` stays `&lt;`. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#\d{1,7}|#x[\da-f]{1,6}|[a-z][a-z\d]{1,31});/gi, (match, name: string) => {
    if (name[0] === "#") {
      const hex = name[1] === "x" || name[1] === "X";
      return codePoint(Number.parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10), match);
    }
    return namedEntities[name] ?? match;
  });
}

/** Tags that end a line of text. */
const blockTags = new Set(["p", "div", "li", "ul", "ol", "br", "h1", "h2", "h3", "h4", "h5", "h6", "section", "article", "tr", "table", "blockquote"]);
/** Inline tags that are dropped when a page encoded its HTML twice. */
const inlineTags = new Set(["a", "b", "i", "u", "em", "strong", "span", "small", "sup", "sub", "mark"]);
const tagName = /^<\/?([a-z][a-z\d]{0,15})(?=[\s/>]|$)/i;

/**
 * One pass over the text: tags become nothing (or a line break for block tags). `only` limits which tags
 * are removed (anything else stays as text). Comments and `<script>`/`<style>` with their content are
 * dropped; an unclosed one drops the rest. An unclosed tag stays as text.
 */
function stripTags(html: string, only?: ReadonlySet<string>): string {
  let out = "";
  let index = 0;
  // The next ">" at or after the current "<", found once and reused: the scan stays linear even with many "<".
  let nextClose = -1;
  while (index < html.length) {
    const open = html.indexOf("<", index);
    if (open < 0) {
      out += html.slice(index);
      break;
    }
    out += html.slice(index, open);
    if (!only && html.startsWith("<!--", open)) {
      const end = html.indexOf("-->", open + 4);
      if (end < 0) break;
      index = end + 3;
      continue;
    }
    if (nextClose < open) nextClose = html.indexOf(">", open);
    if (nextClose < 0) {
      // No ">" anywhere after this point: the rest is text.
      out += html.slice(open);
      break;
    }
    const close = nextClose;
    const name = tagName.exec(html.slice(open, open + 20))?.[1]?.toLowerCase();
    if (!name || (only && !only.has(name))) {
      out += "<";
      index = open + 1;
      continue;
    }
    if (!only && (name === "script" || name === "style") && html[open + 1] !== "/") {
      let end = html.indexOf("</", close);
      while (end >= 0 && html.slice(end + 2, end + 2 + name.length).toLowerCase() !== name) end = html.indexOf("</", end + 2);
      if (end < 0) break;
      const after = html.indexOf(">", end);
      index = after < 0 ? html.length : after + 1;
      continue;
    }
    if (blockTags.has(name)) out += "\n";
    index = close + 1;
  }
  return out;
}

/**
 * HTML → plain text: comments, scripts and styles dropped with their content, block tags become line
 * breaks, other tags vanish, entities decoded. A string without tags only gets its entities decoded.
 */
export function htmlToText(html: string): string {
  const text = decodeEntities(stripTags(html));
  // Some pages encode their HTML twice ("&lt;p&gt;Krok&lt;/p&gt;"): only well-known tags are removed the
  // second time, so a "<" that is really text ("< 100°C") stays.
  return text.includes("<") ? stripTags(text, new Set([...blockTags, ...inlineTags])) : text;
}
