import { createAiLimits, formatRetryAfter, readDailyLimit } from "../ai/rate-limit";
import { captureInstanceDailyLimit, capturePersonDailyLimit, capturePersonWindows } from "./limits";

type Env = Record<string, string | undefined>;

const personMessage = (retryAfterMs: number) => `Limit odczytu przez AI wróci ${formatRetryAfter(retryAfterMs)}.`;
const instanceMessage = (retryAfterMs: number) => `Dzienny limit odczytu przez AI w tej aplikacji wróci ${formatRetryAfter(retryAfterMs)}.`;

/** Reads per person and for the whole instance; counters separate from the other AI features. */
export function createCaptureLimits({ personDaily = capturePersonDailyLimit, instanceDaily = captureInstanceDailyLimit, now = Date.now }: {
  personDaily?: number; instanceDaily?: number; now?: () => number;
} = {}) {
  return createAiLimits({ perUser: capturePersonWindows(personDaily), instanceDaily, now, personMessage, instanceMessage });
}

/** `CAPTURE_PERSON_DAILY_LIMIT` and `CAPTURE_DAILY_LIMIT`: positive whole numbers; anything else keeps the default. */
export const readCaptureLimits = (env: Env = process.env) => ({
  personDaily: readDailyLimit(env, "CAPTURE_PERSON_DAILY_LIMIT", capturePersonDailyLimit),
  instanceDaily: readDailyLimit(env, "CAPTURE_DAILY_LIMIT", captureInstanceDailyLimit),
});

const shared = globalThis as typeof globalThis & { lifeOsCaptureLimits?: ReturnType<typeof createCaptureLimits> };

/** One set for the whole process; on `globalThis`, because a production build may bundle this module more than once. */
export const captureLimits = shared.lifeOsCaptureLimits ??= createCaptureLimits(readCaptureLimits());
