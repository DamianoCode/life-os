import { expect, type APIRequestContext } from "@playwright/test";

type MailSummary = { ID: string; Subject: string };
const mailpit = process.env.MAILPIT_API_URL ?? "http://127.0.0.1:8025";

export async function mailLink(request: APIRequestContext, email: string, subject: string, previousId?: string) {
  let message: MailSummary | undefined;
  await expect.poll(async () => {
    const response = await request.get(`${mailpit}/api/v1/search`, { params: { query: `to:${email}` } });
    if (!response.ok()) throw new Error(`Mailpit search failed (${response.status()})`);
    const { messages } = await response.json() as { messages?: MailSummary[] };
    message = messages?.find(({ ID, Subject }) => ID !== previousId && Subject === subject);
    return Boolean(message);
  }, { message: `Mailpit should receive '${subject}' for ${email}`, timeout: 10_000 }).toBe(true);

  if (!message) throw new Error("Missing message");
  const response = await request.get(`${mailpit}/api/v1/message/${message.ID}`);
  expect(response.ok()).toBe(true);
  const { Text } = await response.json() as { Text: string };
  const url = Text.split(/\r?\n/).map((line) => line.trim()).find((line) => /^https?:\/\//.test(line));
  if (!url) throw new Error("Mail has no link");
  return { id: message.ID, url };
}
