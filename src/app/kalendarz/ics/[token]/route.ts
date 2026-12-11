import { todayInWarsaw } from "@/lib/warsaw-date";
import { createFeedLimits, handleFeedGet, type FeedLimits } from "@/modules/calendar/feed/http";
import { findCalendarFeedUser, loadCalendarFeed, touchCalendarFeed } from "@/modules/calendar/feed/service";

const shared = globalThis as typeof globalThis & { lifeOsCalendarFeedLimits?: FeedLimits };
/** One set of counters per process (a build may bundle this module more than once). */
const limits = shared.lifeOsCalendarFeedLimits ??= createFeedLimits();

/**
 * The private ICS feed a calendar app subscribes to (`/kalendarz/ics/<token>.ics`).
 * No session: the token names the person, whose events are then read as them under RLS. Read only.
 */
export async function GET(request: Request, context: RouteContext<"/kalendarz/ics/[token]">) {
  const { token } = await context.params;
  return handleFeedGet(request, token, {
    findUser: findCalendarFeedUser,
    load: loadCalendarFeed,
    touch: touchCalendarFeed,
    limits,
    today: () => todayInWarsaw(),
    trustProxy: process.env.TRUST_PROXY,
    // Never the request's address, which holds the token.
    log: (level, message, detail) => console[level](message, detail ?? ""),
  });
}

/**
 * Some apps and link checkers ask with HEAD first. It is the same request as GET (same limits, same `last_used_at`);
 * the server sends the headers without the body.
 */
export const HEAD = GET;
