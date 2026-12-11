import { createAiLimits, formatRetryAfter, readDailyLimit, type RateWindow } from "../../ai/rate-limit";
import { receiptInstanceDailyLimit, receiptRateLimits } from "./limits";

export function rateLimitMessage(retryAfterMs: number) {
  return `Wykorzystano limit odczytów paragonów. Spróbuj ponownie ${formatRetryAfter(retryAfterMs)} albo wpisz dane ręcznie.`;
}

export function instanceLimitMessage(retryAfterMs: number) {
  return `Wykorzystano dzienny limit odczytów paragonów w tej aplikacji. Spróbuj ponownie ${formatRetryAfter(retryAfterMs)} albo wpisz dane ręcznie.`;
}

/**
 * Both limits of receipt reading: per person, and one shared daily count for the whole instance,
 * because anyone can sign up and create a household (`createAiLimits`).
 */
export function createReceiptLimits({ perUser = receiptRateLimits, instanceDaily = receiptInstanceDailyLimit, now = Date.now }: {
  perUser?: readonly RateWindow[]; instanceDaily?: number; now?: () => number;
} = {}) {
  return createAiLimits({ perUser, instanceDaily, now, personMessage: rateLimitMessage, instanceMessage: instanceLimitMessage });
}

/** `RECEIPT_DAILY_LIMIT`: a positive whole number; anything else keeps the default. */
export function readInstanceDailyLimit(env: Record<string, string | undefined> = process.env) {
  return readDailyLimit(env, "RECEIPT_DAILY_LIMIT", receiptInstanceDailyLimit);
}

const shared = globalThis as typeof globalThis & { lifeOsReceiptLimits?: ReturnType<typeof createReceiptLimits> };

/**
 * One set of limits for the whole process, shared by every request and by both read routes (`/budzet/paragon` and
 * `/zakupy/paragon`). Kept on `globalThis`: a production build may bundle this module once per route, and each copy
 * would otherwise count on its own.
 */
export const receiptLimits = shared.lifeOsReceiptLimits ??= createReceiptLimits({ instanceDaily: readInstanceDailyLimit() });
