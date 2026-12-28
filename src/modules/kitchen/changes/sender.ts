import { changesPerRequest, shoppingChangesPath, type AddedRow, type ChangedItem, type ChangesRequest, type ChangesResponse } from "./protocol";
import { changeName, toSentChange, type ChangeNotice, type ChangeQueue, type ConfirmedItem, type QueuedChange } from "./queue";

/**
 * Why the queue is not empty:
 * - `offline`: no answer. `server`: 5xx, 408 or 429. Both are tried again with a growing pause.
 * - `signed_out`: the session expired. `other_account`: this browser is signed in to someone else now. The queue waits for
 *   its owner.
 * - `refused`: the server does not accept the request at all. Kept, but not repeated on a timer.
 */
export type SendTrouble = "offline" | "server" | "signed_out" | "other_account" | "refused";

export type SyncState = {
  changes: readonly QueuedChange[];
  notices: readonly ChangeNotice[];
  confirmed: ReadonlyMap<string, ConfirmedItem>;
  trouble: SendTrouble | null;
  /** Counts the times a queue the person had been told about was emptied: "Zapisano". */
  recovered: number;
};

export const emptySyncState: SyncState = { changes: [], notices: [], confirmed: new Map(), trouble: null, recovered: 0 };

export const requestTimeoutMs = 15_000;
/** Pauses between tries; the last one repeats. Any sign of a connection tries at once. */
export const retryDelaysMs = [2_000, 5_000, 10_000, 20_000, 40_000, 60_000] as const;
/**
 * After this long a confirmed row gives way to the page's data, whatever its version says: longer than a page read before
 * the save takes to load on a weak connection.
 */
export const confirmedMaxMs = 30_000;

export type SenderDependencies = {
  queue: ChangeQueue;
  userId: string;
  householdId: string;
  fetch: (path: string, init: RequestInit) => Promise<Response>;
  /** `navigator.onLine`. Only its `false` is believed, and only as "this request will not leave the device". */
  online: () => boolean;
  /** Runs `task` while no other tab runs one for the same queue (Web Locks). */
  exclusive: (task: () => Promise<void>) => Promise<void>;
  setTimer: (task: () => void, ms: number) => unknown;
  clearTimer: (timer: unknown) => void;
  now?: () => number;
  /** The server's list changed (or this tab's data proved old): read the page again. */
  onSaved?: () => void;
};

type Answer =
  | { kind: "results"; response: Extract<ChangesResponse, { ok: true }> }
  | { kind: "no_access" }
  | { kind: "trouble"; trouble: SendTrouble; saved: "no" | "maybe" };

export type ShoppingSync = ReturnType<typeof createShoppingSync>;

