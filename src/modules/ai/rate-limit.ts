/** Limits shared by the AI features (receipts, cookbooks): every call is a paid request. */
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
    // Keys of people who stopped reading receipts would otherwise stay forever.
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

/** "za 7 min", "za 1 godz. 5 min": always rounded up to a whole minute. */
export function formatRetryAfter(ms: number) {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `za ${minutes} min`;
  return rest === 0 ? `za ${hours} godz.` : `za ${hours} godz. ${rest} min`;
}

/** A refusal says in Polish when to try again, and in milliseconds for a client that waits on its own. */
export type AiLimitDecision = { allowed: true } | { allowed: false; error: string; retryAfterMs: number };
const dayMs = 24 * 60 * 60 * 1000;
const instanceKey = "*";

/**
 * The two limits of a paid AI feature: per person, and one shared daily count for the whole instance.
 * An attempt is counted in both only when both have room, so a refusal by one does not use up the other.
 * Each feature has its own counters (its own call of this function).
 */
export function createAiLimits({ perUser, instanceDaily, now = Date.now, personMessage, instanceMessage }: {
  perUser: readonly RateWindow[];
  instanceDaily: number;
  now?: () => number;
  personMessage: (retryAfterMs: number) => string;
  instanceMessage: (retryAfterMs: number) => string;
}) {
  const people = createRateLimiter(perUser, now);
  const instance = createRateLimiter([{ max: instanceDaily, windowMs: dayMs }], now);
  return {
    take(userId: string): AiLimitDecision {
      const person = people.check(userId);
      if (!person.allowed) return { allowed: false, error: personMessage(person.retryAfterMs), retryAfterMs: person.retryAfterMs };
      const shared = instance.check(instanceKey);
      if (!shared.allowed) return { allowed: false, error: instanceMessage(shared.retryAfterMs), retryAfterMs: shared.retryAfterMs };
      people.record(userId);
      instance.record(instanceKey);
      return { allowed: true };
    },
  };
}

/** A daily limit from env: a positive whole number; anything else keeps the default. */
export function readDailyLimit(env: Record<string, string | undefined>, name: string, fallback: number) {
  const raw = env[name]?.trim();
  if (!raw || !/^\d+$/.test(raw) || Number(raw) < 1) return fallback;
  return Number(raw);
}
