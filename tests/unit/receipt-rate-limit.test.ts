import { describe, expect, it } from "vitest";
import { receiptInstanceDailyLimit, receiptRateLimits } from "../../src/modules/budget/receipt/limits";
import { formatRetryAfter } from "../../src/modules/ai/rate-limit";
import { createRateLimiter } from "../../src/lib/rate-limit";
import { createReceiptLimits, rateLimitMessage, readInstanceDailyLimit } from "../../src/modules/budget/receipt/rate-limit";

const minute = 60_000;

function clock(start = 1_000_000) {
  let time = start;
  return { now: () => time, advance: (ms: number) => { time += ms; } };
}

describe("receipt rate limiter", () => {
  it("allows 10 reads in 10 minutes per person and tells when the next one is possible", () => {
    const time = clock();
    const limiter = createRateLimiter(receiptRateLimits, time.now);
    for (let index = 0; index < 10; index += 1) {
      expect(limiter.take("ala")).toEqual({ allowed: true });
      time.advance(30_000);
    }
    // The first read was 5 minutes ago, so a slot frees up in 5 minutes.
    expect(limiter.take("ala")).toEqual({ allowed: false, retryAfterMs: 5 * minute });
    expect(limiter.take("ola")).toEqual({ allowed: true });
    time.advance(5 * minute - 1);
    expect(limiter.take("ala").allowed).toBe(false);
    time.advance(1);
    expect(limiter.take("ala")).toEqual({ allowed: true });
  });

  it("does not count refused attempts", () => {
    const time = clock();
    const limiter = createRateLimiter([{ max: 1, windowMs: minute }], time.now);
    expect(limiter.take("ala").allowed).toBe(true);
    for (let index = 0; index < 5; index += 1) expect(limiter.take("ala").allowed).toBe(false);
    time.advance(minute);
    expect(limiter.take("ala").allowed).toBe(true);
  });

  it("caps a day at 50 reads even when they are spread out", () => {
    const time = clock();
    const limiter = createRateLimiter(receiptRateLimits, time.now);
    for (let index = 0; index < 50; index += 1) {
      expect(limiter.take("ala").allowed).toBe(true);
      time.advance(2 * minute);
    }
    const refused = limiter.take("ala");
    // 50 reads took 100 minutes; the first one leaves the 24-hour window 1400 minutes from now.
    expect(refused).toEqual({ allowed: false, retryAfterMs: 24 * 60 * minute - 100 * minute });
    time.advance(refused.allowed ? 0 : refused.retryAfterMs);
    expect(limiter.take("ala").allowed).toBe(true);
  });

  it("reports the longest wait when several windows are full", () => {
    const time = clock();
    const limiter = createRateLimiter([{ max: 2, windowMs: minute }, { max: 2, windowMs: 10 * minute }], time.now);
    limiter.take("ala");
    limiter.take("ala");
    expect(limiter.take("ala")).toEqual({ allowed: false, retryAfterMs: 10 * minute });
  });

  it("forgets people whose attempts left every window", () => {
    const time = clock();
    const limiter = createRateLimiter([{ max: 1, windowMs: minute }], time.now);
    for (let index = 0; index < 1001; index += 1) limiter.take(`osoba-${index}`);
    time.advance(minute);
    // The sweep runs on the next call and clears all of them, so their own limits are fresh again.
    expect(limiter.take("nowa").allowed).toBe(true);
    expect(limiter.take("osoba-0").allowed).toBe(true);
  });
});

describe("rate limit message", () => {
  it.each([
    [1, "za 1 min"],
    [59_999, "za 1 min"],
    [5 * minute, "za 5 min"],
    [5 * minute + 1, "za 6 min"],
    [60 * minute, "za 1 godz."],
    [125 * minute, "za 2 godz. 5 min"],
  ])("formats %i ms as %s", (ms, text) => {
    expect(formatRetryAfter(ms)).toBe(text);
  });

  it("says when to try again in Polish", () => {
    expect(rateLimitMessage(7 * minute)).toBe("Wykorzystano limit odczytów paragonów. Spróbuj ponownie za 7 min albo wpisz dane ręcznie.");
  });
});

describe("receipt limits per person and per instance", () => {
  it("counts an attempt in neither when one refuses it", () => {
    const time = clock();
    const limits = createReceiptLimits({ perUser: [{ max: 1, windowMs: minute }], instanceDaily: 2, now: time.now });
    expect(limits.take("ala")).toEqual({ allowed: true });
    // Ala's own limit refuses; the instance keeps its second slot for someone else.
    expect(limits.take("ala").allowed).toBe(false);
    expect(limits.take("ola")).toEqual({ allowed: true });
    // The instance is full now; Ewa's own count stays untouched, so she reads first when a slot frees up.
    expect(limits.take("ewa")).toEqual({
      allowed: false, error: "Wykorzystano dzienny limit odczytów paragonów w tej aplikacji. Spróbuj ponownie za 24 godz. albo wpisz dane ręcznie.",
      retryAfterMs: 24 * 60 * minute,
    });
    time.advance(24 * 60 * minute);
    expect(limits.take("ewa")).toEqual({ allowed: true });
  });

  it("defaults to 200 reads a day for the instance", () => {
    const time = clock();
    const limits = createReceiptLimits({ perUser: [{ max: 1, windowMs: minute }], now: time.now });
    for (let index = 0; index < receiptInstanceDailyLimit; index += 1) expect(limits.take(`osoba-${index}`).allowed).toBe(true);
    expect(limits.take("kolejna").allowed).toBe(false);
  });

  it.each([
    [undefined, 200],
    ["", 200],
    ["30", 30],
    [" 1 ", 1],
    ["0", 200],
    ["-5", 200],
    ["1.5", 200],
    ["dużo", 200],
  ])("reads RECEIPT_DAILY_LIMIT=%j as %i", (value, limit) => {
    expect(readInstanceDailyLimit({ RECEIPT_DAILY_LIMIT: value })).toBe(limit);
  });
});
