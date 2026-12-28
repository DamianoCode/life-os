import { createECDH } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { requestPinned, type Transport } from "../../src/lib/safe-fetch";
import { vapidKeys } from "../../src/modules/notifications/config";
import { encryptContent, maxContentBytes, validBrowserKeys } from "../../src/modules/notifications/encryption";
import { hiddenMessage, pushContent } from "../../src/modules/notifications/message";
import { isPushEndpoint, notificationTag, sendWith, type Sending } from "../../src/modules/notifications/send";
import { pushBrowser, pushService, readVapid } from "../fixtures/push-browser";

const newKey = () => {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return Buffer.from(ecdh.getPrivateKey("hex").padStart(64, "0"), "hex").toString("base64url");
};

describe("encryption (RFC 8291)", () => {
  // Appendix A of the standard.
  const browser = pushBrowser({ privateKey: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94", auth: "BTBZMqHH6r4Tts7J_aSIgg" });
  const standard = "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN";

  it("gives the standard's own example", () => {
    expect(browser.p256dh).toBe("BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4");
    expect(encryptContent("When I grow up, I want to be a watermelon", browser, {
      salt: Buffer.from("DGv6ra1nlYgDCS1FRnbzlw", "base64url"), privateKey: Buffer.from("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw", "base64url"),
    }).toString("base64url")).toBe(standard);
  });

  it("is read only by the browser it was made for, and never twice the same", () => {
    const first = encryptContent("zażółć", browser);
    expect(browser.decrypt(first)).toBe("zażółć");
    expect(encryptContent("zażółć", browser).equals(first)).toBe(false);
    expect(() => pushBrowser().decrypt(first)).toThrow();
  });

  it("fits 4096 bytes and refuses more", () => {
    expect(encryptContent("a".repeat(maxContentBytes), browser).byteLength).toBe(4096);
    expect(() => encryptContent("a".repeat(maxContentBytes + 1), browser)).toThrow(RangeError);
  });

  it("knows wrong browser keys", () => {
    const { p256dh, auth } = pushBrowser();
    expect(validBrowserKeys({ p256dh, auth })).toBe(true);
    expect(validBrowserKeys({ p256dh: `B${"A".repeat(86)}`, auth })).toBe(false);
    expect(validBrowserKeys({ p256dh, auth: auth.slice(1) })).toBe(false);
  });
});

describe("instance keys", () => {
  it("come from the private key alone; anything else is no key", () => {
    expect(vapidKeys(newKey(), "mailto:a@example.test")?.publicKey).toMatch(/^B[\w-]{86}$/);
    for (const wrong of ["", "abc", "A".repeat(43), `${newKey()}x`]) expect(vapidKeys(wrong, "mailto:a@example.test")).toBeNull();
  });
});

describe("addresses of push services", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc", "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://web.push.apple.com/abc", "https://wns2-db5p.notify.windows.com/w/?token=abc",
  ])("accepts %s", (endpoint) => expect(isPushEndpoint(endpoint)).toBe(true));

  it.each([
    "http://fcm.googleapis.com/a", "https://fcm.googleapis.com:8443/a", "https://user@fcm.googleapis.com/a",
    "https://127.0.0.1/a", "https://localhost/a", "https://169.254.169.254/latest", "https://example.com/a",
    "https://fcm.googleapis.com.example.com/a", "https://evilpush.apple.com/a", "ftp://web.push.apple.com/a", "x",
    `https://web.push.apple.com/${"a".repeat(1000)}`,
  ])("refuses %s", (endpoint) => expect(isPushEndpoint(endpoint)).toBe(false));
});

describe("sending", () => {
  let service: Awaited<ReturnType<typeof pushService>>;
  beforeAll(async () => { service = await pushService(); });
  afterEach(() => { service.received = []; service.answer = () => 201; });
  afterAll(() => service.close());

  const keys = vapidKeys(newKey(), "https://dom.example")!;
  const now = new Date("2027-01-10T14:00:00Z");
  const sending: Sending = {
    key: "task:1", userId: "ola", message: { title: "Odebrać paczkę", body: "Dziś o 15:00", path: "/zadania?zadanie=1", task: { id: "1", day: "2027-01-10" } },
    expiresAt: new Date("2027-01-10T15:00:00Z"), urgent: true, now,
  };
  // The checked address is a public one; only the connection goes to this machine.
  const transport: Transport = (request) => requestPinned({ ...request, url: new URL(request.url.pathname, service.url), address: "127.0.0.1", family: 4 });
  const options = { keys, origin: "https://dom.example", resolve: async () => [{ address: "142.250.1.1", family: 4 as const }], transport };

  it("sends an encrypted, signed message with its time to live", async () => {
    const browser = pushBrowser();
    expect(await sendWith(options, browser, sending)).toEqual({ outcome: "sent" });
    const [{ headers, body, path }] = service.received;
    expect(path).toBe(new URL(browser.endpoint).pathname);
    expect(headers).toMatchObject({ "content-encoding": "aes128gcm", ttl: "3600", urgency: "high", topic: notificationTag("task:1") });
    expect(notificationTag("task:1")).toMatch(/^[\w-]{32}$/);
    const { claims, publicKey } = readVapid(headers.authorization!);
    expect(publicKey).toBe(keys.publicKey);
    expect(claims).toEqual({ aud: "https://fcm.googleapis.com", exp: now.getTime() / 1000 + 12 * 3600, sub: "https://dom.example" });
    expect(body.includes("paczk")).toBe(false);
    expect(JSON.parse(browser.decrypt(body))).toEqual({
      web_push: 8030,
      notification: {
        title: "Odebrać paczkę", body: "Dziś o 15:00", lang: "pl", tag: notificationTag("task:1"), 
        navigate: "https://dom.example/powiadomienia/otworz?cel=%2Fzadania%3Fzadanie%3D1",
      },
      lifeOs: { task: { id: "1", day: "2027-01-10", userId: "ola" } },
    });
  });

  it.each([[404, "gone"], [410, "gone"], [429, "retry"], [500, "retry"], [403, "retry"], [302, "retry"]])("answer %i means %s", async (status, outcome) => {
    service.answer = () => status;
    expect((await sendWith(options, pushBrowser(), sending)).outcome).toBe(outcome);
    expect(service.received).toHaveLength(1);
  });

  it("never connects to a private address behind a known name, and gives up in time", async () => {
    const inside = { ...options, resolve: async () => [{ address: "10.0.0.5", family: 4 as const }] };
    expect(await sendWith(inside, pushBrowser(), sending)).toMatchObject({ outcome: "retry", status: null });
    expect(await sendWith(options, { ...pushBrowser(), endpoint: "https://example.com/x" }, sending)).toEqual({ outcome: "gone" });
    expect(service.received).toHaveLength(0);
    const silent: Transport = () => new Promise(() => {});
    expect(await sendWith({ ...options, transport: silent, timeoutMs: 50 }, pushBrowser(), sending)).toMatchObject({ outcome: "retry", status: null });
  });

  it("hides the content with „Ukryj treść” and cuts what is too long", () => {
    const about = { tag: "t", userId: "ola", origin: "https://dom.example" };
    const hidden = pushContent(hiddenMessage(sending.message), about);
    expect(hidden).toContain("Masz przypomnienie.");
    expect(hidden).not.toMatch(/paczk|15:00|day/);
    const long = pushContent({ title: "ż".repeat(500), body: "🙂".repeat(2000), path: "/" }, about);
    expect(Buffer.byteLength(long)).toBeLessThanOrEqual(maxContentBytes);
    expect(JSON.parse(long).notification.body.endsWith("🙂…")).toBe(true);
  });
});
