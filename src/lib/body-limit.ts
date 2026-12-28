/**
 * The request with its body read into memory up to `maxBytes`, or `null` when there is more. For handlers that anyone may
 * call and that read the whole body themselves (Better Auth): Next.js puts no limit on Route Handlers. The bytes are
 * counted as they come, so a missing or false `Content-Length` changes nothing.
 */
export async function withLimitedBody(request: Request, maxBytes: number): Promise<Request | null> {
  if (Number(request.headers.get("content-length") ?? 0) > maxBytes) return null;
  if (!request.body) return request;
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body.getReader();
  for (let read = await reader.read(); !read.done; read = await reader.read()) {
    size += read.value.byteLength;
    if (size > maxBytes) {
      // Not awaited: the answer does not wait for a client that keeps sending.
      void reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(read.value);
  }
  return new Request(request.url, { method: request.method, headers: request.headers, body: Buffer.concat(chunks), signal: request.signal });
}
