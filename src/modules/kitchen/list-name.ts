/** Names as they stand on a list: "2 l mleka" → "mleko". Pure. */
import { itemNameKey } from "./merge";

const nominatives: Record<string, string> = {
  malin: "maliny", truskawek: "truskawki", borowek: "borówki", wisni: "wiśnie", czeresni: "czereśnie", sliwek: "śliwki", gruszek: "gruszki",
  pieczarek: "pieczarki", kajzerek: "kajzerki", rzodkiewek: "rzodkiewki", twarogu: "twaróg", kefiru: "kefir", boczku: "boczek", kurczaka: "kurczak",
  kaszy: "kasza", soli: "sól", miodu: "miód", winogron: "winogrona", pomaranczy: "pomarańcze", mandarynek: "mandarynki", kielbasy: "kiełbasa",
  mleka: "mleko", jajek: "jajka", jaj: "jajka", chleba: "chleb", masla: "masło", maki: "mąka", cukru: "cukier", ryzu: "ryż", sera: "ser",
  wody: "woda", ziemniakow: "ziemniaki", pomidorow: "pomidory", jablek: "jabłka", bananow: "banany", bulek: "bułki", cebuli: "cebula",
  smietany: "śmietana", jogurtow: "jogurty", kawy: "kawa", herbaty: "herbata", soku: "sok", miesa: "mięso", cytryn: "cytryny",
  ogorkow: "ogórki", makaronu: "makaron", oleju: "olej", szynki: "szynka", ziemniaczkow: "ziemniaki", marchewek: "marchewki", papryk: "papryki",
  fety: "feta", dyni: "dynia", szpinaku: "szpinak", czosnku: "czosnek", bulionu: "bulion", koperku: "koperek", wolowiny: "wołowina", wieprzowiny: "wieprzowina",
  fasoli: "fasola", soczewicy: "soczewica", ciecierzycy: "ciecierzyca", kapusty: "kapusta", lososia: "łosoś", jogurtu: "jogurt",
};

/**
 * The name for a list: "wodę" → "woda", "białą czekoladę" → "biała czekolada", "2 l mleka" → "mleko". Only endings that
 * cannot mean anything else, and a few common words after an amount; everything else stays as written.
 */
export function listName(name: string, counted: boolean): string {
  const [first, ...rest] = name.split(" ");
  const known = counted && rest.every((word) => /^[\d,.%]+$/.test(word)) ? nominatives[itemNameKey(first)] : undefined;
  if (known) return [known, ...rest].join(" ");
  if (!/\p{L}ę(?!\p{L})/u.test(name) || /(?:^|\s)(?:imię|się|zwierzę|cielę|prosię|jagnię)(?:\s|$)/iu.test(name)) return name;
  // "zeszyt w kratkę", "bułki z szynką": what follows a preposition is already as it should be.
  const [thing] = name.split(/\s(?=(?:w|we|na|do|dla|z|ze|od|bez|pod|po|przez)\s)/iu);
  return thing.replace(/(\p{L}{2,})ę(?!\p{L})/gu, "$1a").replace(/(\p{L}{2,})ą(?!\p{L})/gu, "$1a") + name.slice(thing.length);
}
