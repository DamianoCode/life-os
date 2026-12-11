/** In-memory rate limits: the AI features (receipts, cookbooks) and the calendar feed. */
export type RateWindow = { max: number; windowMs: number };
export type RateDecision = { allowed: true } | { allowed: false; retryAfterMs: number };

/**
 * Sliding-window counter of attempts per key, kept in process memory. It is enough for one
 * server process: a restart forgets the counts and several processes would each count on
 * their own. `check` only looks; `record` counts an attempt; `take` does both when there is room.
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

  function check(key: string): RateDecision {
    const at = now();
    // Keys that stopped coming would otherwise stay forever.
    if (attempts.size > 1000) for (const other of [...attempts.keys()]) recent(other, at);
    const times = recent(key, at);
    let retryAfterMs = 0;
    for (const { max, windowMs } of windows) {
      const inWindow = times.filter((time) => time > at - windowMs);
      if (inWindow.length >= max) {
        // The attempt that frees a slot is the oldest one that still fills the window.
        retryAfterMs = Math.max(retryAfterMs, inWindow[inWindow.length - max] + windowMs - at);
      }
    }
    return retryAfterMs > 0 ? { allowed: false, retryAfterMs } : { allowed: true };
  }

  function record(key: string) {
    const at = now();
    attempts.set(key, [...recent(key, at), at]);
  }

  return {
    check,
    record,
    /** Keys with attempts still kept. */
    size: () => attempts.size,
    take(key: string): RateDecision {
      const decision = check(key);
      if (decision.allowed) record(key);
      return decision;
    },
  };
}
