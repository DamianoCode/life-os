import { createRateLimiter, type RateWindow } from "../../../lib/rate-limit";
import { createAiLimits, formatRetryAfter, readDailyLimit } from "../../ai/rate-limit";
import {
  linkAiInstanceDailyLimit, linkAiRateLimits, linkBusyRetryMs, linkConcurrentInstance, linkConcurrentPerUser, linkRateLimits,
} from "./limits";

export type LinkLimitDecision = { allowed: true } | { allowed: false; error: string; retryAfterMs: number };
export type LinkSlotDecision = { allowed: true; release: () => void } | { allowed: false; error: string; retryAfterMs: number };

export const linkRateLimitMessage = (retryAfterMs: number) =>
  `Wykorzystano dzienny limit wczytywania przepisów z linków. Spróbuj ponownie ${formatRetryAfter(retryAfterMs)} albo dodaj przepis ręcznie.`;
export const linkBusyMessage = "Trwa już wczytywanie innego linku. Poczekaj chwilę i spróbuj ponownie.";

/** Links per person (`take` counts an attempt when there is room). */
export function createLinkLimits({ perUser = linkRateLimits, now = Date.now }: { perUser?: readonly RateWindow[]; now?: () => number } = {}) {
  const people = createRateLimiter(perUser, now);
  return {
    take(userId: string): LinkLimitDecision {
      const decision = people.take(userId);
      return decision.allowed ? decision : { allowed: false, error: linkRateLimitMessage(decision.retryAfterMs), retryAfterMs: decision.retryAfterMs };
    },
  };
}

export const linkAiRateLimitMessage = (retryAfterMs: number) =>
  `Wykorzystano dzienny limit odczytu przepisów przez AI. Spróbuj ponownie ${formatRetryAfter(retryAfterMs)} albo dodaj przepis ręcznie.`;
export const linkAiInstanceLimitMessage = (retryAfterMs: number) =>
  `Wykorzystano dzienny limit odczytu przepisów przez AI w tej aplikacji. Spróbuj ponownie ${formatRetryAfter(retryAfterMs)} albo dodaj przepis ręcznie.`;

/**
 * AI requests of "Przepis z linku", per person and for the whole instance; counters separate from the
 * link limit, the cookbook import and receipts.
 */
export function createLinkAiLimits({ perUser = linkAiRateLimits, instanceDaily = linkAiInstanceDailyLimit, now = Date.now }: {
  perUser?: readonly RateWindow[]; instanceDaily?: number; now?: () => number;
} = {}) {
  return createAiLimits({ perUser, instanceDaily, now, personMessage: linkAiRateLimitMessage, instanceMessage: linkAiInstanceLimitMessage });
}

/** `RECIPE_LINK_AI_DAILY_LIMIT`: AI requests per day for the whole instance; a positive whole number, otherwise the default. */
export function readLinkAiDailyLimit(env: Record<string, string | undefined> = process.env) {
  return readDailyLimit(env, "RECIPE_LINK_AI_DAILY_LIMIT", linkAiInstanceDailyLimit);
}

/** Reads running at once, per person and for the process; a slot is given back once the read ends (`release`, once). */
export function createLinkInFlight({ perUser = linkConcurrentPerUser, instance = linkConcurrentInstance } = {}) {
  const running = new Map<string, number>();
  let total = 0;
  return {
    acquire(userId: string): LinkSlotDecision {
      const mine = running.get(userId) ?? 0;
      if (mine >= perUser || total >= instance) return { allowed: false, error: linkBusyMessage, retryAfterMs: linkBusyRetryMs };
      running.set(userId, mine + 1);
      total += 1;
      let released = false;
      return {
        allowed: true,
        release() {
          if (released) return;
          released = true;
          total -= 1;
          const left = (running.get(userId) ?? 1) - 1;
          if (left > 0) running.set(userId, left);
          else running.delete(userId);
        },
      };
    },
  };
}

const shared = globalThis as typeof globalThis & {
  lifeOsLinkLimits?: ReturnType<typeof createLinkLimits>;
  lifeOsLinkInFlight?: ReturnType<typeof createLinkInFlight>;
  lifeOsLinkAiLimits?: ReturnType<typeof createLinkAiLimits>;
};

/**
 * One set of counters for the whole process. Kept on `globalThis`: a production build may bundle this
 * module more than once, and each copy would otherwise count on its own.
 */
export const linkLimits = shared.lifeOsLinkLimits ??= createLinkLimits();
export const linkInFlight = shared.lifeOsLinkInFlight ??= createLinkInFlight();
export const linkAiLimits = shared.lifeOsLinkAiLimits ??= createLinkAiLimits({ instanceDaily: readLinkAiDailyLimit() });
