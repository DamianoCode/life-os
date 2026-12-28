import "dotenv/config";
import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { appPool } from "../../src/db/database";
import { auth, authDb, PASSWORD_RESET_MAILS_PER_WINDOW } from "../../src/lib/auth";
import { requiredEnv } from "../../src/lib/env";
import { householdInvitationsPerDay } from "../../src/modules/households/invitation-link";
import { household, person } from "../fixtures/full-home";

const mail = vi.hoisted(() => ({ send: vi.fn(async (_to: string, _subject: string, _message: string) => {}) }));
const request = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("../../src/lib/mail", () => ({ sendMail: mail.send }));
vi.mock("next/headers", () => ({ headers: async () => request.headers }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const { inviteHouseholdMember } = await import("../../src/modules/households/actions");

const origin = new URL(requiredEnv("BETTER_AUTH_URL")).origin;
const authRequest = (endpoint: string, body: string, headers: Record<string, string> = {}) => new Request(`${origin}/api/auth${endpoint}`, {
  method: "POST", body, headers: { origin, "content-type": "application/json", ...headers },
});
const mailsTo = (address: string) => mail.send.mock.calls.filter(([to]) => to === address).length;

beforeEach(() => mail.send.mockClear());
afterAll(async () => { await Promise.all([appPool.end(), authDb.$client.end()]); });

describe("e-mails", () => {
  it("about a password reset stop per mailbox, wherever the requests come from, with the same answer", async () => {
    const [target, other] = await Promise.all([person("Cel"), person("Inna")]);
    const ask = async (email: string, address: number) => {
      const response = await auth.handler(authRequest("/request-password-reset", JSON.stringify({ email, redirectTo: "/logowanie/nowe-haslo" }), { "x-forwarded-for": `10.0.0.${address}` }));
      return { status: response.status, body: await response.text() };
    };
    const answers = [];
    for (let address = 1; address <= PASSWORD_RESET_MAILS_PER_WINDOW + 4; address += 1) answers.push(await ask(address % 2 ? target.email : target.email.toUpperCase(), address));
    await vi.waitFor(() => expect(mailsTo(target.email)).toBe(PASSWORD_RESET_MAILS_PER_WINDOW));
    expect(new Set(answers.map((answer) => JSON.stringify(answer))).size).toBe(1);
    expect(await ask(`${randomUUID()}@example.test`, 99)).toEqual(answers[0]);
    await ask(other.email, 100);
    await vi.waitFor(() => expect(mailsTo(other.email)).toBe(1));
  });

  it("with an invitation stop per person, over all their households", async () => {
    const [sender, neighbour] = await Promise.all([person("Nadawca"), person("Sąsiad")]);
    const homes = [await household(sender, "Pierwszy"), await household(sender, "Drugi")];
    const invite = (householdId: string, email = `${randomUUID()}@example.test`) => {
      const form = new FormData();
      form.set("householdId", householdId);
      form.set("email", email);
      return inviteHouseholdMember({}, form);
    };
    request.headers = sender.headers;
    for (let sent = 0; sent < householdInvitationsPerDay; sent += 1) expect(await invite(homes[sent % 2])).toEqual({ notice: "Wysłano zaproszenie." });
    for (const home of homes) expect(await invite(home)).toEqual({ error: expect.stringContaining("Spróbuj ponownie jutro") });
    expect(mail.send).toHaveBeenCalledTimes(householdInvitationsPerDay);
    request.headers = neighbour.headers;
    expect(await invite(await household(neighbour, "Obok"))).toEqual({ notice: "Wysłano zaproszenie." });
  }, 30_000);
});
