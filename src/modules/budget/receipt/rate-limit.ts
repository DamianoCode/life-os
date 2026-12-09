import { receiptRateLimits } from "./limits";

export type RateWindow = { max: number; windowMs: number };
export type RateDecision = { allowed: true } | { allowed: false; retryAfterMs: number };

/**
 * Sliding-window counter of attempts per key, kept in process memory. It is enough for one
 * server process: a restart forgets the counts and several processes would each count on
 * their own. `take` counts the attempt only when every window still has room.
 */
export function createRateLimiter(windows: readonly RateWindow[], now: () => number = Date.now) {
  const longest = Math.max(...windows.map(({ windowMs }) => windowMs));
  const attempts = new Map<string, number[]>();

  function recent(key: string, at: number) {
    const kept = (attempts.get(key) ?? []).filter((time) => time > at - longest);
    if (kept.length > 0) attempts.set(key, kept);
    else attempts.delete(key);
    return kept;
  }

  function sweep(at: number) {
    for (const key of [...attempts.keys()]) recent(key, at);
  }

  return {
    take(key: string): RateDecision {
      const at = now();
      // Keys of people who stopped reading receipts would otherwise stay forever.
      if (attempts.size > 1000) sweep(at);
      const times = recent(key, at);
      let retryAfterMs = 0;
      for (const { max, windowMs } of windows) {
        const inWindow = times.filter((time) => time > at - windowMs);
        if (inWindow.length >= max) {
          // The attempt that frees a slot is the oldest one that still fills the window.
          retryAfterMs = Math.max(retryAfterMs, inWindow[inWindow.length - max] + windowMs - at);
        }
      }
      if (retryAfterMs > 0) return { allowed: false, retryAfterMs };
      attempts.set(key, [...times, at]);
      return { allowed: true };
    },
  };
}

/** "za 7 min", "za 1 godz. 5 min": always rounded up to a whole minute. */
export function formatRetryAfter(ms: number) {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `za ${minutes} min`;
  return rest === 0 ? `za ${hours} godz.` : `za ${hours} godz. ${rest} min`;
}

export function rateLimitMessage(retryAfterMs: number) {
  return `Wykorzystano limit odczytów paragonów. Spróbuj ponownie ${formatRetryAfter(retryAfterMs)} albo wpisz dane ręcznie.`;
}

/** One limiter for the whole process, shared by every request. */
export const receiptRateLimiter = createRateLimiter(receiptRateLimits);
