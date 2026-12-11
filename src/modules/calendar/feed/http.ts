import { createRateLimiter, type RateWindow } from "../../ai/rate-limit";
import { buildCalendar, feedEtag, type FeedEvent } from "./ics";
import { hashFeedToken, parseFeedTokenParam } from "./token";

const minute = 60_000;
/** Per link: calendar apps poll every hour or so; this leaves room for manual refreshes and several devices. */
export const feedTokenLimits: readonly RateWindow[] = [{ max: 30, windowMs: 10 * minute }, { max: 300, windowMs: 24 * 60 * minute }];
/** Per instance, every request counted (also unknown links), so guessing cannot load the database without end. */
export const feedInstanceLimits: readonly RateWindow[] = [{ max: 600, windowMs: minute }];

/**
 * Two counters: the instance counts every request (also unknown links, before the lookup), a link only its own
 * fetches once the lookup found it. Keys come from existing links only, so random tokens cannot grow the map.
 */
export function createFeedLimits(now: () => number = Date.now) {
  const tokens = createRateLimiter(feedTokenLimits, now);
  const instance = createRateLimiter(feedInstanceLimits, now);
  return {
    takeInstance: () => instance.take("*"),
    takeLink: (tokenHash: string) => tokens.take(tokenHash),
    /** How many links have counted fetches (for tests). */
    linkCount: () => tokens.size(),
  };
}

export type FeedLimits = ReturnType<typeof createFeedLimits>;

export type FeedDeps = {
  findUser: (tokenHash: string) => Promise<string | null>;
  load: (userId: string, cutoff: string) => Promise<FeedEvent[]>;
  touch: (userId: string, tokenHash: string) => Promise<void>;
  limits: FeedLimits;
  /** The feed's 12-month cutoff for today (Warsaw). */
  cutoff: () => string;
  /** Errors go here without the address (the token is in it). */
  logError?: (message: string, error: unknown) => void;
};

/** Never cached by a shared cache; a calendar app may keep it a few minutes. The link itself is the secret. */
const baseHeaders = {
  "Cache-Control": "private, max-age=300",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
} as const;

function notFound() {
  return new Response("Nie znaleziono.\n", {
    status: 404,
    headers: { ...baseHeaders, "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" },
  });
}

function tooMany(retryAfterMs: number) {
  return new Response("Za dużo pobrań. Spróbuj później.\n", {
    status: 429,
    headers: {
      ...baseHeaders, "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8",
      "Retry-After": String(Math.max(1, Math.ceil(retryAfterMs / 1000))),
    },
  });
}

/** Whether `If-None-Match` names this ETag (weak comparison, `*` too). */
export function etagMatches(header: string | null, etag: string): boolean {
  if (!header) return false;
  const bare = (tag: string) => tag.trim().replace(/^W\//, "");
  return header.split(",").some((tag) => tag.trim() === "*" || bare(tag) === bare(etag));
}

/**
 * GET of the feed, without a session. An unknown, disabled or malformed token goes the same way (a hash and one
 * lookup) and gets the same 404, so the answer says nothing about why. The token never reaches a log.
 */
export async function handleFeedGet(request: Request, segment: string, deps: FeedDeps): Promise<Response> {
  const token = parseFeedTokenParam(segment);
  // A malformed segment is hashed and looked up like any other, so it takes the same path.
  const tokenHash = hashFeedToken(token ?? segment);
  const shared = deps.limits.takeInstance();
  if (!shared.allowed) return tooMany(shared.retryAfterMs);
  try {
    const owner = await deps.findUser(tokenHash);
    if (!owner || !token) return notFound();
    const own = deps.limits.takeLink(tokenHash);
    if (!own.allowed) return tooMany(own.retryAfterMs);
    const cutoff = deps.cutoff();
    const events = await deps.load(owner, cutoff);
    await deps.touch(owner, tokenHash).catch((error: unknown) => deps.logError?.("Nie zapisano użycia kanału kalendarza.", error));
    const etag = feedEtag(events, cutoff);
    const headers = { ...baseHeaders, ETag: etag };
    if (etagMatches(request.headers.get("if-none-match"), etag)) return new Response(null, { status: 304, headers });
    return new Response(buildCalendar(events, cutoff), {
      status: 200,
      headers: { ...headers, "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'inline; filename="life-os.ics"' },
    });
  } catch (error) {
    deps.logError?.("Nie udało się zbudować kanału kalendarza.", error);
    return new Response("Błąd serwera.\n", {
      status: 500, headers: { ...baseHeaders, "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}
