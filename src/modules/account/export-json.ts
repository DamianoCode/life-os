/**
 * A list of the export read from the database in parts while the file is written, so a large household never sits in
 * memory whole. Can be read once, and only inside the transaction that made it.
 */
export class Rows<T> {
  constructor(private readonly read: () => AsyncIterable<T>) {}

  [Symbol.asyncIterator]() {
    return this.read()[Symbol.asyncIterator]();
  }
}

/** A part of the export read whole, but only when its turn comes, and forgotten once written. */
export class Later<T> {
  constructor(readonly read: () => PromiseLike<T>) {}
}

/** Rows for `keys` in their order, `size` keys at a time. The keys alone are small enough to hold. */
export function inParts<Key, T>(keys: readonly Key[], size: number, read: (part: Key[]) => Promise<T[]>): Rows<T> {
  return new Rows(async function* () {
    for (let start = 0; start < keys.length; start += size) yield* await read(keys.slice(start, start + size));
  });
}

const step = "  ";

/** A list this long is written item by item, not as one long text. */
const longList = 500;

function inPieces(value: unknown): boolean {
  if (value instanceof Rows || value instanceof Later || (Array.isArray(value) && value.length > longList)) return true;
  if (value === null || typeof value !== "object" || value instanceof Date) return false;
  return Object.values(value).some(inPieces);
}

/** The text of `JSON.stringify(value, null, 2)` in pieces, with every `Rows` as an array and every `Later` as what it reads. */
export async function* jsonPieces(value: unknown, indent = ""): AsyncGenerator<string> {
  const inner = indent + step;
  if (value instanceof Later) {
    yield* jsonPieces(await value.read(), indent);
  } else if (value instanceof Rows) {
    let empty = true;
    for await (const item of value) {
      yield `${empty ? "[" : ","}\n${inner}`;
      yield* jsonPieces(item, inner);
      empty = false;
    }
    yield empty ? "[]" : `\n${indent}]`;
  } else if (!inPieces(value)) {
    // JSON escapes line breaks in texts, so each one here is only layout.
    yield JSON.stringify(value, null, step).replaceAll("\n", `\n${indent}`);
  } else {
    const list = Array.isArray(value);
    let first = true;
    for (const [key, item] of Object.entries(value as object)) {
      if (item === undefined) continue;
      yield `${first ? (list ? "[" : "{") : ","}\n${inner}${list ? "" : `${JSON.stringify(key)}: `}`;
      yield* jsonPieces(item, inner);
      first = false;
    }
    yield `\n${indent}${list ? "]" : "}"}`;
  }
}
