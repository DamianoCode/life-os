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

/** The line at the bottom of the list, or `null` when there is nothing to say. */
export function syncLine({ changes, trouble }: Pick<SyncState, "changes" | "trouble">, connectionLost: boolean): string | null {
  if (changes.length > 0 && trouble) return `${troubleLabels[trouble]} · ${waitingLabel(changes.length)}`;
  if (changes.length === 0 && connectionLost) return "Bez połączenia · lista może być nieaktualna";
  return null;
}

/** Why something that needs the server's own state of the list cannot be saved yet; `undefined` when it can. */
export function waitingReason({ changes, trouble }: Pick<SyncState, "changes" | "trouble">): string | undefined {
  if (changes.length === 0) return undefined;
  switch (trouble) {
    case null: return "Wysyłam odhaczenia…";
    case "offline":
    case "server":
      return "Potrzebne jest połączenie: najpierw muszą się wysłać odhaczenia z listy. Wyślą się same, gdy sieć wróci.";
    case "signed_out": return "Sesja wygasła. Zaloguj się, żeby wysłać odhaczenia z listy.";
    default: return "Nie udało się wysłać odhaczeń z listy. Odśwież stronę.";
  }
}

/** One sentence per change that was not saved. */
export function noticeText({ name, reason, now }: ChangeNotice): string {
  switch (reason) {
    case "removed": return `„${name}”: ktoś usunął tę pozycję z listy.`;
    case "renamed": return `„${name}” to teraz „${now ?? "inna pozycja"}”. Sprawdź, czy jest kupione.`;
    case "settled": return `„${name}”: ktoś zapisał już wydatek, więc zostaje w kupionych.`;
    case "transferred": return `„${name}”: ktoś przeniósł już do zapasów, więc zostaje w kupionych.`;
    case "changed": return `„${name}”: ktoś zmienił tę pozycję w tym czasie. Sprawdź, czy jest dobrze odhaczona.`;
    case "no_access": return `„${name}”: nie masz już dostępu do tego gospodarstwa.`;
    case "invalid": return `„${name}”: nie udało się zapisać. Odhacz jeszcze raz.`;
  }
}
