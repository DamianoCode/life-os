/**
 * Fetches one public web page for a person (a recipe link): the first place where the server opens an
 * address it got from a person, so every step is guarded against SSRF. In order, for the first address
 * and again for each redirect: the URL (`checkPageUrl`), every address its host resolves to
 * (`isPublicAddress`), then a connection pinned to the checked address (`requestPinned`). One deadline
 * covers DNS, all redirects and the body; the body is read as a stream and cut at `maxBytes`.
 *
 * The test seam is `resolve` and `transport`: tests can serve a page from localhost by resolving a
 * made-up host to a public-looking address and connecting wherever they like. The address check
 * itself cannot be replaced, and there is no switch to turn it off.
 */
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { isPublicAddress, unbracket } from "./address";
import { SafeFetchError } from "./errors";
import { nodeTransport, type Transport, type TransportResponse } from "./transport";

export const pageUrlMaxLength = 2000;
export const pageFetchTimeoutMs = 10_000;
export const pageMaxBytes = 2 * 1024 * 1024;
export const pageMaxRedirects = 5;

/** Every A and AAAA address of a host name. */
export type ResolveHost = (hostname: string) => Promise<{ address: string; family: 4 | 6 }[]>;

export const systemResolve: ResolveHost = async (hostname) => {
  const answers = await lookup(hostname, { all: true, verbatim: true });
  return answers.map(({ address, family }) => ({ address, family: family === 6 ? 6 : 4 }));
};

export type FetchedPage = {
  /** Where the page really is, after redirects. */
  url: string;
  html: string;
};

export type SafeFetchOptions = {
  /** The request's own signal: a person who leaves the page stops the fetch. */
  signal?: AbortSignal;
  resolve?: ResolveHost;
  transport?: Transport;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
};

const htmlTypes = new Set(["text/html", "application/xhtml+xml"]);
const redirectStatuses = new Set([301, 302, 303, 307, 308]);
/** A generic browser-like client name, nothing about the person or the instance. */
const userAgent = "Mozilla/5.0 (compatible; LifeOS-recipe-reader/1.0)";

/**
 * A URL the server may open: `http:` or `https:` with its default port, no user name or password, at
 * most 2000 characters. An IP address written in the URL must be public; a host name is checked after DNS.
 */
export function checkPageUrl(raw: string): URL {
  const text = raw.trim();
  if (!text || text.length > pageUrlMaxLength || !URL.canParse(text)) throw new SafeFetchError("invalid_url");
  const url = new URL(text);
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new SafeFetchError("invalid_url", url.protocol);
  if (url.username || url.password) throw new SafeFetchError("invalid_url", "credentials");
  // `URL` drops a default port, so anything left is not 80 for http or 443 for https.
  if (url.port !== "") throw new SafeFetchError("blocked_address", `port ${url.port}`);
  if (!url.hostname) throw new SafeFetchError("invalid_url", "host");
  const host = unbracket(url.hostname);
  if (isIP(host) !== 0 && !isPublicAddress(host)) throw new SafeFetchError("blocked_address", "literal");
  return url;
}

/** The address to connect to: every address of the host must be public, otherwise none is used. */
async function checkedAddress(url: URL, resolve: ResolveHost, signal: AbortSignal): Promise<{ address: string; family: 4 | 6 }> {
  const host = unbracket(url.hostname);
  const family = isIP(host);
  if (family !== 0) return { address: host, family: family === 6 ? 6 : 4 };
  let answers: { address: string; family: 4 | 6 }[];
  try {
    // DNS cannot be cancelled; the race lets the deadline win anyway.
    answers = await Promise.race([resolve(host), aborted(signal)]);
  } catch (error) {
    if (signal.aborted) throw error;
    throw new SafeFetchError("network", "dns");
  }
  if (answers.length === 0) throw new SafeFetchError("network", "dns");
  // One private address is enough to refuse: a later connection might pick it.
  if (answers.some(({ address }) => !isPublicAddress(address))) throw new SafeFetchError("blocked_address", "dns");
  // IPv4 first: a server (or container) often has no IPv6 route, and every answer is public anyway.
  return answers.find(({ family }) => family === 4) ?? answers[0];
}

/** Rejects once the signal aborts. Only for `Promise.race`; marked handled, so a race already won leaves no unhandled rejection. */
function aborted(signal: AbortSignal): Promise<never> {
  const promise = new Promise<never>((_, reject) => {
    if (signal.aborted) reject(signal.reason);
    else signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
  promise.catch(() => {});
  return promise;
}

/** `text/html; charset=windows-1250` → `{ type: "text/html", charset: "windows-1250" }`. */
export function parseContentType(value: string | undefined) {
  const [type = "", ...params] = (value ?? "").split(";");
  const charset = params.map((param) => /^\s*charset\s*=\s*"?([^";\s]+)"?/i.exec(param)?.[1]).find(Boolean) ?? null;
  return { type: type.trim().toLowerCase(), charset };
}

/** The charset of a `<meta>` near the start of the page, when the headers give none. */
function metaCharset(bytes: Uint8Array): string | null {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 4096));
  return /<meta[^>]+charset\s*=\s*["']?\s*([\w.:-]+)/i.exec(head)?.[1] ?? null;
}

