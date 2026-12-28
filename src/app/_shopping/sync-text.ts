import type { ChangeNotice } from "@/modules/kitchen/changes/queue";
import type { SendTrouble, SyncState } from "@/modules/kitchen/changes/sender";
import { plural } from "../_recipes/recipe-text";

/** "1 zmiana czeka", "3 zmiany czekają", "5 zmian czeka". */
export const waitingLabel = (count: number) =>
  `${count} ${plural(count, "zmiana czeka", "zmiany czekają", "zmian czeka")}`;

const troubleLabels: Record<SendTrouble, string> = {
  offline: "Bez połączenia",
  server: "Serwer nie odpowiada",
  signed_out: "Sesja wygasła",
  other_account: "Zalogowano inne konto",
  refused: "Nie udało się wysłać",
};

const warsaw = { timeZone: "Europe/Warsaw" } as const;
const dayKey = new Intl.DateTimeFormat("sv-SE", warsaw);
const timeOnly = new Intl.DateTimeFormat("pl-PL", { ...warsaw, hour: "2-digit", minute: "2-digit" });
const dayMonth = new Intl.DateTimeFormat("pl-PL", { ...warsaw, day: "numeric", month: "long" });

/** How old the shown data is: "lista z 14:32", from another day "lista z 27 grudnia, 14:32". */
export function readAtLabel(readAt: string, now = new Date()): string {
  const read = new Date(readAt);
  const time = timeOnly.format(read);
  return `lista z ${dayKey.format(read) === dayKey.format(now) ? time : `${dayMonth.format(read)}, ${time}`}`;
}

/** The line at the bottom of the list, or `null` when there is nothing to say. */
export function syncLine({ changes, trouble }: Pick<SyncState, "changes" | "trouble">, connectionLost: boolean, readAt: string): string | null {
  if (changes.length > 0 && trouble) return `${troubleLabels[trouble]} · ${waitingLabel(changes.length)}`;
  if (changes.length === 0 && connectionLost) return `Bez połączenia · ${readAtLabel(readAt)}`;
  return null;
}

/** Why something that needs the server's own state of the list cannot be saved yet; `undefined` when it can. */
export function waitingReason({ changes, trouble }: Pick<SyncState, "changes" | "trouble">): string | undefined {
  if (changes.length === 0) return undefined;
  switch (trouble) {
    case null: return "Wysyłam zmiany…";
    case "offline":
    case "server":
      return "Potrzebne jest połączenie: najpierw muszą się wysłać zmiany z listy. Wyślą się same, gdy sieć wróci.";
    case "signed_out": return "Sesja wygasła. Zaloguj się, żeby wysłać zmiany z listy.";
    default: return "Nie udało się wysłać zmian z listy. Odśwież stronę.";
  }
}

/** One sentence per change that was not saved. */
export function noticeText({ name, reason, now }: ChangeNotice): string {
  switch (reason) {
    case "removed": return `„${name}”: ktoś usunął tę pozycję z listy.`;
    case "renamed": return `„${name}” to teraz „${now ?? "inna pozycja"}”. Sprawdź, czy jest kupione.`;
    case "settled": return `„${name}”: ktoś zapisał już wydatek, więc zostaje w kupionych.`;
    case "transferred": return `„${name}”: ktoś przeniósł już do zapasów, więc zostaje w kupionych.`;
    case "changed": return `„${name}”: ktoś zmienił tę pozycję w tym czasie, więc zostaje na liście. Sprawdź ją.`;
    case "quantity": return `„${name}”: łączna ilość byłaby za duża. Popraw ilość na liście.`;
    case "expired": return `„${name}”: czekało zbyt długo. Sprawdź, czy jest na liście i czy jest dobrze odhaczone.`;
    case "no_access": return `„${name}”: nie masz już dostępu do tego gospodarstwa.`;
    case "invalid": return `„${name}”: nie udało się zapisać. Spróbuj jeszcze raz.`;
  }
}
