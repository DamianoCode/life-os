import { createHash, randomBytes } from "node:crypto";

/** 32 random bytes as base64url: 43 characters. */
export function createFeedToken(): string {
  return randomBytes(32).toString("base64url");
}

/** What the database keeps instead of the token: its SHA-256, hex. */
export function hashFeedToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

/** The token from the path segment (`<token>` or `<token>.ics`), or null when it cannot be one. */
export function parseFeedTokenParam(segment: string): string | null {
  const token = segment.endsWith(".ics") ? segment.slice(0, -4) : segment;
  return tokenPattern.test(token) ? token : null;
}

export const feedPath = (token: string) => `/kalendarz/ics/${token}.ics`;

/**
 * The address to paste into a calendar app. Only `https://` (from `BETTER_AUTH_URL`): no `webcal://` shortcut, since
 * some apps open `webcal:` over plain HTTP and the token would cross the network unencrypted.
 */
export function feedUrl(baseUrl: string, token: string): string {
  return new URL(feedPath(token), baseUrl).toString();
}
