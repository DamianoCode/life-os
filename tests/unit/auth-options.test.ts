import { describe, expect, it } from "vitest";
import { authOptions } from "../../src/lib/auth-options";

describe("the client's address for the limits on signing in", () => {
  it("comes from the header named in TRUST_PROXY, as for the calendar feed", () => {
    expect(authOptions(undefined, " CF-Connecting-IP ")).toMatchObject({ advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } } });
    expect(authOptions(undefined, "")).not.toHaveProperty("advanced");
  });
});
