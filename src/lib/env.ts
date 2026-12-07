export function requiredEnv(name: string) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing environment variable ${name}. See README.md.`);
  }
  return value;
}

export function authRateLimitDisabled(baseURL: string) {
  if (process.env.LIFE_OS_DISABLE_RATE_LIMIT !== "1") return false;
  const { protocol, hostname } = new URL(baseURL);
  return protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
}
