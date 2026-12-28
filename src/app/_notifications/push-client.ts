"use client";

import { workerPath } from "@/lib/offline-worker";

/**
 * Notifications in this browser. Three things must agree: the permission, the browser's subscription and the server's row,
 * which ends with the session. The account that turned them on is remembered here (`owner`), so that a new session of the
 * same person (a new password, signing in again) keeps them, and another person's session ends them.
 */
const ownerKey = "life-os-powiadomienia";

const storage = {
  read: () => { try { return window.localStorage.getItem(ownerKey); } catch { return null; } },
  write: (userId: string) => { try { window.localStorage.setItem(ownerKey, userId); } catch { /* Turned on until the page is opened again. */ } },
  clear: () => { try { window.localStorage.removeItem(ownerKey); } catch { /* Nothing to remove. */ } },
};

export type PushState = "on" | "off" | "denied" | "install" | "unsupported" | "insecure";

const appleTouch = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const installed = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

/** What stands in the way in this browser, or `null`. */
export function pushObstacle(): Exclude<PushState, "on" | "off"> | null {
  if (!window.isSecureContext) return "insecure";
  // Safari on an iPhone has none of this in a tab, only in the app from the home screen.
  if (appleTouch() && !installed()) return "install";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  return Notification.permission === "denied" ? "denied" : null;
}

const currentSubscription = async () => await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription() ?? null;

function keyBytes(publicKey: string): Uint8Array<ArrayBuffer> {
  const text = window.atob(publicKey.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(publicKey.length / 4) * 4, "="));
  return Uint8Array.from(text, (character) => character.charCodeAt(0));
}

/** Made with another key: the instance has a new one and the old subscription is dead. */
function madeWithKey(subscription: PushSubscription, publicKey: string): boolean {
  const used = subscription.options.applicationServerKey;
  if (!used) return true;
  const expected = keyBytes(publicKey);
  const actual = new Uint8Array(used);
  return actual.length === expected.length && actual.every((byte, index) => byte === expected[index]);
}

type Answer = { ok: true } | { ok: false; status: number; error?: string };

async function post(body: object): Promise<Answer> {
  const response = await fetch("/powiadomienia/subskrypcja", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  if (response.ok) return { ok: true };
  const answer = await response.json().catch(() => null) as { error?: string } | null;
  return { ok: false, status: response.status, error: answer?.error };
}

const confirm = (subscription: PushSubscription, userId: string) => {
  const { endpoint, keys } = subscription.toJSON();
  return post({ op: "on", endpoint, p256dh: keys?.p256dh, auth: keys?.auth, userId });
};

/** Ends notifications in this browser, whatever the server knows; it learns from the push service, or from its own session's end. */
export async function forgetPush(): Promise<void> {
  storage.clear();
  const unsubscribe = currentSubscription().then((subscription) => subscription?.unsubscribe()).catch(() => {});
  // Leaving the page must not wait for a browser that does not answer.
  await Promise.race([unsubscribe, new Promise((resolve) => { setTimeout(resolve, 2_000); })]);
}

/** After someone signed in: only their own notifications may stay. */
export async function keepPushOf(userId: string): Promise<void> {
  if (storage.read() !== userId) await forgetPush();
}

/** Compares the three on opening the app and brings the server up to date. */
export async function syncPush(userId: string, publicKey: string | null): Promise<PushState> {
  const obstacle = pushObstacle();
  if (obstacle) return obstacle;
  await keepPushOf(userId);
  const subscription = await currentSubscription();
  if (!subscription || !publicKey) return "off";
  if (!madeWithKey(subscription, publicKey)) {
    await forgetPush();
    return "off";
  }
  const answer = await confirm(subscription, userId);
  return answer.ok ? "on" : "off";
}

/** Waits for a worker that shows notifications: a phone may still have one from before them. */
async function readyWorker(): Promise<ServiceWorkerRegistration> {
  const registration = await navigator.serviceWorker.register(workerPath, { updateViaCache: "none" });
  await registration.update().catch(() => {});
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (registration.active && await answers(registration.active)) return registration;
    await new Promise((resolve) => { setTimeout(resolve, 500); });
  }
  throw new Error("The service worker is not ready");
}

function answers(worker: ServiceWorker): Promise<boolean> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    const timer = setTimeout(() => resolve(false), 1_000);
    port1.onmessage = ({ data }) => {
      clearTimeout(timer);
      resolve(data === "tak");
    };
    worker.postMessage("powiadomienia?", [port2]);
  });
}

/** Turns notifications on. Call it straight from a tap: the question about permission needs one. */
export async function turnOn(userId: string, publicKey: string): Promise<{ state: PushState; error?: string }> {
  const permission = await Notification.requestPermission();
  if (permission === "denied") return { state: "denied" };
  if (permission !== "granted") return { state: "off", error: "Bez Twojej zgody w przeglądarce powiadomienia nie przyjdą." };
  try {
    const registration = await readyWorker();
    let subscription = await registration.pushManager.getSubscription();
    if (subscription && !madeWithKey(subscription, publicKey)) {
      await subscription.unsubscribe();
      subscription = null;
    }
    subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
    // First, so that another tab opened meanwhile does not take the subscription for someone else's.
    storage.write(userId);
    const answer = await confirm(subscription, userId);
    if (!answer.ok) {
      await forgetPush();
      return { state: "off", error: answer.error ?? "Nie udało się włączyć powiadomień. Spróbuj ponownie." };
    }
    return { state: "on" };
  } catch {
    return { state: "off", error: "Nie udało się włączyć powiadomień. Sprawdź połączenie i spróbuj ponownie." };
  }
}

export async function turnOff(): Promise<void> {
  const endpoint = await currentEndpoint();
  await forgetPush();
  // Without a connection the push service tells the server at the next sending.
  if (endpoint) await post({ op: "off", endpoint }).catch(() => {});
}

export const currentEndpoint = async () => (await currentSubscription())?.endpoint ?? null;
