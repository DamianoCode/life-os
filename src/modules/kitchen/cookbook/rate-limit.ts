import { createAiLimits, formatRetryAfter, readDailyLimit, type RateWindow } from "../../ai/rate-limit";
import { cookbookInstanceDailyLimit, cookbookRateLimits } from "./limits";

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

/** One set of limits for the whole process, shared by every request. */
export const cookbookLimits = createCookbookLimits({ instanceDaily: readCookbookDailyLimit() });
