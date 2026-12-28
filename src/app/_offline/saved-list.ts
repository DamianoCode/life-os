import type { ShoppingRowData } from "../_shopping/shopping-row";

/**
 * The last opened shopping list, kept on the device for opening it without a connection. One list only, of one account
 * and household; the account's next page of any other owner removes it (`OfflineSetup`), and so does signing out.
 *
 * In the Cache API, not `localStorage`: the service worker (`public/sw.js`, the same two names) has to know whether
 * there is one. No Cache API (plain HTTP) means no worker either.
 */
export const savedListCache = "life-os-lista";
export const savedListAddress = "/zakupy/zapisana-lista";

export type SavedList = {
  version: 1;
  userId: string;
  householdId: string;
  householdName: string;
  /** When the server read it (ISO). */
  readAt: string;
  /** Without the expenses' titles and amounts: they belong to the budget. */
  items: ShoppingRowData[];
};

const clockStepMs = 60_000;

const storage = () => typeof caches === "undefined" ? null : caches;

/** One at a time, in the order asked. A blocked or full storage only means nothing is saved. */
let queue: Promise<unknown> = Promise.resolve();
function inOrder<T>(task: () => Promise<T>): Promise<T | null> {
  const result = queue.then(task).catch(() => null);
  queue = result;
  return result;
}

async function read(): Promise<SavedList | null> {
  const value = await (await (await storage()?.open(savedListCache))?.match(savedListAddress))?.json() as Partial<SavedList> | undefined;
  return value?.version === 1 && typeof value.userId === "string" && typeof value.householdId === "string"
    && typeof value.readAt === "string" && Array.isArray(value.items) ? value as SavedList : null;
}

/** The entry, not the whole cache: WebKit then loses what is saved into a new one of the same name when the tab closes. */
const remove = async () => { await (await storage()?.open(savedListCache))?.delete(savedListAddress); };

export const readSavedList = () => inOrder(read);
export const forgetSavedList = () => inOrder(remove);

/** Removes the list unless it belongs to this account and, when given, to one of its households. */
export const keepSavedListOf = (userId: string, householdIds?: readonly string[]) => inOrder(async () => {
  const saved = await read();
  if (!saved || saved.userId !== userId || (householdIds && !householdIds.includes(saved.householdId))) await remove();
});

export const saveList = (list: Omit<SavedList, "version">) => inOrder(async () => {
  const saved = await read();
  // Going back may show a page read before the list saved since. A smaller step back is only the database's clock corrected.
  if (saved && saved.userId === list.userId && saved.householdId === list.householdId
    && Date.parse(saved.readAt) - Date.parse(list.readAt) > clockStepMs) return;
  const body: SavedList = { ...list, version: 1, items: list.items.map((item) => ({ ...item, expense: null })) };
  await (await storage()?.open(savedListCache))?.put(savedListAddress, Response.json(body));
});
