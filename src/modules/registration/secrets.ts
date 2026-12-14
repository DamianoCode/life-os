import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { auth } from "../../lib/auth";

/**
 * The one-time secrets behind every sign-up link (start link, household invitation, app invitation): 32 random bytes
 * in base64url, kept in Better Auth's verification table under a hashed identifier. Each kind keeps its own prefix and
 * its own rules in `consumeProof`; only the mechanics live here.
 */
export const signUpSecretSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export function newSignUpSecret() {
  return randomBytes(32).toString("base64url");
}

/**
 * The identifier as Better Auth stores it under `storeIdentifier: "hashed"`: SHA-256 of the whole `prefix + secret`,
 * base64url without padding. For rows written in our own transaction; Better Auth finds and spends them as its own.
 */
export function storedSecretIdentifier(prefix: string, secret: string) {
  return createHash("sha256").update(`${prefix}${secret}`).digest("base64url");
}

/** Creates one secret through Better Auth and returns it for the e-mail. */
export async function issueSignUpSecret(prefix: string, value: string, expiresAt: Date) {
  const secret = newSignUpSecret();
  const context = await auth.$context;
  await context.internalAdapter.createVerificationValue({ identifier: `${prefix}${secret}`, value, expiresAt });
  return secret;
}
