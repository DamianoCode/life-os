import { createHash } from "node:crypto";
import { and, eq, lt, sql } from "drizzle-orm";
import { z, ZodError } from "zod";
import { captureKeys } from "../../db/capture-schema";
import { asUser, type AppTransaction } from "../../db/database";
import { RowLimitError } from "../../db/row-limit";
import { parseExpenseForm } from "../budget/expense-input";
import { recordExpenseInTx } from "../budget/expenses";
import {
  CalendarEventAccessError, CalendarEventInputError, createCalendarEventInTx, rethrowWriteError as rethrowEventWriteError,
} from "../calendar/events";
import { eventFieldOf } from "../calendar/event-form";
import { createCalendarEventSchema } from "../calendar/event-validation";
import { errorSummary } from "../kitchen/cookbook/save-http";
import { householdIdSchema } from "../kitchen/validation";
import { asPantryUser, PantryAccessError } from "../pantry/access";
import { addPantryItemsInTx } from "../pantry/service";
import { pantryAddInputSchema } from "../pantry/validation";
import {
  addTaskInTx, rethrowTaskWriteError, TaskAccessError, TaskAssigneeError, TaskRepeatEndError, TaskTimeError,
} from "../tasks/service";
import { newTaskSchema } from "../tasks/validation";
import type { SavedKind, SaveEntry, SaveField, SaveResult } from "./protocol";

/** How long the keys of saved entries are kept; the database's cleanup policy has the same number. */
export const captureKeyDays = 90;

/** The entry was saved before with other values, perhaps as another kind. */
class ChangedSinceSaved extends Error {
  constructor(readonly savedAs: SavedKind) {
    super();
  }
}
/** What the person can correct on the card. */
class Refused extends Error {
  constructor(message: string, readonly field?: SaveField) {
    super(message);
  }
}

const noAccess = "To gospodarstwo jest już niedostępne.";
const changed: Record<SavedKind, string> = {
  task: "To zadanie zapisało się już wcześniej, przed poprawką. Popraw je w Zadaniach i usuń ten wpis.",
  event: "To wydarzenie zapisało się już wcześniej, przed poprawką. Popraw je w Kalendarzu i usuń ten wpis.",
  pantry: "Ten produkt zapisał się już wcześniej, przed poprawką. Popraw go w Zapasach i usuń ten wpis.",
  expense: "Ten wydatek zapisał się już wcześniej, przed poprawką. Popraw go w Budżecie i usuń ten wpis.",
};

/** The same values give the same text, whatever order their names came in. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    return `{${Object.entries(value).filter(([, item]) => item !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, item]) => `${JSON.stringify(name)}:${canonical(item)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/**
 * Whether this entry is new; its key goes in with it. A second request with the same key waits here for the first one's
 * transaction, so two at once save one entry.
 */
async function claim(tx: AppTransaction, userId: string, { id, kind, data }: SaveEntry): Promise<boolean> {
  await tx.delete(captureKeys).where(and(eq(captureKeys.userId, userId), lt(captureKeys.createdAt, sql`now() - make_interval(days => ${captureKeyDays})`)));
  const contentHash = createHash("sha256").update(canonical({ kind, data })).digest("hex");
  const [added] = await tx.insert(captureKeys).values({ userId, entryId: id, kind, contentHash }).onConflictDoNothing().returning({ id: captureKeys.entryId });
  if (added) return true;
  const [saved] = await tx.select({ contentHash: captureKeys.contentHash, kind: captureKeys.kind }).from(captureKeys)
    .where(and(eq(captureKeys.userId, userId), eq(captureKeys.entryId, id)));
  if (saved?.contentHash !== contentHash) throw new ChangedSinceSaved(saved?.kind ?? kind);
  return false;
}

const pantryEntrySchema = pantryAddInputSchema.extend({ householdId: householdIdSchema });

/** Where a refused value sits on the card. */
const taskFields: Record<string, SaveField> = { title: "text", plannedFor: "day", plannedTime: "time", assignedUserId: "person", repeat: "repeat" };
const pantryFields: Record<string, SaveField> = { name: "text", quantity: "quantity", packageQuantity: "package", packageUnit: "package", expiresOn: "expiresOn" };
const expenseFields: Record<string, SaveField> = { title: "text", expenseDate: "day", amount: "amount", category: "category", source: "source", payerId: "source" };

function eventField(path: readonly PropertyKey[]): SaveField | undefined {
  const field = eventFieldOf(path);
  if (field?.startsWith("repeat")) return "repeat";
  return field === "title" ? "text" : field === "day" ? "day" : field === "startTime" ? "time" : field === "endTime" ? "endTime" : undefined;
}