/** The queue of one account and household on this device, and its way to the server. One per open list. */
export function createShoppingSync(dependencies: SenderDependencies) {
  const { queue, userId, householdId, exclusive, setTimer, clearTimer, now = Date.now } = dependencies;
  let state = emptySyncState;
  const listeners = new Set<() => void>();
  let running: Promise<void> | null = null;
  let again = false;
  let failures = 0;
  let timer: unknown = null;
  let stopped = false;
  // The person saw (or left behind) a waiting queue, so its end is worth a word. An ordinary quick tick is not.
  let announced = false;

  function publish(change: Partial<SyncState> = {}) {
    state = { ...state, ...change, changes: queue.list(), notices: queue.notices(), confirmed: queue.confirmed() };
    for (const listener of listeners) listener();
  }

  async function post(batch: readonly QueuedChange[]): Promise<Answer> {
    const body: ChangesRequest = { householdId, userId, changes: batch.map(toSentChange) };
    const leaves = dependencies.online();
    // Written before the request: closing the tab while it is on its way must not make a later try look like the first.
    if (leaves) queue.markAttempted(batch);
    const saved = leaves ? "maybe" : "no";
    // `AbortSignal.timeout` is missing on older iPhones.
    const timeout = new AbortController();
    const giveUp = setTimer(() => timeout.abort(), requestTimeoutMs);
    let response: Response;
    let answer: ChangesResponse | null;
    try {
      response = await dependencies.fetch(shoppingChangesPath, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
        // Lets a request on its way finish after the tab is closed.
        keepalive: true, cache: "no-store", redirect: "error", signal: timeout.signal,
      });
      answer = await response.json().catch(() => null) as ChangesResponse | null;
    } catch {
      return { kind: "trouble", trouble: "offline", saved };
    } finally {
      clearTimer(giveUp);
    }
    const { status } = response;
    if (status >= 500 || status === 408) return { kind: "trouble", trouble: "server", saved: "maybe" };
    if (status === 429) return { kind: "trouble", trouble: "server", saved: "no" };
    if (status === 401) return { kind: "trouble", trouble: "signed_out", saved: "no" };
    if (response.ok) {
      // Not our server's answer, e.g. a shop's Wi-Fi sign-in page.
      if (!answer?.ok || !Array.isArray(answer.results)) return { kind: "trouble", trouble: "offline", saved: "maybe" };
      return { kind: "results", response: answer };
    }
    const code = answer && !answer.ok ? answer.code : undefined;
    if (code === "no_access") return { kind: "no_access" };
    return { kind: "trouble", trouble: code === "other_account" ? "other_account" : "refused", saved: "no" };
  }

  /** Whether the batch moved the queue on; `false` stops this run. */
  function take(batch: readonly QueuedChange[], answer: Answer): boolean {
    if (answer.kind === "trouble") {
      if (answer.saved === "no") queue.unmarkAttempted(batch);
      failures += 1;
      announced = true;
      publish({ trouble: answer.trouble });
      return false;
    }
    failures = 0;
    if (answer.kind === "no_access") {
      queue.addNotices(batch.filter(queue.isCurrent).map((change) => ({ id: change.id, name: changeName(change), reason: "no_access" })));
      for (const change of batch) queue.settle(change);
      publish({ trouble: null });
      return true;
    }
    const results = new Map(answer.response.results.map((result) => [result.id, result]));
    const notices: ChangeNotice[] = [];
    const added: { id: string; row: AddedRow; item: ChangedItem }[] = [];
    let answered = 0;
    for (const change of batch) {
      const result = results.get(change.id);
      if (!result) continue;
      answered += 1;
      // A choice the person has already replaced: the newer one gets its own answer.
      if (result.status !== "saved" && queue.isCurrent(change)) {
        notices.push(result.status === "invalid" ? { id: change.id, name: changeName(change), reason: "invalid" }
          : { id: change.id, name: changeName(change), reason: result.reason, ...(result.name ? { now: result.name } : {}) });
      }
      const item = result.status === "invalid" ? undefined : result.item;
      // Before the change leaves the queue: at every moment one of the two holds the choice.
      if (item && change.kind === "check") {
        queue.confirm(result.status === "saved" && result.itemId ? result.itemId : change.itemId, item);
      } else if (item && result.status === "saved" && result.row && queue.isCurrent(change)) {
        queue.confirm(result.row.id, item, result.row);
        added.push({ id: change.id, row: result.row, item });
      }
      queue.settle(change, item);
    }
    // After the whole batch: a tick sent along with its addition has got its own answer by now.
    for (const { id, row, item } of added) queue.renameItem(id, { id: row.id, checked: item.checked, updatedAt: item.updatedAt });
    queue.addNotices(notices);
    // An answer about none of them would be asked for again and again.
    if (answered === 0) announced = true;
    publish({ trouble: answered === 0 ? "refused" : null });
    return answered > 0;
  }

  async function run() {
    let saved = false;
    await exclusive(async () => {
      for (;;) {
        // Read again each time: another tab may have sent it while this one waited for the lock.
        const batch = queue.list().slice(0, changesPerRequest);
        if (batch.length === 0 || stopped) break;
        const moved = take(batch, await post(batch));
        saved ||= moved;
        if (!moved) break;
      }
    });
    if (queue.list().length === 0) {
      const recovered = state.recovered + (announced ? 1 : 0);
      announced = false;
      failures = 0;
      publish({ trouble: null, recovered });
    }
    if (saved && !stopped) dependencies.onSaved?.();
  }

  function schedule() {
    if (timer !== null) clearTimer(timer);
    timer = null;
    if (stopped || queue.list().length === 0) return;
    if (state.trouble !== "offline" && state.trouble !== "server") return;
    timer = setTimer(() => {
      timer = null;
      void flush();
    }, retryDelaysMs[Math.min(failures, retryDelaysMs.length) - 1] ?? retryDelaysMs[0]);
  }

  /** Sends what waits, now. `true` when nothing is left. Calls during a run join it, and it looks once more at the end. */
  async function flush(): Promise<boolean> {
    if (queue.list().length === 0 && !running) {
      if (state.trouble !== null || state.changes.length > 0) publish({ trouble: null });
      return true;
    }
    if (running) {
      again = true;
    } else {
      running = (async () => {
        do {
          again = false;
          await run();
          // A choice made during a failed run waits for the timer like the rest.
        } while (again && state.trouble === null && queue.list().length > 0 && !stopped);
      })().finally(() => {
        running = null;
        schedule();
      });
    }
    await running;
    return queue.list().length === 0;
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    flush,

    /**
     * The list is on screen: show what an earlier visit left and send it. `fromServer`: the page's data has just been read
     * by the server, so it is worth reading again when a save may be newer. A list opened from the device is there because
     * the server did not answer: asking at once would only take it away from the person again.
     */
    start({ fromServer = true }: { fromServer?: boolean } = {}) {
      stopped = false;
      announced = queue.list().length > 0;
      publish();
      // Saved a moment ago, perhaps after this page was read.
      if (fromServer && [...state.confirmed.values()].some(({ at }) => now() - at < confirmedMaxMs)) dependencies.onSaved?.();
      return flush();
    },
    stop() {
      stopped = true;
      if (timer !== null) clearTimer(timer);
      timer = null;
    },

    check(...choice: Parameters<ChangeQueue["check"]>) {
      queue.check(...choice);
      publish();
      return flush();
    },

    add(...items: Parameters<ChangeQueue["add"]>) {
      queue.add(...items);
      publish();
      return flush();
    },

    removeAdded(id: string) {
      queue.removeAdded(id);
      publish();
      return flush();
    },

    /** Another tab changed the storage. When it sent something, the list here is old. */
    storageChanged(key: string | null) {
      if (!queue.owns(key)) return;
      const before = state.changes.length;
      publish();
      if (state.changes.length < before) dependencies.onSaved?.();
      if (state.changes.length === 0 && state.trouble !== null) publish({ trouble: null });
    },

    dismissNotices() {
      queue.clearNotices();
      publish();
    },

    /**
     * New data from the server: a confirmed row stays only over older data. `readAt`: when it was read, by the clock of
     * the versions, so a row missing from later data is known to be gone and not just new.
     */
    dataArrived(versions: ReadonlyMap<string, string>, readAt = "") {
      const old = [...queue.confirmed()].filter(([id, { item, at }]) =>
        (versions.get(id) ?? readAt) >= item.updatedAt || now() - at >= confirmedMaxMs);
      for (const [id] of old) queue.forgetConfirmed(id);
      if (old.length > 0) publish();
    },
  };
}
