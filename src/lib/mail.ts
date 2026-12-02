import nodemailer from "nodemailer";
import { requiredEnv } from "./env";

export async function sendMail(to: string, subject: string, message: string) {
  const url = new URL(requiredEnv("SMTP_URL"));
  url.searchParams.set("connectionTimeout", "5000");
  url.searchParams.set("greetingTimeout", "5000");
  url.searchParams.set("socketTimeout", "10000");
  const transport = nodemailer.createTransport(url.href);
  const result = await transport.sendMail({ from: requiredEnv("MAIL_FROM"), to, subject, text: message });
  if (result.accepted.length === 0) throw new Error("SMTP did not accept the recipient");
}
