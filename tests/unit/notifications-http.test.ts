import { describe, expect, it, vi } from "vitest";
import { handleDonePost, handleSubscriptionPost, type DoneDependencies, type SubscriptionDependencies } from "../../src/modules/notifications/http";
import { pushBrowser } from "../fixtures/push-browser";

function request(body: unknown, headers: Record<string, string> = {}) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return new Request("https://dom.example/powiadomienia/x", {
    method: "POST", body: text,
    headers: { host: "dom.example", origin: "https://dom.example", "content-length": String(Buffer.byteLength(text)), ...headers },
  });
}
const session = async () => ({ userId: "ola", sessionId: "s1" });
const { endpoint, p256dh, auth } = pushBrowser();
const on = { op: "on", endpoint, p256dh, auth, userId: "ola" };
const subscription = (change: Partial<SubscriptionDependencies> = {}): SubscriptionDependencies => ({
  session, enabled: () => true, allowed: () => true, has: async () => false, save: vi.fn(async () => true), remove: vi.fn(async () => {}), ...change,
});

describe("POST /powiadomienia/subskrypcja", () => {
  it("saves this browser for the current session", async () => {
    const dependencies = subscription();
    expect((await handleSubscriptionPost(request(on), dependencies)).status).toBe(200);
    expect(dependencies.save).toHaveBeenCalledWith({ id: "ola", sessionId: "s1" }, { endpoint, p256dh, auth });
    expect((await handleSubscriptionPost(request({ op: "off", endpoint }), dependencies)).status).toBe(200);
    expect(dependencies.remove).toHaveBeenCalledWith("ola", endpoint);
  });

  it.each<[string, number, Request, Partial<SubscriptionDependencies>]>([
    ["another site", 403, request(on, { origin: "https://evil.example" }), {}],
    ["no session", 401, request(on), { session: async () => null }],
    ["too much", 413, request({ ...on, p256dh: "a".repeat(5000) }), {}],
    ["not JSON", 400, request("{"), {}],
    ["neither an account nor an old address", 400, request({ ...on, userId: undefined }), {}],
    ["too often", 429, request(on), { allowed: () => false }],
    ["off on the instance", 409, request(on), { enabled: () => false }],
    ["a page of another account", 409, request({ ...on, userId: "jan" }), {}],
    ["an old address that is not this person's", 409, request({ ...on, userId: undefined, replaces: "https://x" }), {}],
    ["an address inside the network", 400, request({ ...on, endpoint: "https://10.0.0.1/x" }), {}],
    ["wrong keys", 400, request({ ...on, p256dh: "abc" }), {}],
    ["a session that has just ended", 409, request(on), { save: async () => false }],
  ])("%s: %i", async (_, status, sent, change) => {
    const dependencies = subscription(change);
    const response = await handleSubscriptionPost(sent, dependencies);
    expect(response.status).toBe(status);
    if (!change.save) expect(dependencies.save).not.toHaveBeenCalled();
  });

  it("lets the browser replace its own old address", async () => {
    const dependencies = subscription({ has: async (userId, old) => userId === "ola" && old === "https://old" });
    expect((await handleSubscriptionPost(request({ ...on, userId: undefined, replaces: "https://old" }), dependencies)).status).toBe(200);
  });
});

describe("POST /powiadomienia/zrobione", () => {
  const body = { taskId: "6f9d2f0e-3a53-4c3e-9f51-1f2f1f1f1f1f", day: "2027-01-10", userId: "ola" };
  const done = (outcome: Awaited<ReturnType<DoneDependencies["complete"]>>): DoneDependencies => ({ session, complete: vi.fn(async () => outcome) });

  it.each([["done", 200], ["changed", 409], ["gone", 404]] as const)("%s: %i", async (outcome, status) => {
    const dependencies = done(outcome);
    expect((await handleDonePost(request(body), dependencies)).status).toBe(status);
    expect(dependencies.complete).toHaveBeenCalledWith("ola", body.taskId, "2027-01-10");
  });

  it.each<[string, number, Request, Partial<DoneDependencies>]>([
    ["another site", 403, request(body, { origin: "https://evil.example" }), {}],
    ["no session", 401, request(body), { session: async () => null }],
    ["not a task", 400, request({ ...body, taskId: "1" }), {}],
    ["another account's notification", 409, request({ ...body, userId: "jan" }), {}],
  ])("refuses %s: %i", async (_, status, sent, change) => {
    const dependencies = { ...done("done"), ...change };
    expect((await handleDonePost(sent, dependencies)).status).toBe(status);
    expect(dependencies.complete).not.toHaveBeenCalled();
  });
});
