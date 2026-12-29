import { createServer, type Server } from "node:net";
import type { AddressInfo } from "node:net";
import nodemailer from "nodemailer";
import { afterEach, expect, test, vi } from "vitest";
import { sendMail, smtpUrl } from "../../src/lib/mail";

let server: Server | undefined;
afterEach(() => {
  vi.unstubAllEnvs();
  server?.close();
});

/** An SMTP server that never offers STARTTLS, like one behind somebody who removed the offer; returns what it was sent. */
async function plainServer() {
  const received: string[] = [];
  server = createServer((socket) => {
    let inMessage = false;
    socket.on("error", () => {});
    socket.write("220 test ESMTP\r\n");
    socket.on("data", (data) => {
      const text = data.toString();
      received.push(text);
      if (inMessage) {
        if (!text.endsWith("\r\n.\r\n")) return;
        inMessage = false;
        socket.write("250 OK\r\n");
      } else if (/^EHLO/i.test(text)) socket.write("250-test\r\n250 AUTH PLAIN\r\n");
      else if (/^AUTH/i.test(text)) socket.write("235 OK\r\n");
      else if (/^DATA/i.test(text)) {
        inMessage = true;
        socket.write("354 Go\r\n");
      } else if (/^STARTTLS/i.test(text)) socket.write("502 Not implemented\r\n");
      else socket.write("250 OK\r\n");
    });
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  return { port: (server.address() as AddressInfo).port, received };
}

test.each([
  ["smtp://u:p@smtp.example.com:587", "true"],
  ["smtp://u:p@localhost.example.com:587", "true"],
  ["smtp://u:p@smtp.example.com:587?requireTLS=false", "false"],
  ["smtp://127.0.0.1:1025", null],
  ["smtp://localhost:1025", null],
  ["smtp://[::1]:1025", null],
])("%s: requireTLS %s", (value, expected) => {
  expect(new URL(smtpUrl(value)).searchParams.get("requireTLS")).toBe(expected);
});

test("bez szyfrowania od serwera hasło i wiadomość nie wychodzą", async () => {
  const { port, received } = await plainServer();
  // The rule for a remote host, against a server on this computer.
  const url = new URL(smtpUrl("smtp://login:tajne@smtp.example.com:587"));
  url.host = `127.0.0.1:${port}`;
  const transport = nodemailer.createTransport(url.href);
  await expect(transport.sendMail({ from: "a@example.test", to: "b@example.test", subject: "Reset", text: "link" })).rejects.toMatchObject({ code: "ETLS" });
  expect(received.join("")).toMatch(/^EHLO/);
  expect(received.join("")).not.toMatch(/AUTH|MAIL FROM|link/);
});

test("lokalna skrzynka bez szyfrowania dostaje mail z nadawcą z nazwą", async () => {
  const { port, received } = await plainServer();
  vi.stubEnv("SMTP_URL", `smtp://127.0.0.1:${port}`);
  vi.stubEnv("MAIL_FROM", "Life OS <life-os@example.test>");
  await sendMail("iga@example.test", "Zaproszenie", "Treść");
  const all = received.join("");
  expect(all).toContain("MAIL FROM:<life-os@example.test>");
  expect(all).toContain("RCPT TO:<iga@example.test>");
  expect(all).toContain("From: Life OS <life-os@example.test>");
});

test("w logu jest tylko kod błędu, a błąd wraca do wywołującego", async () => {
  const { port } = await plainServer();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("SMTP_URL", `smtp://login:tajne@127.0.0.1:${port}?requireTLS=true`);
  vi.stubEnv("MAIL_FROM", "life-os@example.test");
  await expect(sendMail("iga@example.test", "Reset", "link")).rejects.toMatchObject({ code: "ETLS" });
  expect(log.mock.calls).toEqual([["[mail] SMTP failure: ETLS 502"]]);
  log.mockRestore();
});
