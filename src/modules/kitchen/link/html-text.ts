/**
 * Text out of HTML fragments found in a page's data (recipe steps often come as `<p>…</p>`): tags
 * removed, block tags turned into line breaks, entities decoded. Plain string work, nothing is rendered
 * or run. Pure and client-safe.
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

const blockTags = /<\/?(?:p|div|li|ul|ol|br|h[1-6]|section|article|tr|table|blockquote)\b[^>]*>/gi;

/**
 * HTML → plain text: comments, scripts and styles dropped with their content, block tags become line
 * breaks, other tags vanish, entities decoded. A string without tags only gets its entities decoded.
 */
export function htmlToText(html: string): string {
  const text = decodeEntities(html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    .replace(blockTags, "\n")
    .replace(/<\/?[a-z][^>]*>/gi, ""));
  // Some pages encode their HTML twice ("&lt;p&gt;Krok&lt;/p&gt;"): only well-known tags are removed the
  // second time, so a "<" that is really text ("< 100°C") stays.
  return text.replace(blockTags, "\n").replace(inlineTags, "");
}

const inlineTags = /<\/?(?:a|b|i|u|em|strong|span|small|sup|sub|mark)\b[^>]*>/gi;
