import { describe, expect, it, vi } from "vitest";
import {
  mayRegister, normalizeEmail, registrationDenied, registrationPolicy, signupOffered,
} from "../../src/lib/registration";

const closed = registrationPolicy({});

describe("registrationPolicy", () => {
  it("is closed with an empty start list by default", () => {
    expect(closed).toEqual({ open: false, allowList: new Set() });
  });

  it("opens only for the exact value true", () => {
    expect(registrationPolicy({ REGISTRATION_OPEN: "true" }).open).toBe(true);
    for (const value of ["1", "TRUE", "yes", ""]) expect(registrationPolicy({ REGISTRATION_OPEN: value }).open).toBe(false);
  });

  it("normalizes the start list and skips empty entries", () => {
    const policy = registrationPolicy({ REGISTRATION_EMAILS: " Ala@Example.TEST , ,ola@example.test," });
    expect([...policy.allowList]).toEqual(["ala@example.test", "ola@example.test"]);
  });
});

describe("mayRegister", () => {
  const noInvitation = async () => false;

  it("lets everyone in when registration is open, without a lookup", async () => {
    const lookup = vi.fn(noInvitation);
    expect(await mayRegister("ktos@example.test", { ...closed, open: true }, lookup)).toBe(true);
    expect(lookup).not.toHaveBeenCalled();
  });

  it("refuses an address without an invitation", async () => {
    expect(await mayRegister("ktos@example.test", closed, noInvitation)).toBe(false);
  });

  it("asks for a pending invitation with the normalized address", async () => {
    const lookup = vi.fn(async (email: string) => email === "zaproszona@example.test");
    expect(await mayRegister("  Zaproszona@Example.TEST ", closed, lookup)).toBe(true);
    expect(lookup).toHaveBeenCalledWith("zaproszona@example.test");
  });

  it("accepts a start-list address in any letter case without a lookup", async () => {
    const lookup = vi.fn(noInvitation);
    const policy = registrationPolicy({ REGISTRATION_EMAILS: "wlasciciel@example.test" });
    expect(await mayRegister("WLASCICIEL@example.test", policy, lookup)).toBe(true);
    expect(lookup).not.toHaveBeenCalled();
  });

  it("refuses missing, empty and non-string addresses without a lookup", async () => {
    const lookup = vi.fn(async () => true);
    for (const email of [undefined, null, 42, "", "   "]) expect(await mayRegister(email, closed, lookup)).toBe(false);
    expect(lookup).not.toHaveBeenCalled();
  });
});

describe("registrationDenied", () => {
  it("is one generic 403 that names neither invitations nor accounts in its code", () => {
    const error = registrationDenied();
    expect(error.statusCode).toBe(403);
    expect(error.body).toMatchObject({ code: "REGISTRATION_NOT_ALLOWED" });
    expect(registrationDenied().body).toEqual(error.body);
  });
});

describe("signupOffered", () => {
  it("shows sign-up only when open, with a start list, or from a pending invitation", () => {
    expect(signupOffered(closed, false)).toBe(false);
    expect(signupOffered(closed, true)).toBe(true);
    expect(signupOffered({ ...closed, open: true }, false)).toBe(true);
    expect(signupOffered(registrationPolicy({ REGISTRATION_EMAILS: "a@example.test" }), false)).toBe(true);
  });
});

describe("normalizeEmail", () => {
  it("trims and lowercases like the stored invitation address", () => {
    expect(normalizeEmail("  Ala@Example.Test\n")).toBe("ala@example.test");
  });
});
