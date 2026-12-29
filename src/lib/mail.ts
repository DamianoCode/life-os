import nodemailer from "nodemailer";
import { requiredEnv } from "./env";

const localHosts = ["localhost", "127.0.0.1", "[::1]"];

/**
 * `smtp://` starts without encryption and asks for it later. Without `requireTLS` a server (or somebody on the way) that
 * does not offer it gets the SMTP password and the message in plain text. Only this computer (Mailpit) may do without;
 * an explicit `?requireTLS=` in SMTP_URL wins.
 */
export function smtpUrl(value: string) {
  const url = new URL(value);
  if (!url.searchParams.has("requireTLS") && !localHosts.includes(url.hostname)) url.searchParams.set("requireTLS", "true");
  url.searchParams.set("connectionTimeout", "5000");
  url.searchParams.set("greetingTimeout", "5000");
  url.searchParams.set("socketTimeout", "10000");
  return url.href;
}

/** Only the kind of failure (ETLS, EAUTH 535…): the error's text may hold an address or the server's reply. */
function failureCode(error: unknown) {
  const { code, responseCode } = (error ?? {}) as { code?: unknown; responseCode?: unknown };
  return [typeof code === "string" ? code : "unknown", typeof responseCode === "number" ? responseCode : ""].join(" ").trim();
}

export async function sendMail(to: string, subject: string, message: string) {
  const transport = nodemailer.createTransport(smtpUrl(requiredEnv("SMTP_URL")));
  const result = await transport.sendMail({ from: requiredEnv("MAIL_FROM"), to, subject, text: message }).catch((error: unknown) => {
    console.error(`[mail] SMTP failure: ${failureCode(error)}`);
    throw error;
  });
  if (result.accepted.length === 0) throw new Error("SMTP did not accept the recipient");
}
