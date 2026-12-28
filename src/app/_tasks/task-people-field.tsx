"use client";

import { useEffect, useRef, useState } from "react";
import { StrokeIcon } from "@/app/icons";
import type { Person } from "@/app/person";
import { useHydrated } from "@/app/use-hydrated";
import { takeTurns } from "@/modules/tasks/rotation";

type Moved = { userId: string; direction: "up" | "down"; position: number };

/**
 * "Osoba" of a shared task: nobody, one person or "Na zmianę". The people taking turns are checkboxes and their order on
 * the page is the order sent, like in "Dostosuj": the first one has the turn now. Without JavaScript CSS shows them and
 * choosing works; changing the order needs JavaScript.
 */
export function TaskPeopleField({ people, assignedUserId = "", turns = [], former, optional, sent }: {
  /** Active household members. */
  people: readonly Person[];
  assignedUserId?: string;
  /** The current order of turns, starting with the person whose turn it is. */
  turns?: readonly string[];
  /** The assigned person who has left the household. */
  former?: Person;
  optional?: string;
  sent?: { assignedUserId: string; turns: readonly string[] };
}) {
  const hydrated = useHydrated();
  const [who, setWho] = useState(sent ? sent.assignedUserId : turns.length > 0 ? takeTurns : assignedUserId);
  const [rows, setRows] = useState(() => {
    const chosen = sent?.turns ?? turns;
    // Nothing chosen yet: everyone, starting with the person the task has now.
    const first = chosen.length > 0 ? chosen : [assignedUserId];
    const rank = (userId: string) => first.includes(userId) ? first.indexOf(userId) : first.length;
    return people.map((person) => ({ ...person, on: chosen.length === 0 || chosen.includes(person.userId) }))
      .sort((a, b) => rank(a.userId) - rank(b.userId));
  });
  const [moved, setMoved] = useState<Moved>();
  const listRef = useRef<HTMLOListElement>(null);

  // Keep focus on the moved person: on the same button, or on the other one at an end of the list.
  useEffect(() => {
    if (!moved) return;
    const row = listRef.current?.querySelector(`[data-person-row="${moved.userId}"]`);
    const same = row?.querySelector<HTMLButtonElement>(`[data-move="${moved.direction}"]`);
    (same && !same.disabled ? same : row?.querySelector<HTMLButtonElement>("[data-move]:not(:disabled)"))?.focus();
  }, [moved]);

  function move(index: number, direction: Moved["direction"]) {
    const target = direction === "up" ? index - 1 : index + 1;
    const next = [...rows];
    [next[index], next[target]] = [next[target], next[index]];
    setRows(next);
    setMoved({ userId: rows[index].userId, direction, position: target + 1 });
  }

  const taking = rows.filter(({ on }) => on);
  return (
    <div className="task-people task-assignee-field">
      <label>Osoba {optional && <span className="optional">{optional}</span>}
        <select name="assignedUserId" value={who} onChange={(change) => setWho(change.target.value)}>
          <option value="">Bez osoby</option>
          {people.map(({ userId, name }) => <option key={userId} value={userId}>{name}</option>)}
          {former && <option value={former.userId}>{former.name} (nie jest już domownikiem)</option>}
          {(people.length > 1 || turns.length > 0) && <option value={takeTurns}>Na zmianę</option>}
        </select>
      </label>
      <fieldset className="task-turns">
        <legend>Kto po kim</legend>
        <ol ref={listRef}>
          {rows.map(({ userId, name, on }, index) => (
            <li key={userId} data-person-row={userId}>
              <label className="cal-check">
                <input type="checkbox" name="turns" value={userId} checked={on}
                  onChange={(change) => {
                    const checked = change.target.checked;
                    setRows(rows.map((row) => row.userId === userId ? { ...row, on: checked } : row));
                  }} />
                <span>{name}
                  {hydrated && taking[0]?.userId === userId && <small> teraz</small>}
                  {hydrated && taking[1]?.userId === userId && <small> następnie</small>}
                </span>
              </label>
              {hydrated && (["up", "down"] as const).map((direction) => (
                <button key={direction} type="button" className="quiet task-icon-button" data-move={direction}
                  disabled={index === (direction === "up" ? 0 : rows.length - 1)}
                  aria-label={`${name}: ${direction === "up" ? "wcześniej" : "później"}`} onClick={() => move(index, direction)}>
                  <StrokeIcon size={18}><path d={direction === "up" ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"} /></StrokeIcon>
                </button>
              ))}
            </li>
          ))}
        </ol>
        <p className="cal-hint">Ukończenie przekazuje zadanie następnej osobie, niezależnie od tego, kto je zrobił.</p>
        <p className="cal-hint task-turns-repeat">To działa w zadaniu, które się powtarza. Wybierz rodzaj niżej, w „Powtarzanie”.</p>
        <p className="sr-only" aria-live="polite">
          {moved && `${rows.find(({ userId }) => userId === moved.userId)?.name}: pozycja ${moved.position} z ${rows.length}.`}
        </p>
      </fieldset>
    </div>
  );
}
