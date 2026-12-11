import { todayInWarsaw } from "@/lib/warsaw-date";
import { createFeedLimits, handleFeedGet, type FeedLimits } from "@/modules/calendar/feed/http";
import { feedCutoff } from "@/modules/calendar/feed/ics";
import { findCalendarFeedUser, loadCalendarFeed, touchCalendarFeed } from "@/modules/calendar/feed/service";

const shared = globalThis as typeof globalThis & { lifeOsCalendarFeedLimits?: FeedLimits };
/** One set of counters per process (a build may bundle this module more than once). */
const limits = shared.lifeOsCalendarFeedLimits ??= createFeedLimits();

/**
 * The private ICS feed a calendar app subscribes to (`/kalendarz/ics/<token>.ics`, also through `webcal://`).
 * No session: the token names the person, whose events are then read as them under RLS. Read only.
 */
export async function GET(request: Request, context: RouteContext<"/kalendarz/ics/[token]">) {
  const { token } = await context.params;
  return handleFeedGet(request, token, {
    findUser: findCalendarFeedUser,
    load: loadCalendarFeed,
    touch: touchCalendarFeed,
    limits,
    cutoff: () => feedCutoff(todayInWarsaw()),
    // Only the message and the error: never the request's address, which holds the token.
    logError: (message, error) => console.error(message, error instanceof Error ? error.name : "unknown"),
  });
}
