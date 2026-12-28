/** The note and the steps ("podpunkty") as typed. Pure; the forms and the schemas share the limits. */
export const taskLimits = { note: 2000, steps: 50, stepTitle: 160 } as const;

/** Browsers send CRLF from a text area; the database and the comparisons use LF. `null` when nothing is written. */
export function normalizeNote(value: string): string | null {
  return value.replace(/\r\n?/g, "\n").replace(/^(?:[^\S\n]*\n)+/, "").trimEnd() || null;
}

/** One step per line, without empty lines and the bullets a pasted list may have ("- mleko", "• mleko", "- [ ] mleko"). */
export function parseSteps(text: string): string[] {
  return text.split(/\r\n?|\n/)
    .map((line) => line.trim().replace(/^[-–*•‣◦]\s+/, "").replace(/^\[[ xX]?\]\s+/, "").trim())
    .filter((line) => line !== "");
}

export type NotePart = { text: string; href?: string };

/** Splits a note into plain text and `https://` addresses. Punctuation that ends the sentence is not part of the address. */
export function noteParts(note: string): NotePart[] {
  const parts: NotePart[] = [];
  let end = 0;
  for (const match of note.matchAll(/\bhttps:\/\/[^\s<>"„”]+/g)) {
    let address = match[0].replace(/[.,;:!?'’…»\]]+$/, "");
    // "(zob. https://example.com/a)": the closing bracket belongs to the sentence unless the address opened one.
    while (address.endsWith(")") && address.split(")").length > address.split("(").length) address = address.slice(0, -1).replace(/[.,;:!?]+$/, "");
    if (!URL.canParse(address)) continue;
    if (match.index > end) parts.push({ text: note.slice(end, match.index) });
    parts.push({ text: address, href: address });
    end = match.index + address.length;
  }
  if (end < note.length) parts.push({ text: note.slice(end) });
  return parts;
}
