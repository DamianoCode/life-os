/** The size of one package in the pantry: read from typed text, and remembered for the next time. Pure. */
import type { PackageColumns, PackageSize } from "../kitchen/amounts";
import { packageOf } from "../kitchen/amounts";
import { unitOf } from "../kitchen/ingredients";
import { matchKey } from "../kitchen/match-key";
import { tidy } from "../kitchen/merge";
import { packageUnits, type PackageUnit } from "./vocabulary";

export const noPackage: PackageColumns = { packageQuantity: null, packageUnit: null };

/** 0,5 kg and 500 g are the same package. */
export function samePackage(a: PackageColumns, b: PackageColumns): boolean {
  const key = (columns: PackageColumns) => {
    const size = packageOf(columns);
    if (!size) return "";
    const large = size.unit === "kg" || size.unit === "l";
    return `${large ? tidy(size.quantity * 1000) : size.quantity} ${size.unit === "kg" ? "g" : size.unit === "l" ? "ml" : size.unit}`;
  };
  return key(a) === key(b);
}

const isPackageUnit = (unit: string): unit is PackageUnit => (packageUnits as readonly string[]).includes(unit);

const number = String.raw`\d+(?:[.,]\d+)?`;
const start = String.raw`(?<![\p{L}\d.,/-])`;
/** "2 x 1 l", "2x1l": how many, and what each holds. */
const times = new RegExp(String.raw`${start}(${number}) ?[x×*] ?(${number}) ?(\p{L}+\.?)(?![\p{L}\d])`, "iu");
/** "(2 opak.) po 500 g". */
const each = new RegExp(String.raw`${start}po (${number}) ?(\p{L}+\.?)(?![\p{L}\d])`, "iu");

/**
 * Takes the package size out of one line: "ryż 2 opak. po 500 g" → "ryż 2 opak." and 500 g, "mleko 2x1l" → "mleko 2 opak."
 * and 1 l. `null` when the line has none, or its unit is not something a package holds ("deska 20 x 30 cm").
 */
export function readPackage(line: string): { line: string; size: PackageSize } | null {
  const text = line.normalize("NFC").replace(/\s+/g, " ").trim();
  const found = times.exec(text) ?? each.exec(text);
  if (!found) return null;
  const [amount, word] = found.slice(-2);
  const unit = unitOf(word);
  if (!unit || !isPackageUnit(unit.unit)) return null;
  const count = found.length === 4 ? `${found[1]} opak.` : "";
  return {
    line: `${text.slice(0, found.index)}${count}${text.slice(found.index + found[0].length)}`.replace(/\s+/g, " ").trim(),
    size: { quantity: tidy(Number(amount.replace(",", ".")) * unit.factor), unit: unit.unit },
  };
}

/** The size each product had last, by `matchKey`: what to suggest for a package without one. */
export function lastPackages(rows: readonly (PackageColumns & { name: string; updatedAt: Date })[]): Map<string, PackageSize> {
  const last = new Map<string, { size: PackageSize; at: Date }>();
  for (const row of rows) {
    const size = packageOf(row);
    if (!size) continue;
    const key = matchKey(row.name);
    const known = last.get(key);
    if (!known || row.updatedAt > known.at) last.set(key, { size, at: row.updatedAt });
  }
  return new Map([...last].map(([key, { size }]) => [key, size]));
}
