import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pushKeys, pushWarnings, testReceiver } from "../../src/modules/notifications/config";

// The private key from the standard's example (RFC 8291), not anyone's.
const key = "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw";

describe("notifications on an instance", () => {
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("OFFLINE_WORKER", "");
    vi.stubEnv("BETTER_AUTH_URL", "https://dom.example");
    vi.stubEnv("VAPID_SUBJECT", "");
    vi.stubEnv("VAPID_PRIVATE_KEY", key);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("are on with a key; the instance's address is the contact unless another is given", () => {
    expect(pushKeys()).toMatchObject({
      publicKey: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8", subject: "https://dom.example",
    });
    vi.stubEnv("VAPID_SUBJECT", "mailto:admin@dom.example");
    expect(pushKeys()?.subject).toBe("mailto:admin@dom.example");
    expect(pushWarnings()).toEqual([]);
  });

  it.each([
    ["no key", { VAPID_PRIVATE_KEY: "" }, 0],
    ["no worker (OFFLINE_WORKER=off)", { OFFLINE_WORKER: "off" }, 0],
    ["next dev", { NODE_ENV: "development" }, 0],
    ["a wrong key, said in the log", { VAPID_PRIVATE_KEY: "nie-klucz" }, 1],
  ])("are off with %s", (_, env, warnings) => {
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    expect(pushKeys()).toBeNull();
    expect(pushWarnings()).toHaveLength(warnings);
  });

  it("never go to a test receiver outside a local instance", () => {
    vi.stubEnv("LIFE_OS_PUSH_RECEIVER", "http://127.0.0.1:4000");
    expect(testReceiver()).toBeNull();
    vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3190");
    expect(testReceiver()).toBe("http://127.0.0.1:4000");
    vi.stubEnv("LIFE_OS_PUSH_RECEIVER", "http://example.com");
    expect(testReceiver()).toBeNull();
  });
});
