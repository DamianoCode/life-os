import { describe, expect, it } from "vitest";
import { createHealthCheck } from "../../src/lib/health";

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

describe("createHealthCheck", () => {
  it("runs one check at a time for concurrent callers", async () => {
    let calls = 0;
    const gate = deferred();
    const check = createHealthCheck([() => { calls += 1; return gate.promise; }], { cacheMs: 0 });
    const results = [check(), check(), check()];
    gate.resolve();
    expect(await Promise.all(results)).toEqual([true, true, true]);
    expect(calls).toBe(1);
  });

  it("fails when any probe fails and reuses the result for cacheMs", async () => {
    let time = 0;
    let calls = 0;
    const check = createHealthCheck([
      async () => undefined,
      async () => { calls += 1; throw new Error("28P01"); },
    ], { cacheMs: 5000, now: () => time });
    expect(await check()).toBe(false);
    time = 4999;
    expect(await check()).toBe(false);
    expect(calls).toBe(1);
    time = 5000;
    await check();
    expect(calls).toBe(2);
  });

  it("checks again after a failure once the cache expires", async () => {
    let time = 0;
    let healthy = false;
    const check = createHealthCheck([async () => { if (!healthy) throw new Error("down"); }], { cacheMs: 1000, now: () => time });
    expect(await check()).toBe(false);
    healthy = true;
    time = 1000;
    expect(await check()).toBe(true);
  });
});
