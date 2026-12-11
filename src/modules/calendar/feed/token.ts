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

/** The address to paste (`https://…`) and the one that opens a calendar app (`webcal://…`). */
export function feedUrls(baseUrl: string, token: string): { https: string; webcal: string } {
  const https = new URL(feedPath(token), baseUrl).toString();
  return { https, webcal: https.replace(/^https?:\/\//, "webcal://") };
}
