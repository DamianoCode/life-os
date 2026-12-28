import { createHash } from "node:crypto";
import { postToPublicAddress, requestPinned, SafeFetchError, type ResolveHost, type Transport } from "../../lib/safe-fetch";
import { requiredEnv } from "../../lib/env";
import { pushKeys, testReceiver, type VapidKeys } from "./config";
import { encryptContent, vapidAuthorization, type BrowserKeys } from "./encryption";
import { pushContent, type Message } from "./message";

/**
 * The push services of the browsers there are: Chrome, Edge, Opera, Samsung Internet and Brave (Google), Firefox (Mozilla),
 * Safari and iPhones (Apple), Edge on Windows (Microsoft). The address comes from the person's browser, so the list is the first
 * guard against sending elsewhere; the second is `postToPublicAddress`.
 */
const pushServices = [
  "fcm.googleapis.com", "jmt17.google.com", "push.services.mozilla.com", "push.apple.com", "notify.windows.com",
];

export const endpointMaxLength = 1000;

export function isPushEndpoint(endpoint: string): boolean {
  if (endpoint.length > endpointMaxLength || !URL.canParse(endpoint)) return false;
  const { protocol, username, password, port, hostname } = new URL(endpoint);
  return protocol === "https:" && !username && !password && port === ""
    && pushServices.some((service) => hostname === service || hostname.endsWith(`.${service}`));
}

export type SendResult =
  | { outcome: "sent" }
  /** 404 or 410: the browser unsubscribed; its address will never work again. */
  | { outcome: "gone" }
  /** `status` for the log; `null` when the service could not be reached. */
  | { outcome: "retry"; status: number | null; afterMs: number | null };

export type Target = BrowserKeys & { endpoint: string };
export type Sending = { key: string; userId: string; message: Message; expiresAt: Date; urgent: boolean; now: Date };
export type SendPush = (target: Target, sending: Sending) => Promise<SendResult>;

export type SendOptions = { keys: VapidKeys; origin: string; resolve?: ResolveHost; transport?: Transport; timeoutMs?: number };

const sendTimeoutMs = 10_000;

/** The same for every copy of a notification: `Topic` replaces an undelivered one at the service, `tag` a shown one. */
export const notificationTag = (key: string) => createHash("sha256").update(key).digest("base64url").slice(0, 32);

function retryAfter(value: string | undefined, now: Date): number | null {
  if (!value) return null;
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - now.getTime();
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

export async function sendWith(
  { keys, origin, resolve, transport, timeoutMs = sendTimeoutMs }: SendOptions, target: Target, { key, userId, message, expiresAt, urgent, now }: Sending,
): Promise<SendResult> {
  if (!isPushEndpoint(target.endpoint)) return { outcome: "gone" };
  const tag = notificationTag(key);
  try {
    const { status, headers } = await postToPublicAddress(target.endpoint, {
      headers: {
        authorization: vapidAuthorization(target.endpoint, keys, now),
        "content-type": "application/octet-stream",
        "content-encoding": "aes128gcm",
        // How long the service keeps it for a phone that is off: as long as it makes sense.
        ttl: String(Math.max(60, Math.floor((expiresAt.getTime() - now.getTime()) / 1000))),
        // `high` also wakes a phone that saves its battery.
        urgency: urgent ? "high" : "normal",
        topic: tag,
      },
      body: encryptContent(pushContent(message, { tag, userId, origin }), target),
      resolve, transport, timeoutMs,
    });
    if (status >= 200 && status < 300) return { outcome: "sent" };
    if (status === 404 || status === 410) return { outcome: "gone" };
    return { outcome: "retry", status, afterMs: retryAfter(headers["retry-after"], now) };
  } catch (error) {
    if (error instanceof SafeFetchError) return { outcome: "retry", status: null, afterMs: null };
    throw error;
  }
}

/** Playwright's receiver on this machine; the path says which address the message was for. */
function receiverOptions(receiver: string): Pick<SendOptions, "resolve" | "transport"> {
  return {
    resolve: async () => [{ address: "8.8.8.8", family: 4 }],
    transport: (request) => requestPinned({
      ...request, url: new URL(`/${request.url.host}${request.url.pathname}`, receiver), address: "127.0.0.1", family: 4,
    }),
  };
}

/** Sends with the instance's keys; throws when notifications are off (callers check `pushKeys` first). */
export const sendPush: SendPush = async (target, sending) => {
  const keys = pushKeys();
  if (!keys) throw new Error("Notifications are off on this instance");
  const receiver = testReceiver();
  return sendWith({ keys, origin: requiredEnv("BETTER_AUTH_URL"), ...(receiver ? receiverOptions(receiver) : {}) }, target, sending);
};
