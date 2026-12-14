import { describe, expect, it } from "vitest";
import {
  currentRegistrationProof, isInstanceAdmin, normalizeEmail, registrationDenied, registrationPolicy, registrationWarnings, signUpAdmitted,
  withRegistrationProof, type RegistrationProof,
} from "../../src/lib/registration";

const closed = registrationPolicy({});
const invited: RegistrationProof = { kind: "invitation", invitationId: "abc", secret: "s", email: "zaproszona@example.test" };

describe("registrationPolicy", () => {
  it("is closed with no administrators by default", () => {
    expect(closed).toEqual({ open: false, admins: new Set() });
  });

  it("opens only for the exact value true", () => {
    expect(registrationPolicy({ REGISTRATION_OPEN: "true" }).open).toBe(true);
    for (const value of ["1", "TRUE", "yes", ""]) expect(registrationPolicy({ REGISTRATION_OPEN: value }).open).toBe(false);
  });

  it("normalizes ADMIN_EMAILS and skips empty entries", () => {
    const policy = registrationPolicy({ ADMIN_EMAILS: " Ala@Example.TEST , ,ola@example.test," });
    expect([...policy.admins]).toEqual(["ala@example.test", "ola@example.test"]);
  });

  it("ignores the deprecated REGISTRATION_EMAILS", () => {
    expect(registrationPolicy({ REGISTRATION_EMAILS: "ala@example.test" }).admins).toEqual(new Set());
  });
});

describe("isInstanceAdmin", () => {
  const env = { ADMIN_EMAILS: "Admin@Example.TEST" };

  it("is a confirmed account whose address is on ADMIN_EMAILS, in any letter case", () => {
    expect(isInstanceAdmin({ email: "admin@example.test", emailVerified: true }, env)).toBe(true);
    expect(isInstanceAdmin({ email: " ADMIN@example.test", emailVerified: true }, env)).toBe(true);
  });

  it("is not an unconfirmed account on the list, another address, nobody, or anyone without a list", () => {
    expect(isInstanceAdmin({ email: "admin@example.test", emailVerified: false }, env)).toBe(false);
    expect(isInstanceAdmin({ email: "inna@example.test", emailVerified: true }, env)).toBe(false);
    expect(isInstanceAdmin(undefined, env)).toBe(false);
    expect(isInstanceAdmin(null, env)).toBe(false);
    expect(isInstanceAdmin({ email: "admin@example.test", emailVerified: true }, {})).toBe(false);
  });
});

describe("registrationWarnings", () => {
  it("says REGISTRATION_EMAILS is deprecated whenever it is set, in any environment", () => {
    for (const value of ["ala@example.test", ""]) {
      expect(registrationWarnings({ REGISTRATION_EMAILS: value })).toEqual([expect.stringContaining("ADMIN_EMAILS")]);
    }
    expect(registrationWarnings({ ADMIN_EMAILS: "ala@example.test" })).toEqual([]);
    expect(registrationWarnings({ NODE_ENV: "production", ADMIN_EMAILS: "ala@example.test", REGISTRATION_EMAILS: "" })).toHaveLength(1);
  });

  it("warns about open registration in production only", () => {
    expect(registrationWarnings({ NODE_ENV: "production", ADMIN_EMAILS: "ala@example.test", REGISTRATION_OPEN: "true" })).toEqual([
      expect.stringContaining("REGISTRATION_OPEN=true"),
    ]);
    expect(registrationWarnings({ NODE_ENV: "development", REGISTRATION_OPEN: "true" })).toEqual([]);
  });

  it("warns in production when ADMIN_EMAILS is empty: nobody can invite or create the first account", () => {
    for (const value of [undefined, "", " , "]) {
      expect(registrationWarnings({ NODE_ENV: "production", ADMIN_EMAILS: value })).toEqual([expect.stringContaining("ADMIN_EMAILS jest puste")]);
    }
    expect(registrationWarnings({ NODE_ENV: "production", ADMIN_EMAILS: "ala@example.test" })).toEqual([]);
    expect(registrationWarnings({ NODE_ENV: "development" })).toEqual([]);
  });
});

describe("signUpAdmitted", () => {
  it("lets everyone without a link in when registration is open", () => {
    expect(signUpAdmitted({ ...closed, open: true }, undefined, "ktos@example.test")).toBe(true);
  });

  it("holds a link's proof to its own address even when registration is open", () => {
    expect(signUpAdmitted({ ...closed, open: true }, invited, "inna@example.test")).toBe(false);
    expect(signUpAdmitted({ ...closed, open: true }, invited, "zaproszona@example.test")).toBe(true);
  });

  it("refuses without a proof, even an administrator's address", () => {
    const policy = registrationPolicy({ ADMIN_EMAILS: "wlasciciel@example.test" });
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
