/**
 * Web Push on the wire: the content encrypted for one browser (RFC 8291 over RFC 8188, `aes128gcm`) and the instance's
 * signature (VAPID, RFC 8292). Written on `node:crypto`: these are two short, frozen standards with published test vectors
 * (tests/unit/push-encryption.test.ts), while the `web-push` package brings its own HTTP client, which cannot be pinned to a checked
 * address (SSRF), and several dependencies.
 */
import { createCipheriv, createECDH, hkdfSync, randomBytes, sign } from "node:crypto";
import type { VapidKeys } from "./config";

export type BrowserKeys = { p256dh: string; auth: string };

const recordSize = 4096;
/** The largest content every push service takes: 4096 bytes with the header (86), the delimiter and the tag (17). */
export const maxContentBytes = recordSize - 86 - 17;

const hkdf = (secret: Uint8Array, salt: Uint8Array, info: Uint8Array | string, length: number) =>
  Buffer.from(hkdfSync("sha256", secret, salt, info, length));

/** `material` is for the standard's test vector only: every message needs its own salt and key. */
export function encryptContent(content: string, browser: BrowserKeys, material?: { salt: Buffer; privateKey: Buffer }): Buffer {
  const plain = Buffer.from(content, "utf8");
  if (plain.byteLength > maxContentBytes) throw new RangeError("Push content is too long");
  const browserKey = Buffer.from(browser.p256dh, "base64url");
  const ecdh = createECDH("prime256v1");
  if (material) ecdh.setPrivateKey(material.privateKey);
  else ecdh.generateKeys();
  const ownKey = ecdh.getPublicKey();
  const salt = material?.salt ?? randomBytes(16);

  const secret = hkdf(ecdh.computeSecret(browserKey), Buffer.from(browser.auth, "base64url"),
    Buffer.concat([Buffer.from("WebPush: info\0"), browserKey, ownKey]), 32);
  const key = hkdf(secret, salt, "Content-Encoding: aes128gcm\0", 16);
  const nonce = hkdf(secret, salt, "Content-Encoding: nonce\0", 12);

  const header = Buffer.alloc(21);
  salt.copy(header);
  header.writeUInt32BE(recordSize, 16);
  header.writeUInt8(ownKey.byteLength, 20);
  const cipher = createCipheriv("aes-128-gcm", key, nonce);
  // 0x02 ends the last (here the only) record.
  return Buffer.concat([header, ownKey, cipher.update(plain), cipher.update(Buffer.from([2])), cipher.final(), cipher.getAuthTag()]);
}

/** Whether content can be encrypted for these keys: a point on the curve and 16 bytes. */
export function validBrowserKeys({ p256dh, auth }: BrowserKeys): boolean {
  if (!/^[A-Za-z0-9_-]{87}$/.test(p256dh) || !/^[A-Za-z0-9_-]{22}$/.test(auth)) return false;
  try {
    encryptContent("", { p256dh, auth });
    return true;
  } catch {
    return false;
  }
}

const tokenHours = 12;
const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** The `Authorization` header for one push service (`endpoint`'s origin). */
export function vapidAuthorization(endpoint: string, keys: VapidKeys, now: Date): string {
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(now.getTime() / 1000) + tokenHours * 3600, sub: keys.subject };
  const token = `${part({ typ: "JWT", alg: "ES256" })}.${part(claims)}`;
  const signature = sign("sha256", Buffer.from(token), { key: keys.privateKey, dsaEncoding: "ieee-p1363" });
  return `vapid t=${token}.${signature.toString("base64url")}, k=${keys.publicKey}`;
}
