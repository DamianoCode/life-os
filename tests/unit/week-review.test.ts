import { describe, expect, it } from "vitest";
import type { CalendarItem } from "../../src/modules/calendar/types";
import { parseIngredientList } from "../../src/modules/kitchen/ingredients";
import type { MatchPantryBatch } from "../../src/modules/kitchen/pantry-match";
import { dayLoad } from "../../src/modules/week-review/load";
import { proposeMeals, type PlannedDish, type ProposableRecipe, type ProposalInput, type Rejection } from "../../src/modules/week-review/meals";
import { nextStep, resumeStep, stepsFor, type ReviewFacts } from "../../src/modules/week-review/steps";
import { daysOf, invitedWeek, mondayOf, remindedWeek, reviewableWeeks, suggestedWeek } from "../../src/modules/week-review/week";

const monday = "2026-12-28";
const days = daysOf(monday);
const [mon, tue, wed, thu, fri, sat, sun] = days;

describe("which week", () => {
  it("is the next one at the weekend, this one until Wednesday and the person's choice after that", () => {
    expect(suggestedWeek("2026-12-26")).toBe(monday);
    expect(suggestedWeek("2026-12-27")).toBe(monday);
    for (const day of [mon, tue, wed]) expect(suggestedWeek(day)).toBe(monday);
    for (const day of [thu, fri]) expect(suggestedWeek(day)).toBeNull();
    expect(suggestedWeek(sat)).toBe("2027-01-04");
    expect(reviewableWeeks(thu)).toEqual([monday, "2027-01-04"]);
    expect(mondayOf(sun)).toBe(monday);
  });

  it("invites to the same week from Saturday to Monday and not in between", () => {
    expect(["2026-12-25", "2026-12-26", "2026-12-27", mon, tue].map(invitedWeek)).toEqual([null, monday, monday, monday, null]);
  });

  it("reminds on a Thursday or a Friday of the week ahead", () => {
    expect([mon, wed, thu, fri, sun].map(remindedWeek)).toEqual([monday, monday, "2027-01-04", "2027-01-04", "2027-01-04"]);
  });
});

describe("steps", () => {
  const everything: ReviewFacts = { household: true, past: true, meals: true, shopping: true };

  it("leaves out what a new home has nothing for", () => {
    expect(stepsFor(everything)).toEqual(["miniony", "tydzien", "jadlospis", "zakupy", "podsumowanie"]);
    expect(stepsFor({ household: true, past: false, meals: false, shopping: false })).toEqual(["tydzien", "podsumowanie"]);
    expect(stepsFor({ ...everything, household: false })).toEqual(["miniony", "tydzien", "podsumowanie"]);
  });

  it("keeps a step that is open or gone through, but never one that needs a household", () => {
    const empty = { household: true, past: false, meals: false, shopping: false };
    expect(stepsFor(empty, [], "miniony")).toContain("miniony");
    expect(stepsFor(empty, ["jadlospis"])).toContain("jadlospis");
    expect(stepsFor({ ...empty, household: false }, ["zakupy"], "jadlospis")).toEqual(["tydzien", "podsumowanie"]);
  });

  it("goes on at the first step nobody has gone through", () => {
    const steps = stepsFor(everything);
    expect(resumeStep(steps, [], false)).toBe("miniony");
    expect(resumeStep(steps, ["miniony", "jadlospis"], false)).toBe("tydzien");
    expect(resumeStep(steps, ["miniony", "tydzien", "jadlospis", "zakupy"], false)).toBe("podsumowanie");
    expect(resumeStep(steps, ["miniony"], true)).toBe("podsumowanie");
    expect(nextStep(steps, "zakupy")).toBe("podsumowanie");
  });
});

describe("a day's load", () => {
  const event = (time: string | null, endTime: string | null = null): CalendarItem => ({
    kind: "event", id: `${time}`, date: mon, time, endTime, title: "Wydarzenie", href: "", private: false, location: null, occurrence: null,
  });
  const task = (done = false): CalendarItem => ({
    kind: "task", id: "t", date: mon, time: null, title: "Zadanie", href: "", private: false, done, shared: true, assigneeName: null, repeats: false, forecast: false,
  });

  it("counts events and open tasks", () => {
    expect(dayLoad([event(null), task(), task(true)])).toEqual({ count: 2, full: false, busyEvening: false });
    expect(dayLoad([event("10:00"), task(), task(), task(), task()]).full).toBe(true);
  });

  it("sees a busy evening in an event that reaches into it", () => {
    expect(dayLoad([event("18:00")]).busyEvening).toBe(true);
    expect(dayLoad([event("16:00", "17:30")]).busyEvening).toBe(true);
    expect(dayLoad([event("20:00", "01:00")]).busyEvening).toBe(true);
    for (const quiet of [event("09:00", "17:00"), event("16:30"), event("22:00"), event(null)]) expect(dayLoad([quiet]).busyEvening).toBe(false);
  });
});

