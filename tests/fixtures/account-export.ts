import { withAccountExport, type AccountExport } from "../../src/modules/account/export";
import { Later, Rows } from "../../src/modules/account/export-json";

type Collected<T> = T extends Rows<infer Item> ? Collected<Item>[]
  : T extends Later<infer Part> ? Collected<Part>
    : T extends Date ? T
      : T extends object ? { [Key in keyof T]: Collected<T[Key]> } : T;

async function collected(value: unknown): Promise<unknown> {
  if (value instanceof Later) return collected(await value.read());
  if (value instanceof Rows) {
    const items = [];
    for await (const item of value) items.push(await collected(item));
    return items;
  }
  if (Array.isArray(value)) return Promise.all(value.map(collected));
  if (value === null || typeof value !== "object" || value instanceof Date) return value;
  const entries: [string, unknown][] = [];
  for (const [key, item] of Object.entries(value)) entries.push([key, await collected(item)]);
  return Object.fromEntries(entries);
}

/** The whole export in memory, for a test's small household. */
export const buildAccountExport = (...[user, households]: [Parameters<typeof withAccountExport>[0], Parameters<typeof withAccountExport>[1]]) =>
  withAccountExport(user, households, collected) as Promise<Collected<AccountExport>>;
