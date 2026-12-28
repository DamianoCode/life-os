import "dotenv/config";
import { afterAll, describe, expect, it } from "vitest";
import { appPool } from "../../src/db/database";
import { auth, authDb } from "../../src/lib/auth";
import { requiredEnv } from "../../src/lib/env";
import { password, person } from "../fixtures/full-home";

const { POST } = await import("../../src/app/api/auth/[...all]/route");

const origin = new URL(requiredEnv("BETTER_AUTH_URL")).origin;
const authRequest = (endpoint: string, body: BodyInit, headers: Record<string, string> = {}) => new Request(`${origin}/api/auth${endpoint}`, {
  method: "POST", body, headers: { origin, "content-type": "application/json", ...headers }, duplex: "half",
} as RequestInit);

afterAll(async () => { await Promise.all([appPool.end(), authDb.$client.end()]); });

describe("requests to sign in", () => {
  it("are read up to a small size only, declared or not", async () => {
    let read = 0;
    const endless = new ReadableStream<Uint8Array>({ pull(controller) { read += 1; controller.enqueue(new Uint8Array(8 * 1024).fill(97)); } });
    expect((await POST(authRequest("/sign-in/email", endless as BodyInit))).status).toBe(413);
    expect(read).toBeLessThan(10);
    expect((await POST(authRequest("/sign-in/email", "a".repeat(20_000)))).status).toBe(413);
  });

  it("of the usual size work as before, with and without a body", async () => {
    const someone = await person("Zwykła");
    const signedIn = await POST(authRequest("/sign-in/email", JSON.stringify({ email: someone.email, password }), { "x-forwarded-for": "10.0.1.1" }));
    expect(signedIn.status).toBe(200);
    const cookie = signedIn.headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ");
    expect(await (await POST(authRequest("/get-session", "{}", { cookie }))).json()).toMatchObject({ user: { email: someone.email } });
    expect((await POST(new Request(`${origin}/api/auth/sign-out`, { method: "POST", headers: { origin, cookie } }))).status).toBe(200);
    expect((await auth.api.getSession({ headers: new Headers({ cookie }) }))).toBeNull();
  });
});
