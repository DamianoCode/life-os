/**
 * One HTTP(S) request to an address that was already checked: the socket connects to exactly that
 * address (the `lookup` below hands it over instead of asking DNS again), while the `Host` header
 * and TLS (SNI and certificate) keep the page's host name. `node:http`/`node:https`, because Node's
 * `fetch` (undici) cannot be given a fixed address without the `undici` package.
 */
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { unbracket } from "./address";

export type TransportRequest = {
  url: URL;
  /** The checked address to connect to. */
  address: string;
  family: 4 | 6;
  headers: Record<string, string>;
  signal: AbortSignal;
  /** Sent with POST; without it the request is a GET. */
  body?: Uint8Array;
};

export type TransportResponse = {
  status: number;
  /** Lower-case names; only the first value of a repeated header. */
  headers: Record<string, string | undefined>;
  /** The body, already decompressed. */
  body: AsyncIterable<Uint8Array>;
  /** Drops the rest of the body and the connection. */
  close: () => void;
};

/** Sends one request and gives back the status, headers and body stream. Never follows redirects. */
export type Transport = (request: TransportRequest) => Promise<TransportResponse>;

/** A DNS lookup that always answers with the pinned address, in both shapes Node asks for (`all` or not). */
export function pinnedLookup(address: string, family: 4 | 6): LookupFunction {
  return ((_hostname: string, options: { all?: boolean }, callback: (...args: unknown[]) => void) => {
    if (options?.all) callback(null, [{ address, family }]);
    else callback(null, address, family);
  }) as LookupFunction;
}

function headerValues(message: IncomingMessage): Record<string, string | undefined> {
  const headers: Record<string, string | undefined> = {};
  for (const [name, value] of Object.entries(message.headers)) headers[name] = Array.isArray(value) ? value[0] : value;
  return headers;
}

/** gzip, deflate and br are undone here, so the size limit counts what the page really is. */
function decoded(message: IncomingMessage, encoding: string | undefined): AsyncIterable<Uint8Array> {
  const name = (encoding ?? "identity").trim().toLowerCase();
  if (name === "" || name === "identity") return message;
  const decoder = name === "gzip" || name === "x-gzip" ? createGunzip()
    : name === "deflate" ? createInflate()
      : name === "br" ? createBrotliDecompress()
        : null;
  if (!decoder) throw new Error(`unsupported content-encoding ${name}`);
  message.on("error", (error) => decoder.destroy(error));
  return message.pipe(decoder);
}

/**
 * The real transport. `port` is for tests only (a local server stands in for the page's host);
 * production always uses the URL's own port, which `checkPageUrl` limits to 80 and 443.
 */
export function requestPinned(request: TransportRequest, { port }: { port?: number } = {}): Promise<TransportResponse> {
  const { url, address, family, headers, signal, body } = request;
  const secure = url.protocol === "https:";
  const host = unbracket(url.hostname);
  return new Promise((resolve, reject) => {
    const outgoing = (secure ? httpsRequest : httpRequest)({
      protocol: url.protocol,
      host,
      port: port ?? (url.port ? Number(url.port) : secure ? 443 : 80),
      path: `${url.pathname}${url.search}`,
      method: body ? "POST" : "GET",
      // `url.host` leaves out a default port, as browsers do.
      headers: { ...headers, host: url.host, ...(body ? { "content-length": String(body.byteLength) } : {}) },
      signal,
      lookup: pinnedLookup(address, family),
      // One connection per request: a pooled socket could belong to another host's address.
      agent: false,
      ...(secure && isIP(host) === 0 ? { servername: host } : {}),
    }, (message) => {
      try {
        resolve({
          status: message.statusCode ?? 0,
          headers: headerValues(message),
          body: decoded(message, headerValues(message)["content-encoding"]),
          close: () => {
            message.destroy();
            outgoing.destroy();
          },
        });
      } catch (error) {
        message.destroy();
        reject(error);
      }
    });
    outgoing.on("error", reject);
    outgoing.end(body);
  });
}

export const nodeTransport: Transport = (request) => requestPinned(request);
