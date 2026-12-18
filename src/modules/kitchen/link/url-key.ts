/**
 * How "Przepis z linku" compares a link with the household's saved sources: without the `#fragment`,
 * with the host in lower case (the URL parser does that) and without a trailing `/` of the path. Pure.
 * `null` for text that is not a URL.
 */
export function recipeUrlKey(value: string): string | null {
  const text = value.trim();
  if (!URL.canParse(text)) return null;
  const url = new URL(text);
  return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, "")}${url.search}`;
}