/** Decodes with the page's charset; an unknown label falls back to UTF-8. */
export function decodePage(bytes: Uint8Array, headerCharset: string | null): string {
  for (const label of [headerCharset, metaCharset(bytes)]) {
    if (!label) continue;
    try {
      return new TextDecoder(label).decode(bytes);
    } catch {
      // Unknown label: try the next source.
    }
  }
  return new TextDecoder("utf-8").decode(bytes);
}

async function readBody(response: TransportResponse, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(response.headers["content-length"]);
  if (Number.isFinite(declared) && declared > maxBytes) throw new SafeFetchError("too_large", "declared");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > maxBytes) throw new SafeFetchError("too_large", "streamed");
    chunks.push(chunk);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/** Fetches an HTML page by the rules above; throws `SafeFetchError` with a code. */
export async function fetchPublicPage(raw: string, options: SafeFetchOptions = {}): Promise<FetchedPage> {
  const {
    resolve = systemResolve, transport = nodeTransport, timeoutMs = pageFetchTimeoutMs, maxBytes = pageMaxBytes,
    maxRedirects = pageMaxRedirects,
  } = options;
  const deadline = AbortSignal.timeout(timeoutMs);
  const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
  let url = checkPageUrl(raw);
  try {
    for (let redirects = 0; ; redirects += 1) {
      const { address, family } = await checkedAddress(url, resolve, signal);
      // The real transport stops on the signal by itself; the race also covers one that does not.
      const response = await Promise.race([transport({
        url, address, family, signal,
        headers: {
          "user-agent": userAgent,
          accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
          "accept-language": "pl,en;q=0.5",
          "accept-encoding": "gzip, deflate, br",
        },
      }), aborted(signal)]);
      try {
        if (redirectStatuses.has(response.status)) {
          const location = response.headers.location;
          if (!location) throw new SafeFetchError("http_error", `${response.status} without location`);
          if (redirects >= maxRedirects) throw new SafeFetchError("too_many_redirects");
          // A relative `Location` is relative to the address that sent it; the next one is checked like the first.
          const next = URL.canParse(location, url) ? new URL(location, url).href : "";
          url = checkPageUrl(next);
          continue;
        }
        if (response.status < 200 || response.status > 299) throw new SafeFetchError("http_error", String(response.status));
        const { type, charset } = parseContentType(response.headers["content-type"]);
        if (!htmlTypes.has(type)) throw new SafeFetchError("not_html", type || "none");
        const bytes = await Promise.race([readBody(response, maxBytes), aborted(signal)]);
        return { url: url.href, html: decodePage(bytes, charset) };
      } finally {
        response.close();
      }
    }
  } catch (error) {
    if (deadline.aborted) throw new SafeFetchError("timeout");
    if (error instanceof SafeFetchError) throw error;
    // The person's own abort, a refused connection, a TLS error, a broken stream…
    throw new SafeFetchError("network", error instanceof Error ? error.name : undefined);
  }
}

/**
 * Sends one POST to a public HTTPS address that came from a person's browser (a push service), by the same rules: the
 * URL, every address of its host, a connection pinned to the checked one and one deadline. Never follows a redirect and
 * never reads the answer's body; only its status and headers come back.
 */
export async function postToPublicAddress(raw: string, { headers, body, resolve = systemResolve, transport = nodeTransport, timeoutMs = pageFetchTimeoutMs }:
Pick<SafeFetchOptions, "resolve" | "transport" | "timeoutMs"> & { headers: Record<string, string>; body: Uint8Array },
): Promise<Pick<TransportResponse, "status" | "headers">> {
  const signal = AbortSignal.timeout(timeoutMs);
  const url = checkPageUrl(raw);
  if (url.protocol !== "https:") throw new SafeFetchError("invalid_url", url.protocol);
  try {
    const { address, family } = await checkedAddress(url, resolve, signal);
    const response = await Promise.race([transport({ url, address, family, headers, body, signal }), aborted(signal)]);
    response.close();
    return { status: response.status, headers: response.headers };
  } catch (error) {
    if (signal.aborted) throw new SafeFetchError("timeout");
    if (error instanceof SafeFetchError) throw error;
    throw new SafeFetchError("network", error instanceof Error ? error.name : undefined);
  }
}
