import { z } from "zod";
import { guardPost, noStoreJson } from "../../lib/guarded-post";
import { validBrowserKeys } from "./encryption";
import { endpointMaxLength, isPushEndpoint, type Target } from "./send";

const maxBytes = 4096;
const tooLarge = "Za dużo danych.";
const text = (max: number) => z.string().min(1).max(max);

type Session = { userId: string; sessionId: string };

const subscriptionSchema = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("on"), endpoint: text(endpointMaxLength), p256dh: text(100), auth: text(50),
    /** Whose page sent it; the service worker does not know and names the address its browser had before. */
    userId: text(128).optional(), replaces: text(endpointMaxLength).optional(),
  }).refine(({ userId, replaces }) => Boolean(userId ?? replaces)),
  z.object({ op: z.literal("off"), endpoint: text(endpointMaxLength) }),
]);

async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

const otherAccount = () => noStoreJson({ ok: false, code: "other_account", error: "Na tym urządzeniu działa już inne konto." }, 409);

export type SubscriptionDependencies = {
  session: (headers: Headers) => Promise<Session | null>;
  /** `false`: notifications are off on this instance. */
  enabled: () => boolean;
  /** `false`: over the limit. */
  allowed: (userId: string) => boolean;
  has: (userId: string, endpoint: string) => Promise<boolean>;
  save: (user: { id: string; sessionId: string }, target: Target) => Promise<boolean>;
  remove: (userId: string, endpoint: string) => Promise<void>;
};

/**
 * `POST /powiadomienia/subskrypcja`: this browser gets the person's notifications (`on`, also repeated on every opening of
 * the app) or stops getting them (`off`). A Route Handler, because the service worker calls it too and a worker outlives a
 * deployment's action identifiers. Order: same origin (403), session (401), size (413), shape and address (400).
 */
export async function handleSubscriptionPost(request: Request, dependencies: SubscriptionDependencies): Promise<Response> {
  let session: Session | null = null;
  const guard = await guardPost(request, {
    userId: async (headers) => (session = await dependencies.session(headers))?.userId ?? null, maxBytes, tooLarge,
  });
  if (!guard.ok) return guard.response;
  const { userId, sessionId } = session!;
  const input = subscriptionSchema.safeParse(await readJson(request));
  if (!input.success) return noStoreJson({ ok: false, error: "Nieprawidłowe dane przeglądarki." }, 400);
  if (!dependencies.allowed(userId)) return noStoreJson({ ok: false, error: "Za dużo prób. Spróbuj ponownie za kilka minut." }, 429);
  if (input.data.op === "off") {
    await dependencies.remove(userId, input.data.endpoint);
    return noStoreJson({ ok: true }, 200);
  }
  if (!dependencies.enabled()) return noStoreJson({ ok: false, code: "off", error: "Powiadomienia są wyłączone na tej instancji." }, 409);
  const { endpoint, p256dh, auth, userId: sender, replaces } = input.data;
  if (sender !== undefined && sender !== userId) return otherAccount();
  if (sender === undefined && !await dependencies.has(userId, replaces!)) return otherAccount();
  if (!isPushEndpoint(endpoint)) {
    return noStoreJson({ ok: false, code: "service", error: "Nie znamy usługi powiadomień tej przeglądarki. Użyj Chrome, Edge, Firefoksa albo Safari." }, 400);
  }
  if (!validBrowserKeys({ p256dh, auth })) return noStoreJson({ ok: false, error: "Nieprawidłowe dane przeglądarki." }, 400);
  return await dependencies.save({ id: userId, sessionId }, { endpoint, p256dh, auth }) ? noStoreJson({ ok: true }, 200) : otherAccount();
}

const doneSchema = z.object({ taskId: z.uuid(), day: z.iso.date().nullable(), userId: text(128) });

export type DoneDependencies = {
  session: (headers: Headers) => Promise<Session | null>;
  complete: (userId: string, taskId: string, day: string | null) => Promise<"done" | "changed" | "gone">;
};

/**
 * `POST /powiadomienia/zrobione`: "Zrobione" pressed in a notification, sent by the service worker. Repeating it changes
 * nothing: a completed task stays completed, and a repeating one that has moved to another day is left alone (`changed`).
 */
export async function handleDonePost(request: Request, dependencies: DoneDependencies): Promise<Response> {
  const guard = await guardPost(request, {
    userId: async (headers) => (await dependencies.session(headers))?.userId ?? null, maxBytes, tooLarge,
  });
  if (!guard.ok) return guard.response;
  const input = doneSchema.safeParse(await readJson(request));
  if (!input.success) return noStoreJson({ ok: false, error: "Nieprawidłowe zadanie." }, 400);
  if (input.data.userId !== guard.userId) return otherAccount();
  const outcome = await dependencies.complete(guard.userId, input.data.taskId, input.data.day);
  if (outcome === "done") return noStoreJson({ ok: true }, 200);
  return outcome === "changed"
    ? noStoreJson({ ok: false, code: "changed", error: "To zadanie ma już inny termin." }, 409)
    : noStoreJson({ ok: false, code: "gone", error: "To zadanie jest już niedostępne." }, 404);
}
