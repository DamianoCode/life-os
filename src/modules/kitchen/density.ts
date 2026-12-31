/**
 * Grams in one millilitre of common products, for turning a glass of flour into grams. Rounded kitchen averages: whatever
 * comes out of here is an approximation and is shown as one ("ok."). Only the products listed, by their whole name:
 * "mleko w proszku" is not "mleko", and a wrong weight is worse than none. Pure.
 */
import { matchKey } from "./match-key";

const densities: readonly [number, readonly string[]][] = [
  [0.4, ["płatki owsiane"]],
  [0.45, ["kakao"]],
  [0.55, ["bułka tarta"]],
  [0.6, ["cukier puder", "mąka żytnia", "mąka orkiszowa"]],
  [0.65, ["mąka", "mąka pszenna", "mąka tortowa", "mąka ziemniaczana"]],
  [0.7, ["kasza manna"]],
  [0.8, ["kasza gryczana", "kasza jaglana", "kasza jęczmienna"]],
  [0.85, ["ryż", "ryż biały", "ryż basmati", "ryż jaśminowy"]],
  [0.9, ["cukier", "cukier biały", "cukier trzcinowy"]],
  [0.92, ["olej", "olej rzepakowy", "olej słonecznikowy", "oliwa", "oliwa z oliwek"]],
  [0.95, ["masło"]],
  [1, ["woda", "śmietana", "śmietanka", "ocet"]],
  [1.03, ["mleko", "jogurt", "jogurt naturalny", "kefir", "maślanka"]],
  [1.2, ["sól"]],
  [1.4, ["miód"]],
];

const byProduct = new Map(densities.flatMap(([density, names]) => names.map((name) => [matchKey(name), density] as const)));
/** "mąka pszenna typ 450", "mleko 3,2%": the number does not change what a millilitre weighs. */
const grade = /\s+(?:typ\s*)?\d+(?:[.,]\d+)?\s*%?$/iu;

export const densityOf = (name: string): number | null => byProduct.get(matchKey(name.trim().replace(grade, ""))) ?? null;
