import type { AiProviderName } from "../ai/provider";

/** Limits of reading "Dodaj cokolwiek" by AI in one place. No runtime dependencies: safe for client bundles. */

const dayMs = 24 * 60 * 60 * 1000;
/** Reads per person and day; `CAPTURE_PERSON_DAILY_LIMIT` overrides it. Most sentences never leave the device. */
export const capturePersonDailyLimit = 50;
/** Reads per day for the whole instance, all people together; `CAPTURE_DAILY_LIMIT` overrides it. */
export const captureInstanceDailyLimit = 200;
/** Against a stuck key or a loop, on top of the day's limit. */
export const captureBurstLimit = { max: 15, windowMs: 10 * 60 * 1000 } as const;
export const capturePersonWindows = (daily: number) => [captureBurstLimit, { max: daily, windowMs: dayMs }];

/** `{ text, household }`: 2000 characters of any script, escaped, with room to spare. */
export const captureReadMaxBytes = 16 * 1024;
/** `POST /dodaj/zapis`: 40 entries with the longest fields. */
export const captureSaveMaxBytes = 64 * 1024;

/**
 * The person waits with the keyboard still warm, and the rules have an answer ready. So the model gets a short time; past
 * it the screen shows what the rules read.
 */
export const captureAiTimeoutMs = 15_000;
/** How long the browser waits for the whole answer, a little longer than the server does. */
export const captureClientTimeoutMs = 20_000;
/** About 90 tokens per entry; a 2000-character text rarely has more than 30. Anthropic's limit also covers its thinking. */
export const captureMaxOutputTokens: Record<AiProviderName, number> = { "openai-compatible": 4_000, openrouter: 4_000, anthropic: 6_000 };
