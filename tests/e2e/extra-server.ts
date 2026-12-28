import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer as createHttpServer, request as httpRequest, type IncomingMessage, type ServerResponse } from "node:http";
import { createServer, connect, type AddressInfo, type Socket } from "node:net";

async function freePort() {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, "close");
  return port;
}

/** One more server on the same build, for a test that needs its own environment. Cookies of `localhost` work on it too. */
export async function startExtraServer(environment: Record<string, string>) {
  const port = await freePort();
  const url = `http://localhost:${port}`;
  const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "localhost", "--port", String(port)], {
    env: { ...process.env, BETTER_AUTH_URL: url, AI_PROVIDER: "", VAPID_PRIVATE_KEY: "", ...environment }, stdio: "ignore",
  });
  const stop = async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    // Not SIGTERM: a graceful exit has no time limit and waits for connections the browser still holds open (seen in CI:
    // every check passed, then the test timed out here). The server is thrown away, so there is nothing to finish.
    child.kill("SIGKILL");
    await once(child, "exit");
  };
  const deadline = Date.now() + 30_000;
  while (!(await fetch(`${url}/zdrowie/proces`).then((response) => response.ok, () => false))) {
    if (Date.now() > deadline || child.exitCode !== null) {
      await stop();
      throw new Error("The extra server did not start");
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return { url, stop };
}

/** A TCP relay to the database that can be cut and restored, so one server loses its database and the others do not. */
export async function databaseRelay(connectionString: string) {
  const target = new URL(connectionString);
  const sockets = new Set<Socket>();
  let up = true;
  const server = createServer((client) => {
    if (!up) return void client.destroy();
    const upstream = connect(Number(target.port || 5432), target.hostname);
    for (const [socket, other] of [[client, upstream], [upstream, client]] as const) {
      sockets.add(socket);
      socket.on("error", () => other.destroy());
      socket.on("close", () => { sockets.delete(socket); other.destroy(); });
      socket.pipe(other);
    }
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const relayed = new URL(connectionString);
  relayed.hostname = "127.0.0.1";
  relayed.port = String((server.address() as AddressInfo).port);
  const cut = () => {
    up = false;
    for (const socket of sockets) socket.destroy();
  };
  return {
    url: relayed.href,
    cut,
    restore: () => { up = true; },
    close: () => { cut(); server.close(); },
  };
}

/**
 * An HTTP server in front of an extra one, on its public address. `answer` may take a request over (return `true`) or hold
 * it back: a slow network, a proxy without its app, another deployment's files. `down` refuses every connection.
 */
export async function httpRelay() {
  const sockets = new Set<Socket>();
  const relay = {
    target: "", down: false,
    answer: undefined as undefined | ((request: IncomingMessage, response: ServerResponse) => boolean | Promise<boolean>),
  };
  const server = createHttpServer((request, response) => void (async () => {
    if (relay.down) return void request.socket.destroy();
    if (await relay.answer?.(request, response)) return;
    const { hostname, port } = new URL(relay.target);
    const upstream = httpRequest({ hostname, port, path: request.url, method: request.method, headers: request.headers }, (answer) => {
      response.writeHead(answer.statusCode!, answer.rawHeaders);
      answer.pipe(response);
    });
    upstream.on("error", () => response.destroy());
    request.pipe(upstream);
  })());
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  server.listen(0, "localhost");
  await once(server, "listening");
  return Object.assign(relay, {
    url: `http://localhost:${(server.address() as AddressInfo).port}`,
    cut: () => {
      relay.down = true;
      for (const socket of sockets) socket.destroy();
    },
    close: () => {
      server.close();
      for (const socket of sockets) socket.destroy();
    },
  });
}
