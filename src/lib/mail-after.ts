import { after } from "next/server";
import { sendMail } from "./mail";

/**
 * Sends an e-mail after the response, so a slow or broken mail server neither delays nor undoes what the person did.
 * A failure only leaves `failureLog` in the log: never the address, the content or a link.
 */
export function sendMailAfterResponse(to: string, subject: string, message: string, failureLog: string) {
  const deliver = () => sendMail(to, subject, message).catch(() => {
    console.error(failureLog);
  });
  try {
    after(deliver);
  } catch {
    // Direct calls outside Next (tests, scripts) have no response lifecycle.
    void deliver();
  }
}
