import { createAiLimits, formatRetryAfter, readDailyLimit, type RateWindow } from "../../ai/rate-limit";
import { cookbookConcurrentInstance, cookbookConcurrentPerUser, cookbookInstanceDailyLimit, cookbookRateLimits } from "./limits";

/** "za 10 min." but "za 2 godz." (the abbreviation's dot ends the sentence). */
const retry = (retryAfterMs: number) => `Spróbuj ponownie ${formatRetryAfter(retryAfterMs).replace(/(?<!\.)$/, ".")}`;
export const cookbookRateLimitMessage = (retryAfterMs: number) => `Wykorzystano limit odczytu książek. ${retry(retryAfterMs)}`;
export const cookbookInstanceLimitMessage = (retryAfterMs: number) =>
  `Wykorzystano dzienny limit odczytu książek w tej aplikacji. ${retry(retryAfterMs)}`;

/** Fragments per person and per instance; separate counters from receipts. */
export function createCookbookLimits({ perUser = cookbookRateLimits, instanceDaily = cookbookInstanceDailyLimit, now = Date.now }: {
  perUser?: readonly RateWindow[]; instanceDaily?: number; now?: () => number;
} = {}) {
  return createAiLimits({ perUser, instanceDaily, now, personMessage: cookbookRateLimitMessage, instanceMessage: cookbookInstanceLimitMessage });
}

/** `COOKBOOK_DAILY_LIMIT`: fragments per day for the whole instance; a positive whole number, otherwise the default. */
export function readCookbookDailyLimit(env: Record<string, string | undefined> = process.env) {
  return readDailyLimit(env, "COOKBOOK_DAILY_LIMIT", cookbookInstanceDailyLimit);
}

export const cookbookBusyMessage = "Trwa już odczyt innych fragmentów. Spróbuję za chwilę.";
/** How long the import screen waits before trying a fragment again when reads are busy. */
export const cookbookBusyRetryMs = 5_000;

export type InFlightDecision = { allowed: true; release: () => void } | { allowed: false; error: string; retryAfterMs: number };

/**
 * Reads running at the same time, per person and for the whole process, so several tabs cannot
 * send a book's fragments to the provider all at once. A slot is taken before the daily limit and
 * given back when the read ends (`release`, once).
 */
export function createInFlightLimits({ perUser = cookbookConcurrentPerUser, instance = cookbookConcurrentInstance } = {}) {
  const running = new Map<string, number>();
  let total = 0;
  return {
    acquire(userId: string): InFlightDecision {
      const mine = running.get(userId) ?? 0;
      if (mine >= perUser || total >= instance) return { allowed: false, error: cookbookBusyMessage, retryAfterMs: cookbookBusyRetryMs };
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

export const cookbookInFlight = createInFlightLimits();

/** One set of limits for the whole process, shared by every request. */
export const cookbookLimits = createCookbookLimits({ instanceDaily: readCookbookDailyLimit() });
