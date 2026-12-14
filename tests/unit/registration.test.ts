import { describe, expect, it } from "vitest";
import {
  currentRegistrationProof, normalizeEmail, registrationDenied, registrationPolicy, signUpAdmitted, withRegistrationProof,
  type RegistrationProof,
} from "../../src/lib/registration";

const closed = registrationPolicy({});
const invited: RegistrationProof = { kind: "invitation", invitationId: "abc", secret: "s", email: "zaproszona@example.test" };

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

describe("signUpAdmitted", () => {
  it("lets everyone in when registration is open", () => {
    expect(signUpAdmitted({ ...closed, open: true }, undefined, "ktos@example.test")).toBe(true);
  });

  it("refuses without a proof, even an address on the start list", () => {
    const policy = registrationPolicy({ REGISTRATION_EMAILS: "wlasciciel@example.test" });
    expect(signUpAdmitted(policy, undefined, "wlasciciel@example.test")).toBe(false);
    expect(signUpAdmitted(closed, undefined, "zaproszona@example.test")).toBe(false);
  });

  it("refuses whatever the body holds when there is no proof", () => {
    for (const email of [undefined, null, 42, "", " zaproszona@example.test", "bez-malpy"]) {
      expect(signUpAdmitted(closed, undefined, email)).toBe(false);
    }
  });

  it("admits the proof's own address only, in any letter case", () => {
    expect(signUpAdmitted(closed, invited, " Zaproszona@Example.TEST ")).toBe(true);
    expect(signUpAdmitted(closed, invited, "inna@example.test")).toBe(false);
    expect(signUpAdmitted(closed, invited, undefined)).toBe(false);
  });
});

describe("withRegistrationProof", () => {
  it("attaches the proof to its own call chain only", async () => {
    expect(currentRegistrationProof()).toBeUndefined();
    const seen = await withRegistrationProof(invited, async () => {
      await Promise.resolve();
      return currentRegistrationProof();
    });
    expect(seen).toEqual(invited);
    expect(currentRegistrationProof()).toBeUndefined();
  });
});

describe("registrationDenied", () => {
  it("is one generic 403 that names neither invitations nor accounts", () => {
    const error = registrationDenied();
    expect(error.statusCode).toBe(403);
    expect(error.body).toMatchObject({ code: "REGISTRATION_NOT_ALLOWED" });
    expect(registrationDenied().body).toEqual(error.body);
  });
});

describe("normalizeEmail", () => {
  it("trims and lowercases like the stored invitation address", () => {
    expect(normalizeEmail("  Ala@Example.Test\n")).toBe("ala@example.test");
  });
});
