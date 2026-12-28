/**
 * "Na zmianę": whose turn it is in a repeating shared task. Pure. The saved order never loses anyone; a person who left the
 * household is only passed over, so the turn goes to whoever comes after them (and to them again if they come back).
 */
export type TurnPerson = { userId: string; name: string; active: boolean };

/** The active people in order, starting with the one whose turn it is; empty when nobody is left (or there are no turns). */
export function turnsFrom<P extends Pick<TurnPerson, "userId" | "active">>(queue: readonly P[], assignedUserId: string | null): P[] {
  const start = Math.max(0, queue.findIndex(({ userId }) => userId === assignedUserId));
  return [...queue.slice(start), ...queue.slice(0, start)].filter(({ active }) => active);
}

/** Who gets the next occurrence: the one after the person whose turn it was, whoever completed it. */
export function nextTurn(queue: readonly Pick<TurnPerson, "userId" | "active">[], assignedUserId: string | null): string | null {
  const turns = turnsFrom(queue, assignedUserId);
  return (turns[1] ?? turns[0])?.userId ?? null;
}

/** The value of "Na zmianę" in the "Osoba" field; never a user id. */
export const takeTurns = "*";

/** Who a task belongs to in one string (a person, nobody or the order of turns): the form sends the one it was opened with. */
export const whoToken = (turns: readonly string[], assignedUserId: string | null) =>
  turns.length > 0 ? `${takeTurns}${turns.join(",")}` : assignedUserId ?? "";
