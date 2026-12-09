import { createAiLimits, formatRetryAfter, readDailyLimit, type AiLimitDecision, type RateWindow } from "../../ai/rate-limit";
import { receiptInstanceDailyLimit, receiptRateLimits } from "./limits";

export { createRateLimiter, formatRetryAfter, type RateDecision, type RateWindow } from "../../ai/rate-limit";

export function rateLimitMessage(retryAfterMs: number) {
  return `Wykorzystano limit odczytów paragonów. Spróbuj ponownie ${formatRetryAfter(retryAfterMs)} albo wpisz dane ręcznie.`;
}

export function instanceLimitMessage(retryAfterMs: number) {
  return `Wykorzystano dzienny limit odczytów paragonów w tej aplikacji. Spróbuj ponownie ${formatRetryAfter(retryAfterMs)} albo wpisz dane ręcznie.`;
}

export type ReceiptLimitDecision = AiLimitDecision;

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

/** One set of limits for the whole process, shared by every request. */
export const receiptLimits = createReceiptLimits({ instanceDaily: readInstanceDailyLimit() });