const savers: Record<SavedKind, (userId: string, entry: SaveEntry) => Promise<void>> = {
  async task(userId, entry) {
    const input = newTaskSchema.safeParse(entry.data);
    if (!input.success) {
      const [{ path, message }] = input.error.issues;
      const field = taskFields[String(path[0])];
      throw new Refused(field ? message : "Sprawdź zadanie.", field);
    }
    await asUser(userId, async (tx) => {
      if (await claim(tx, userId, entry)) await addTaskInTx(tx, userId, input.data);
    }).catch(rethrowTaskWriteError);
  },
  async event(userId, entry) {
    const input = createCalendarEventSchema.safeParse(entry.data);
    if (!input.success) {
      const [{ path, message }] = input.error.issues;
      throw new Refused(message, eventField(path));
    }
    const { householdId, ...event } = input.data;
    await asUser(userId, async (tx) => {
      if (await claim(tx, userId, entry)) await createCalendarEventInTx(tx, userId, householdId, event);
    }).catch(rethrowEventWriteError);
  },
  async pantry(userId, entry) {
    const input = pantryEntrySchema.safeParse(entry.data);
    if (!input.success) {
      const [{ path }] = input.error.issues;
      // Only the package size is checked across fields.
      const field = path.length === 0 ? "package" : pantryFields[String(path[0])];
      throw new Refused(field === "package" ? "Sprawdź, ile mieści opakowanie, i wybierz jednostkę." : field === "quantity" ? "Podaj ilość większą od zera." : field === "expiresOn" ? "Podaj poprawną datę ważności." : "Podaj nazwę produktu.", field);
    }
    const { householdId, ...item } = input.data;
    await asPantryUser(userId, async (tx) => {
      if (await claim(tx, userId, entry)) await addPantryItemsInTx(tx, userId, householdId, [item]);
    });
  },
  /** The entry's id is also the expense's own key in the budget's ledger (`request_key`). */
  async expense(userId, entry) {
    const form = new FormData();
    for (const [name, value] of Object.entries(entry.data)) if (typeof value === "string") form.set(name, value);
    form.set("requestKey", entry.id);
    form.set("month", String(entry.data.expenseDate ?? "").slice(0, 7));
    // The form's own default would be a private purchase: here the person has to say who paid.
    if (!form.get("source")) throw new Refused("Wybierz, kto płaci.", "source");
    const input = parseExpenseForm(form);
    if (!input.ok) {
      if ("error" in input) throw new Refused("Podaj dzień zakupu.", "day");
      const [name, message] = Object.entries(input.fieldErrors)[0];
      throw new Refused(name === "expenseDate" ? "Dzień zakupu nie może być późniejszy niż dziś." : message, expenseFields[name]);
    }
    await asUser(userId, async (tx) => {
      if (!await claim(tx, userId, entry)) return;
      // Anything but "saved" throws, which also takes the key back.
      switch (await recordExpenseInTx(tx, input.expense)) {
        case "saved": return;
        case "conflict": throw new ChangedSinceSaved("expense");
        case "forbidden": throw new Refused(noAccess);
        case "payer_unavailable": throw new Refused("Ta osoba nie jest już domownikiem. Wybierz, kto płaci.", "source");
        case "insufficient_pool_balance": throw new Refused("We wspólnej puli brakuje środków na ten zakup.", "source");
        default: throw new Refused("Sprawdź kwotę, opis i datę wydatku.");
      }
    });
  },
};

function refusal(error: unknown): { error: string; field?: SaveField } | null {
  if (error instanceof Refused) return { error: error.message, field: error.field };
  if (error instanceof RowLimitError) return { error: error.message };
  if (error instanceof TaskAccessError || error instanceof CalendarEventAccessError || error instanceof PantryAccessError) return { error: noAccess };
  if (error instanceof TaskAssigneeError) return { error: "Tę osobę można przypisać tylko, gdy jest domownikiem.", field: "person" };
  if (error instanceof TaskTimeError) return { error: "Wybierz też dzień. Godzina bez dnia nie działa.", field: "day" };
  if (error instanceof TaskRepeatEndError) return { error: "Sprawdź powtarzanie zadania.", field: "repeat" };
  if (error instanceof CalendarEventInputError) return { error: error.message, field: error.field?.startsWith("repeat") ? "repeat" : undefined };
  if (error instanceof ZodError) return { error: "Łączna ilość produktu jest za duża.", field: "quantity" };
  return null;
}

/**
 * Saves the entries one by one, each in its own transaction with its key: one that cannot be saved keeps only itself
 * back, and sending all of them again saves none twice. The work is done by the modules' own services.
 */
export async function saveCaptureEntries(userId: string, entries: readonly SaveEntry[], log: (line: string) => void = console.error): Promise<SaveResult[]> {
  const results: SaveResult[] = [];
  for (const entry of entries) {
    const { id, kind } = entry;
    try {
      await savers[kind](userId, entry);
      results.push({ id, status: "saved" });
    } catch (error) {
      if (error instanceof ChangedSinceSaved) {
        results.push({ id, status: "changed", error: changed[error.savedAs] });
        continue;
      }
      const known = refusal(error);
      if (!known) log(`[dodaj] zapis (${kind}) nie powiódł się: ${errorSummary(error)}`);
      results.push({ id, status: "refused", ...(known ?? { error: "Nie udało się zapisać. Spróbuj ponownie." }) });
    }
  }
  return results;
}

export const saveEntrySchema = z.strictObject({
  id: z.uuid().transform((id) => id.toLowerCase()), kind: z.enum(["task", "event", "expense", "pantry"]), data: z.record(z.string(), z.unknown()),
});
