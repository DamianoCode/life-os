/** A browser's side of Web Push, written separately from `encryption.ts`: its keys, reading a message and checking who sent it. */
import { createDecipheriv, createECDH, createHmac, createPublicKey, randomBytes, verify } from "node:crypto";
import { once } from "node:events";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";

const hmac = (key: Buffer, data: Buffer) => createHmac("sha256", key).update(data).digest();

export function pushBrowser(given?: { privateKey: string; auth: string }) {
  const ecdh = createECDH("prime256v1");
  if (given) ecdh.setPrivateKey(given.privateKey, "base64url");
  else ecdh.generateKeys();
  const auth = given ? Buffer.from(given.auth, "base64url") : randomBytes(16);
  return {
    endpoint: `https://fcm.googleapis.com/fcm/send/${randomBytes(16).toString("hex")}`,
    p256dh: ecdh.getPublicKey().toString("base64url"),
    auth: auth.toString("base64url"),
    /** RFC 8291, section 3.4, step by step. */
    decrypt(body: Buffer): string {
      const salt = body.subarray(0, 16);
      const senderKey = body.subarray(21, 21 + body[20]);
      const extracted = hmac(auth, ecdh.computeSecret(senderKey));
      const secret = hmac(extracted, Buffer.concat([Buffer.from("WebPush: info\0"), ecdh.getPublicKey(), senderKey, Buffer.from([1])]));
      const material = hmac(salt, secret);
      const key = hmac(material, Buffer.from("Content-Encoding: aes128gcm\0\x01")).subarray(0, 16);
      const nonce = hmac(material, Buffer.from("Content-Encoding: nonce\0\x01")).subarray(0, 12);
      const record = body.subarray(21 + body[20]);
      const decipher = createDecipheriv("aes-128-gcm", key, nonce);
      decipher.setAuthTag(record.subarray(-16));
      const plain = Buffer.concat([decipher.update(record.subarray(0, -16)), decipher.final()]);
      if (plain.at(-1) !== 2) throw new Error("Not the last record");
      return plain.subarray(0, -1).toString("utf8");
    },
  };
}

/** The claims of a VAPID header whose signature fits the key it names. */
export function readVapid(authorization: string): { claims: { aud: string; exp: number; sub: string }; publicKey: string } {
  const [, token, publicKey] = /^vapid t=([\w.-]+), k=([\w-]+)$/.exec(authorization) ?? [];
  const point = Buffer.from(publicKey, "base64url");
  const key = createPublicKey({ format: "jwk", key: {
    kty: "EC", crv: "P-256", x: point.subarray(1, 33).toString("base64url"), y: point.subarray(33).toString("base64url"),
  } });
  const [head, claims, signature] = token.split(".");
  const valid = verify("sha256", Buffer.from(`${head}.${claims}`), { key, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"));
  if (!valid) throw new Error("Wrong VAPID signature");
  return { claims: JSON.parse(Buffer.from(claims, "base64url").toString()), publicKey };
}

export type Received = { path: string; headers: IncomingHttpHeaders; body: Buffer };

/** A push service on this machine. `answer` decides about each message; 201 by default. */
export async function pushService() {
  const service = { received: [] as Received[], answer: (_message: Received): number => 201 };
  const server = createServer((request, response) => void (async () => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const message = { path: request.url ?? "", headers: request.headers, body: Buffer.concat(chunks) };
    service.received.push(message);
    response.writeHead(service.answer(message)).end();
  })());
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  return Object.assign(service, { port, url: `http://127.0.0.1:${port}`, close: () => { server.close(); server.closeAllConnections(); } });
}