/** An invented home: 30 recipes in the words people write them in, and a pantry. */
const book: [title: string, minutes: number | null, ingredients: string][] = [
  ["Makaron ze szpinakiem", 25, "250 g makaronu\n200 g szpinaku\n2 ząbki czosnku\n100 g fety"],
  ["Naleśniki ze szpinakiem", 45, "2 jajka\n200 g szpinaku\n300 ml mleka\n200 g mąki"],
  ["Zupa pomidorowa", 40, "1 l bulionu\n500 g pomidorów\n100 g makaronu"],
  ["Rosół", 180, "1 kg kurczaka\n3 marchewki\n1 pietruszka\n100 g makaronu"],
  ["Kurczak w curry", 35, "500 g kurczaka\n400 ml mleka kokosowego\n200 g ryżu\n1 papryka"],
  ["Kurczak pieczony", 90, "1 kg kurczaka\n1 kg ziemniaków"],
  ["Jajecznica", 10, "4 jajka\n1 cebula"],
  ["Omlet z serem", 15, "3 jajka\n50 g sera"],
  ["Placki ziemniaczane", 50, "1 kg ziemniaków\n1 cebula\n1 jajko"],
  ["Gulasz wołowy", 120, "500 g wołowiny\n2 cebule\n1 papryka"],
  ["Spaghetti bolognese", 60, "250 g makaronu\n400 g mięsa mielonego\n500 g pomidorów"],
  ["Risotto z grzybami", 45, "300 g ryżu\n200 g pieczarek\n1 cebula"],
  ["Łosoś z piekarnika", 30, "400 g łososia\n1 cytryna\n500 g ziemniaków"],
  ["Sałatka grecka", 15, "1 ogórek\n2 pomidory\n150 g fety"],
  ["Tosty z serem", 10, "4 kromki chleba\n100 g sera"],
  ["Zupa krem z dyni", 50, "1 dynia\n1 cebula\n200 ml śmietany"],
  ["Leczo", 40, "2 papryki\n1 cukinia\n3 pomidory\n1 cebula"],
  ["Pierogi z kapustą", 120, "500 g mąki\n400 g kapusty\n200 g pieczarek"],
  ["Kopytka", 70, "1 kg ziemniaków\n200 g mąki\n1 jajko"],
  ["Barszcz czerwony", 90, "1 kg buraków\n1 marchewka\n1 l bulionu"],
  ["Fasolka po bretońsku", 100, "500 g fasoli\n200 g kiełbasy\n1 cebula"],
  ["Tortilla z kurczakiem", 25, "4 tortille\n300 g kurczaka\n1 papryka\n1 ogórek"],
  ["Pizza domowa", 80, "400 g mąki\n200 g sera\n300 g pomidorów"],
  ["Ryba po grecku", 60, "500 g dorsza\n3 marchewki\n1 pietruszka"],
  ["Kasza z warzywami", 30, "200 g kaszy\n1 cukinia\n1 papryka"],
  ["Szakszuka", 25, "4 jajka\n4 pomidory\n1 papryka"],
  ["Makaron z tuńczykiem", 20, "250 g makaronu\n1 puszka tuńczyka"],
  ["Hummus z warzywami", null, "1 puszka ciecierzycy\n1 ogórek"],
  ["Owsianka", 10, "50 g płatków owsianych\n200 ml mleka"],
  ["Szarlotka", 90, "1 kg jabłek\n300 g mąki\n200 g masła"],
];
const recipes: ProposableRecipe[] = book.map(([title, prepMinutes, list], index) => ({
  id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`, title, prepMinutes, servings: 4,
  ingredients: parseIngredientList(list).map(({ name, quantity, unit }, position) => ({ id: `${index}-${position}`, name, quantity, unit, shoppingName: null, usuallyAtHome: false })),
}));
const idOf = (title: string) => recipes.find((recipe) => recipe.title === title)!.id;
const batch = (name: string, expiresOn: string | null = null, quantity = 5, unit: MatchPantryBatch["unit"] = null): MatchPantryBatch =>
  ({ name, quantity, unit, packageQuantity: null, packageUnit: null, expiresOn });
const pantry = [
  batch("szpinak", wed, 300, "g"), batch("makaron", null, 1, "kg"), batch("feta", null, 200, "g"), batch("czosnek"), batch("jajka", "2027-01-20", 10),
  batch("ser żółty", null, 300, "g"), batch("ser", null, 300, "g"), batch("cebula"), batch("ziemniaki", null, 2, "kg"), batch("mąka", null, 1, "kg"),
  batch("papryka", fri), batch("pomidory"),
];
const breakfastOnly = [{ recipeId: idOf("Owsianka"), slot: "sniadanie" as const, lastDay: "2026-11-02" }, { recipeId: idOf("Szarlotka"), slot: "przekaska" as const, lastDay: "2026-11-08" }];
const propose = (input: Partial<ProposalInput<ProposableRecipe>> = {}) =>
  proposeMeals({ days, monday, recipes, pantry, planned: [], uses: breakfastOnly, ...input });
type Result = ReturnType<typeof propose>;
const at = (result: Result, day: string, slot = "obiad") => result.find((item) => item.day === day && item.slot === slot);
const table = (result: Result) => new Map(result.map(({ day, slot, recipe }) => [`${day}:${slot}`, recipe.title]));
const reject = (result: Result, day: string, slot: "obiad" | "kolacja", minute: number, closed = false): Rejection =>
  ({ day, slot, recipeId: at(result, day, slot)!.recipe.id, closed, at: new Date(Date.UTC(2026, 11, 27, 18, minute)) });

describe("proposed dishes", () => {
  it("fills every lunch and dinner, each recipe once, with a reason", () => {
    const result = propose();
    expect(result).toHaveLength(14);
    expect(new Set(result.map(({ recipe }) => recipe.id)).size).toBe(14);
    expect(result.every(({ reasons }) => reasons.length > 0)).toBe(true);
    expect(propose()).toEqual(result);
  });

  it("uses up what goes off first, before its date, once", () => {
    const result = propose();
    const using = (name: string) => result.filter(({ reasons }) => reasons.some((reason) => reason.kind === "expiring" && reason.products.some((product) => product.name === name)));
    const [spinach, ...others] = using("szpinak");
    expect(others).toEqual([]);
    expect(spinach.recipe.title).toBe("Makaron ze szpinakiem");
    expect(spinach.day <= wed).toBe(true);
    expect(spinach.reasons[0]).toEqual({ kind: "expiring", products: [{ name: "szpinak", until: wed }] });
    expect(using("papryka")).toHaveLength(1);
    expect(using("papryka")[0].day <= fri).toBe(true);
  });

  it("does not promise to use up what will have gone off by then or keeps long enough", () => {
    const result = propose({ pantry: [batch("szpinak", "2026-12-27"), batch("jajka", "2027-01-20")] });
    expect(result.flatMap(({ reasons }) => reasons).filter(({ kind }) => kind === "expiring")).toEqual([]);
  });

  it("then takes what the most is at home for", () => {
    const share = ({ reasons }: Result[number]) => reasons.flatMap((reason) => reason.kind === "stock" ? [reason.available / reason.needed] : []);
    const lunches = propose({ pantry: pantry.map((item) => ({ ...item, expiresOn: null })) }).filter(({ slot }) => slot === "obiad").flatMap(share);
    expect(lunches[0]).toBe(1);
    expect(lunches).toEqual([...lunches].sort((a, b) => b - a));
  });

  it("repeats nothing from the last two weeks, also under the same name without a recipe", () => {
    const planned: PlannedDish[] = [
      { day: "2026-12-20", slot: "obiad", recipeId: idOf("Makaron ze szpinakiem"), title: "Makaron ze szpinakiem" },
      { day: "2026-12-15", slot: "kolacja", recipeId: null, title: "jajecznica" },
      { day: tue, slot: "sniadanie", recipeId: idOf("Omlet z serem"), title: "Omlet z serem" },
    ];
    const titles = propose({ planned }).map(({ recipe }) => recipe.title);
    for (const title of ["Makaron ze szpinakiem", "Jajecznica", "Omlet z serem"]) expect(titles).not.toContain(title);
    // The spinach goes to the other recipe that uses it.
    expect(titles).toContain("Naleśniki ze szpinakiem");
  });

  it("does not propose what has only been a breakfast or a snack", () => {
    const titles = propose().map(({ recipe }) => recipe.title);
    expect(titles).not.toContain("Owsianka");
    expect(titles).not.toContain("Szarlotka");
  });

  it("puts only quick dishes on busy evenings and says so", () => {
    const busyEvenings = new Set([tue, thu]);
    const result = propose({ busyEvenings });
    const busy = result.filter(({ day }) => busyEvenings.has(day));
    expect(busy).toHaveLength(4);
    for (const { recipe, reasons } of busy) {
      expect(recipe.prepMinutes).toBeLessThanOrEqual(30);
      expect(reasons.at(-1)).toEqual({ kind: "quick", minutes: recipe.prepMinutes });
    }
    const slow = recipes.filter(({ prepMinutes }) => prepMinutes !== null && prepMinutes > 30);
    expect(propose({ busyEvenings: new Set(days), recipes: slow })).toEqual([]);
  });

  it("never touches a planned meal, and counts what it uses up", () => {
    const planned: PlannedDish[] = [
      { day: mon, slot: "obiad", recipeId: idOf("Naleśniki ze szpinakiem"), title: "Naleśniki ze szpinakiem" },
      { day: wed, slot: "kolacja", recipeId: null, title: "Pizza na mieście" },
    ];
    const result = propose({ planned });
    expect(result).toHaveLength(12);
    expect(at(result, mon)).toBeUndefined();
    expect(at(result, wed, "kolacja")).toBeUndefined();
    expect(result.flatMap(({ reasons }) => reasons.flatMap((reason) => reason.kind === "expiring" ? reason.products.map(({ name }) => name) : []))).not.toContain("szpinak");
  });

  it("changes only the meal somebody asked to change", () => {
    const before = propose();
    const rejections: Rejection[] = [];
    let last = before;
    for (const [minute, [day, slot]] of ([[mon, "obiad"], [mon, "obiad"], [sat, "kolacja"], [mon, "obiad"], [wed, "obiad"]] as const).entries()) {
      rejections.push(reject(last, day, slot, minute));
      const next = propose({ rejections });
      const key = `${day}:${slot}`;
      expect(table(next).get(key)).toBeDefined();
      expect(table(next).get(key)).not.toBe(table(last).get(key));
      expect([...table(next)].filter(([cell]) => cell !== key)).toEqual([...table(last)].filter(([cell]) => cell !== key));
      last = next;
    }
    const shown = last.map(({ recipe }) => recipe.id);
    expect(rejections.some(({ recipeId }) => shown.includes(recipeId))).toBe(false);
  });

  it("offers the other spinach dish after the first one is refused", () => {
    const before = propose({ days: [mon] });
    expect(at(before, mon)?.recipe.title).toBe("Makaron ze szpinakiem");
    const after = at(propose({ days: [mon], rejections: [reject(before, mon, "obiad", 1)] }), mon);
    expect(after?.recipe.title).toBe("Naleśniki ze szpinakiem");
    expect(after?.reasons[0].kind).toBe("expiring");
  });

  it("leaves a removed meal empty and the others as they were", () => {
    const before = propose();
    const after = propose({ rejections: [reject(before, thu, "kolacja", 1, true)] });
    expect(at(after, thu, "kolacja")).toBeUndefined();
    expect([...table(after)]).toEqual([...table(before)].filter(([cell]) => cell !== `${thu}:kolacja`));
  });

  it("keeps the other proposals when one is accepted", () => {
    const before = propose();
    const accepted = before.find(({ reasons }) => reasons[0].kind === "expiring")!;
    const after = propose({ planned: [{ ...accepted, recipeId: accepted.recipe.id, title: accepted.recipe.title }] });
    expect([...table(after)]).toEqual([...table(before)].filter(([cell]) => cell !== `${accepted.day}:${accepted.slot}`));
  });

  it("proposes only for the days left and stops when the recipes run out", () => {
    expect(propose({ days: [sat, sun] }).map(({ day }) => day)).toEqual([sat, sat, sun, sun]);
    const few = propose({ recipes: recipes.slice(0, 3) });
    expect(few).toHaveLength(3);
    expect(few.every(({ slot }) => slot === "obiad")).toBe(true);
  });

  it("copes with no recipes, no pantry and no days", () => {
    expect(propose({ recipes: [] })).toEqual([]);
    expect(propose({ days: [] })).toEqual([]);
    const without = propose({ pantry: [], uses: [...breakfastOnly, { recipeId: idOf("Rosół"), slot: "obiad", lastDay: "2026-11-29" }] });
    expect(without).toHaveLength(14);
    expect(without.every(({ reasons }) => reasons[0].kind === "rested")).toBe(true);
  });
});
