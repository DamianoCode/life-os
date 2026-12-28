import { spawn } from "node:child_process";
import { once } from "node:events";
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
    env: { ...process.env, BETTER_AUTH_URL: url, AI_PROVIDER: "", ...environment }, stdio: "ignore",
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
