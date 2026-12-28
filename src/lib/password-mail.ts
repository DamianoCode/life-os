import { requiredEnv } from "./env";
import { sendMailAfterResponse } from "./mail-after";
import { householdTimeZone } from "./warsaw-date";

export const passwordChangedSubject = "Life OS — zmieniono hasło";

const when = new Intl.DateTimeFormat("pl-PL", { timeZone: householdTimeZone, dateStyle: "long", timeStyle: "short" });

export type PasswordChanged = {
  /** In "Konto", or by a link from "Nie pamiętam hasła". */
  way: "account" | "reset";
  /** The person's calendar link: just disabled, still working, or there was none (nothing is said then). */
  calendar: "disabled" | "active" | "none";
};

export function passwordChangedText({ way, calendar }: PasswordChanged, now = new Date()): string {
  const page = (path: string) => new URL(path, requiredEnv("BETTER_AUTH_URL")).href;
  return [
    `Hasło do Twojego konta w Life OS zostało zmienione (${when.format(now)}).${way === "reset" ? " Wszystkie urządzenia są wylogowane." : ""}`,
    calendar === "disabled" && "Link kalendarza jest wyłączony. Jeśli oglądasz wydarzenia z Life OS w innym kalendarzu, utwórz nowy link i dodaj kalendarz od nowa:"
      + `\n\n${page("/kalendarz/subskrypcja")}`,
    `Jeśli to Ty, ${calendar === "disabled" ? "nic więcej" : "nic"} nie musisz robić. Jeśli to nie Ty, od razu ustaw nowe hasło przez „Nie pamiętam hasła”. `
      + `To wyloguje wszystkie urządzenia${calendar === "active" ? " i wyłączy link kalendarza" : ""}:\n\n${page("/logowanie/odzyskaj-haslo")}`,
  ].filter(Boolean).join("\n\n");
}

/** Without the address or the reason in the log when it fails. */
export function sendPasswordChangedMail(email: string, change: PasswordChanged) {
  sendMailAfterResponse(email, passwordChangedSubject, passwordChangedText(change), "[account] Password change e-mail delivery failed");
}
