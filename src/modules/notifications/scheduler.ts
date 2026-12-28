import { pushKeys, pushWarnings, testReceiver } from "./config";
import { deliverDue, errorName } from "./deliver";
import { sendPush } from "./send";

/** A reminder comes at most this much after its time. */
const tickMs = 30_000;

/**
 * Sends notifications from the app's own process (one on the VPS, docs/wdrozenie.md). Nothing it does reaches a request: errors
 * end in the log, the timer does not keep the process alive, and after SIGTERM no new sending begins (Next.js closes the
 * server on its own; what was cut off waits in the database for the next start).
 */
export function startNotifications(): void {
  for (const warning of pushWarnings()) console.warn(warning);
  if (!pushKeys()) return;
  let stopping = false;
  let lastError = "";
  const stop = () => { stopping = true; };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);

  const tick = async () => {
    try {
      await deliverDue({ send: sendPush, stopped: () => stopping });
      lastError = "";
    } catch (error) {
      // A database that is down says so once, not twice a minute.
      const name = errorName(error);
      if (name !== lastError) console.error(`[powiadomienia] ${name}`);
      lastError = name;
    }
    // Tests do not wait half a minute.
    if (!stopping) setTimeout(tick, testReceiver() ? 1_000 : tickMs).unref();
  };
  // Not during the start itself, which the first requests are waiting for.
  setTimeout(tick, 2_000).unref();
}
