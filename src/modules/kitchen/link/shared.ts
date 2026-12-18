/**
 * "Udostępnij → Life OS": the recipe link from what a phone shares, and when "Nowy przepis" may read it on its own.
 * Pure, no network: the share handler only redirects, the read itself stays the "Wczytaj" route's job.
 */

/** Each shared field is looked at up to this many characters; the rest is ignored. */
export const sharedFieldMaxChars = 4096;
/** Same limit as the "Link do przepisu" field. */
export const sharedLinkMaxChars = 2000;

/** `/przepisy/nowy?bez-linku`: something was shared, but it had no link. The page shows its own fixed text. */
export const NO_SHARED_LINK_PARAM = "bez-linku";

/** Where the share handler sends the person: "Nowy przepis" with the link, or with the "no link" note. */
export function sharedLinkRedirect(content: SharedContent): string {
  const link = pickSharedLink(content);
  return link ? `/przepisy/nowy?link=${encodeURIComponent(link)}` : `/przepisy/nowy?${NO_SHARED_LINK_PARAM}=1`;
}

export type SharedContent = { title?: string | null; text?: string | null; url?: string | null };

// Characters that end an address in running text ("Naleśniki https://… - Kwestia Smaku").
const endsAddress = (char: string) => char.trim() === "" || `<>"\`{}|\\^`.includes(char);
// Punctuation that usually belongs to the sentence, not the address.
const trailingPunctuation = `.,;:!?'"»”’)]}`;

/** An absolute http(s) address the "Wczytaj" route can try, within the field's limit. */
export function isWebAddress(value: string): boolean {
  if (value.length === 0 || value.length > sharedLinkMaxChars || !URL.canParse(value)) return false;
  const url = new URL(value);
  return (url.protocol === "http:" || url.protocol === "https:") && url.hostname !== "";
}

const pairs: Record<string, string> = { ")": "(", "]": "[", "}": "{" };

function count(text: string, char: string) {
  let found = 0;
  for (let index = text.indexOf(char); index >= 0; index = text.indexOf(char, index + 1)) found += 1;
  return found;
}

/** Drops sentence punctuation after an address; a closing bracket stays when it closes one inside (Wikipedia's "…_(potrawa)"). */
function trimTrailing(candidate: string) {
  let end = candidate.length;
  const open: Record<string, number> = {};
  const close: Record<string, number> = {};
  for (const [closing, opening] of Object.entries(pairs)) {
    open[closing] = count(candidate, opening);
    close[closing] = count(candidate, closing);
  }
  while (end > 0 && trailingPunctuation.includes(candidate[end - 1])) {
    const char = candidate[end - 1];
    if (char in pairs) {
      if (close[char] <= open[char]) break;
      close[char] -= 1;
    }
    end -= 1;
  }
  return candidate.slice(0, end);
}

/**
 * The first http(s) address in a piece of text, or null. One left-to-right pass: every character is looked at a
 * bounded number of times, with no regular expression that could backtrack on a hostile line.
 */
export function firstWebAddress(input: string): string | null {
  const truncated = input.length > sharedFieldMaxChars;
  const text = truncated ? input.slice(0, sharedFieldMaxChars) : input;
  // ASCII only: full lowercasing can change the length ("İ" becomes two characters) and shift the positions.
  const lower = text.replace(/[A-Z]/g, (char) => char.toLowerCase());
  let from = 0;
  while (from < text.length) {
    const start = lower.indexOf("http", from);
    if (start < 0) return null;
    const scheme = lower.startsWith("https://", start) ? 8 : lower.startsWith("http://", start) ? 7 : 0;
    if (scheme === 0) {
      from = start + 4;
      continue;
    }
    let end = start + scheme;
    while (end < text.length && !endsAddress(text[end])) end += 1;
    // An address cut by the limit is not the address that was shared.
    if (truncated && end === text.length) return null;
    const candidate = trimTrailing(text.slice(start, end));
    if (isWebAddress(candidate)) return candidate;
    from = end;
  }
  return null;
}

/** The link to open: first `url`, then the first address in `text`, then in `title` (Chrome on Android puts it in `text`). */
export function pickSharedLink({ title, text, url }: SharedContent): string | null {
  for (const field of [url, text, title]) {
    const found = field ? firstWebAddress(field) : null;
    if (found) return found;
  }
  return null;
}

/** `?link=` of "Nowy przepis": the first value, trimmed, within the field's limit; anything else is no link. */
export function linkParam(value: string | string[] | undefined): string {
  const first = (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
  return first.length <= sharedLinkMaxChars ? first : "";
}

type HeaderReader = { get(name: string): string | null };

/**
 * Whether "Nowy przepis" may start reading `?link=` without a click. Only for a full page load the browser made on
 * its own: the share sheet, an iOS shortcut, a typed or bookmarked address (`Sec-Fetch-Site: none`). A link on
 * another site (`cross-site`, `same-site`), an in-app navigation or return after signing in (`same-origin`, which a
 * foreign link could reach through the sign-in page) and a browser without the header only fill the field: reading
 * opens the address on the server and may spend an AI request, so it is the person's click.
 */
export function autoReadAllowed(headers: HeaderReader): boolean {
  return headers.get("sec-fetch-site") === "none"
    && headers.get("sec-fetch-mode") === "navigate"
    && headers.get("sec-fetch-dest") === "document";
}
