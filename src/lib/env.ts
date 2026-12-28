export function requiredEnv(name: string) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing environment variable ${name}. See README.md.`);
  }
  return value;
}

/** Test-only settings work on a local plain HTTP address and nowhere else. */
export function servedLocally(baseURL: string) {
  const { protocol, hostname } = new URL(baseURL);
  return protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
}

export function authRateLimitDisabled(baseURL: string) {
  return process.env.LIFE_OS_DISABLE_RATE_LIMIT === "1" && servedLocally(baseURL);
}
