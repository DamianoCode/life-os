import { createRateLimiter, type RateDecision, type RateWindow } from "../../../lib/rate-limit";
import { buildCalendar, feedCutoff, feedEtag } from "./ics";
import type { CalendarFeed } from "./service";
import { hashFeedToken, parseFeedTokenParam } from "./token";

const minute = 60_000;
/**
 * Per client address, before the lookup (only with `TRUST_PROXY`): one client cannot use up the instance's fuse.
 * Several people behind one address (a home network) share it: 60 a minute is far above what their apps fetch.
 */
export const feedAddressLimits: readonly RateWindow[] = [{ max: 60, windowMs: minute }];
/** Per instance, every well-formed request: only a fuse for the database, far above real use. */
export const feedInstanceLimits: readonly RateWindow[] = [{ max: 6000, windowMs: minute }];
/**
 * Per existing link, after the lookup (random tokens never reach it): apps poll every few minutes to hours, several
 * devices of one person included (three Apple devices every 5 minutes are 864 fetches a day).
 */
export const feedTokenLimits: readonly RateWindow[] = [{ max: 30, windowMs: 10 * minute }, { max: 1500, windowMs: 24 * 60 * minute }];

export function createFeedLimits(now: () => number = Date.now) {
  const addresses = createRateLimiter(feedAddressLimits, now);
  const instance = createRateLimiter(feedInstanceLimits, now);
  const tokens = createRateLimiter(feedTokenLimits, now);
  return {
    takeAddress: (address: string) => addresses.take(address),
    takeInstance: () => instance.take("*"),
    takeLink: (tokenHash: string) => tokens.take(tokenHash),
    /** How many links have counted fetches (for tests). */
    linkCount: () => tokens.size(),
  };
}

export type FeedLimits = ReturnType<typeof createFeedLimits>;

/**
 * The client's address from the header a trusted proxy sets, named in `TRUST_PROXY` (e.g. `x-real-ip`, or
 * `x-forwarded-for`, where the last entry is the one the proxy appended: earlier ones come from the client). Without
 * the setting (or the header) there is no address: nothing in front of the app is known to tell the truth.
 */
export function clientAddress(headers: Headers, trustProxy: string | undefined): string | null {
  const name = trustProxy?.trim().toLowerCase();
  if (!name) return null;
  const value = headers.get(name);
  if (!value) return null;
  const entries = value.split(",").map((entry) => entry.trim()).filter(Boolean);
  return entries[entries.length - 1] ?? null;
}

export type FeedDeps = {
  findUser: (tokenHash: string) => Promise<string | null>;
  /** Null when the link is gone by the time the events are read. */
  load: (userId: string, cutoff: string, today: string, tokenHash: string) => Promise<CalendarFeed | null>;
  touch: (userId: string, tokenHash: string) => Promise<void>;
  limits: FeedLimits;
  /** Today in Warsaw. */
  today: () => string;
  /** `TRUST_PROXY`: the header a trusted proxy puts the client's address in. */
  trustProxy?: string;
  /** Errors and warnings go here without the address (the token is in it). */
  log?: (level: "error" | "warn", message: string, detail?: unknown) => void;
};

/**
 * Never stored by a shared cache, and a private one revalidates every use (`no-cache`): a disabled link stops at the
 * next fetch, not five minutes later. The link itself is the secret.
 */
const baseHeaders = {
  "Cache-Control": "private, no-cache",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
} as const;

const plain = { ...baseHeaders, "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" } as const;

function notFound() {
  return new Response("Nie znaleziono.\n", { status: 404, headers: plain });
}

function tooMany(decision: Extract<RateDecision, { allowed: false }>) {
  return new Response("Za dużo pobrań. Spróbuj później.\n", {
    status: 429, headers: { ...plain, "Retry-After": String(Math.max(1, Math.ceil(decision.retryAfterMs / 1000))) },
  });
}

/** Whether `If-None-Match` names this ETag (weak comparison, `*` too). */
export function etagMatches(header: string | null, etag: string): boolean {
  if (!header) return false;
  const bare = (tag: string) => tag.trim().replace(/^W\//, "");
  return header.split(",").some((tag) => tag.trim() === "*" || bare(tag) === bare(etag));
}

/**
 * GET of the feed, without a session, in this order: a segment that cannot be a token gets the 404 at once (no SQL, no
 * counter); the client's address limit (with `TRUST_PROXY`); the instance fuse; the lookup (unknown and disabled links
 * get the same 404); the link's own limit; the events, with the link checked again in their snapshot. The token never
 * reaches a log.
 */
export async function handleFeedGet(request: Request, segment: string, deps: FeedDeps): Promise<Response> {
  const token = parseFeedTokenParam(segment);
  if (!token) return notFound();
  const address = clientAddress(request.headers, deps.trustProxy);
  if (address) {
    const decision = deps.limits.takeAddress(address);
    if (!decision.allowed) return tooMany(decision);
  }
  const shared = deps.limits.takeInstance();
  if (!shared.allowed) return tooMany(shared);
  const tokenHash = hashFeedToken(token);
  try {
    const owner = await deps.findUser(tokenHash);
    if (!owner) return notFound();
    const own = deps.limits.takeLink(tokenHash);
    if (!own.allowed) return tooMany(own);
    const today = deps.today();
    const cutoff = feedCutoff(today);
    const feed = await deps.load(owner, cutoff, today, tokenHash);
    if (!feed) return notFound();
    await deps.touch(owner, tokenHash).catch((error: unknown) => deps.log?.("error", "Nie zapisano użycia kanału kalendarza.", errorName(error)));
    const etag = feedEtag(feed.entries, cutoff);
    const headers = { ...baseHeaders, ETag: etag };
    if (etagMatches(request.headers.get("if-none-match"), etag)) return new Response(null, { status: 304, headers });
    const { text, omitted } = buildCalendar(feed.entries);
    if (feed.omitted + omitted > 0) {
      deps.log?.("warn", "Kanał kalendarza zawiera tylko część wydarzeń.", { userId: owner, omitted: feed.omitted + omitted });
    }
    return new Response(text, {
      status: 200,
      headers: { ...headers, "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'inline; filename="life-os.ics"' },
    });
  } catch (error) {
    deps.log?.("error", "Nie udało się zbudować kanału kalendarza.", errorName(error));
    return new Response("Błąd serwera.\n", { status: 500, headers: plain });
  }
}

/** Only the kind of error: a database error's text may carry query parameters. */
function errorName(error: unknown) {
  return error instanceof Error ? error.name : "unknown";
}
