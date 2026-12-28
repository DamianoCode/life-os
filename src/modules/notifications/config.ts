import { createECDH, createPrivateKey, type KeyObject } from "node:crypto";
import { requiredEnv, servedLocally } from "../../lib/env";
import { offlineWorkerEnabled } from "../../lib/offline-worker";

/** The instance's identity towards push services (VAPID, RFC 8292). */
export type VapidKeys = { publicKey: string; privateKey: KeyObject; subject: string };

const curve = "prime256v1";

/** From the private key alone (32 bytes, base64url), so a pair can never be mismatched; `null` when it is not a key. */
export function vapidKeys(privateKey: string, subject: string): VapidKeys | null {
  if (!/^[A-Za-z0-9_-]{43}$/.test(privateKey)) return null;
  try {
    const ecdh = createECDH(curve);
    ecdh.setPrivateKey(privateKey, "base64url");
    const point = ecdh.getPublicKey();
    return {
      publicKey: point.toString("base64url"),
      privateKey: createPrivateKey({ format: "jwk", key: {
        kty: "EC", crv: "P-256", d: privateKey,
        x: point.subarray(1, 33).toString("base64url"), y: point.subarray(33).toString("base64url"),
      } }),
      subject,
    };
  } catch {
    return null;
  }
}

/** Whom a push service may contact about this instance: `VAPID_SUBJECT`, else the instance's own HTTPS address. */
function subject(): string {
  const given = process.env.VAPID_SUBJECT?.trim();
  if (given) return given;
  const url = new URL(requiredEnv("BETTER_AUTH_URL"));
  // Apple refuses a subject that is not a mailto: or https: address; plain HTTP is only ever a local instance.
  return url.protocol === "https:" ? url.origin : "mailto:life-os@example.test";
}

let cached: { from: string; keys: VapidKeys | null } | undefined;

/**
 * The keys, or `null` when notifications are off on this instance: no (or a wrong) `VAPID_PRIVATE_KEY`, or no service
 * worker (`next dev`, `OFFLINE_WORKER=off`), without which no browser could show them.
 */
export function pushKeys(): VapidKeys | null {
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!privateKey || !offlineWorkerEnabled()) return null;
  const from = `${privateKey} ${process.env.VAPID_SUBJECT ?? ""}`;
  if (cached?.from !== from) cached = { from, keys: vapidKeys(privateKey, subject()) };
  return cached.keys;
}

/** A line for the log at start when the key is set and yet nothing will be sent. */
export function pushWarnings(): string[] {
  if (!process.env.VAPID_PRIVATE_KEY?.trim() || !offlineWorkerEnabled() || pushKeys()) return [];
  return ["[powiadomienia] VAPID_PRIVATE_KEY nie jest poprawnym kluczem, więc powiadomienia są wyłączone. Nowy klucz: pnpm run push:keys."];
}

/** Playwright only: every notification goes to this local server instead of the push service. */
export function testReceiver(): string | null {
  const receiver = process.env.LIFE_OS_PUSH_RECEIVER;
  return receiver && servedLocally(requiredEnv("BETTER_AUTH_URL")) && servedLocally(receiver) ? receiver : null;
}
