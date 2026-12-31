import { describe, expect, it } from "vitest";
import { cardSize, defaultWidgetIds, pulpitCardIds, pulpitWidgetIds, type PulpitCardId } from "../../src/app/_pulpit/widget-catalog";
import {
  automaticLayout, chooseCards, defaultLayout, followPlaces, hideCard, isAutomatic, reorderCard, resolveLayout, showCard, tabletLayout, type PulpitLayout,
} from "../../src/modules/pulpit/cards";
import {
  addCard, gridColumns, moveCard, overlaps, readingOrder, removeCard, resizeCard, settle, stepCard, type Direction, type Placed,
} from "../../src/modules/pulpit/grid";
import { dashboardLayoutSchema } from "../../src/modules/pulpit/validation";

/** The same "random" numbers on every run, so a failure can be repeated. */
function randomFrom(seed: number) {
  let state = seed;
  return (below: number) => {
    state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296;
    return Math.floor(state / 4_294_967_296 * below);
  };
}
type Random = ReturnType<typeof randomFrom>;
function shuffled<T>(items: readonly T[], random: Random) {
  const rest = [...items];
  return items.map(() => rest.splice(random(rest.length), 1)[0]);
}
const idsOf = (cards: readonly { id: string }[]) => cards.map(({ id }) => id);
const find = (cards: PulpitLayout, id: PulpitCardId) => cards.find((card) => card.id === id)!;

function expectSettled(cards: PulpitLayout) {
  cards.forEach((card, index) => {
    expect(card.x).toBeGreaterThanOrEqual(0);
    expect(card.x + card.w).toBeLessThanOrEqual(gridColumns);
    expect(cards.slice(index + 1).filter((other) => overlaps(card, other))).toEqual([]);
  });
  expect(settle(cards)).toEqual(cards);
}
/** No two cards overlap and together they cover every cell down to the last row. */
function expectFullRectangle(cards: readonly Placed[], columns: number) {
  cards.forEach((card, index) => expect(cards.slice(index + 1).filter((other) => overlaps(card, other))).toEqual([]));
  const bottom = Math.max(...cards.map(({ y, h }) => y + h));
  expect(cards.reduce((area, { w, h }) => area + w * h, 0)).toBe(columns * bottom);
  expect(Math.max(...cards.map(({ x, w }) => x + w))).toBe(columns);
}
/** What a person may do in the editor, at random. */
function change(cards: PulpitLayout, random: Random): PulpitLayout {
  const { id, w, h } = cards[random(cards.length)];
  const any = pulpitCardIds[random(pulpitCardIds.length)];
  switch (random(6)) {
    case 0: return resizeCard(cards, id, { w: w + random(9) - 4, h: h + random(9) - 4 }, cardSize(id));
    case 1: return showCard(cards, any);
    case 2: return hideCard(cards, any);
    case 3: return stepCard(cards, id, (["up", "down", "left", "right"] as Direction[])[random(4)]);
    case 4: return reorderCard(cards, id, random(cards.length));
    default: return moveCard(cards, id, { x: random(14) - 1, y: random(40) - 2 });
  }
}

const month = { id: "month", x: 0, y: 0, w: 4, h: 4 } as const;
const pool = { id: "pool", x: 4, y: 0, w: 4, h: 4 } as const;
const bills = { id: "bills", x: 0, y: 4, w: 4, h: 6 } as const;

describe("moving a card", () => {
  it("swaps with the card below after half of its height, not before", () => {
    const cards: PulpitLayout = [month, bills];
    expect(moveCard(cards, "month", { x: 0, y: 2 })).toEqual(cards);
    expect(moveCard(cards, "month", { x: 0, y: 3 })).toEqual([{ ...month, y: 6 }, { ...bills, y: 0 }]);
  });

  it("swaps upwards the same way", () => {
    const cards: PulpitLayout = [month, bills];
    expect(moveCard(cards, "bills", { x: 0, y: 2 })).toEqual(cards);
    expect(moveCard(cards, "bills", { x: 0, y: 1 })).toEqual([{ ...month, y: 6 }, { ...bills, y: 0 }]);
  });

  it("pushes down what is in the way and lets what was under it rise", () => {
    expect(moveCard([month, pool, bills], "month", { x: 4, y: 0 })).toEqual([{ ...month, x: 4 }, { ...pool, y: 4 }, { ...bills, y: 0 }]);
  });

  it("stays within the grid and rests on something", () => {
    expect(moveCard([month, pool], "pool", { x: 40, y: 30 })).toEqual([month, { ...pool, x: 8 }]);
    expect(moveCard([month, pool], "pool", { x: -3, y: -5 })).toEqual([{ ...month, y: 4 }, { ...pool, x: 0 }]);
  });

  it("goes with the keyboard to the next arrangement, however tall the neighbour is", () => {
    const cards: PulpitLayout = [month, bills];
    const below = stepCard(cards, "month", "down");
    expect(find(below, "month").y).toBe(6);
    expect(stepCard(below, "month", "down")).toEqual(below);
    expect(stepCard(below, "month", "up")).toEqual(cards);
    expect(stepCard(cards, "month", "left")).toEqual(cards);
    expect(find(stepCard(cards, "bills", "right"), "bills").x).toBe(1);
  });
});

describe("resizing a card", () => {
  it("keeps its place and moves below what it covers", () => {
    expect(resizeCard([month, pool, bills], "month", { w: 6, h: 5 }, cardSize("month")))
      .toEqual([{ ...month, w: 6, h: 5 }, { ...pool, y: 5 }, { ...bills, y: 5 }]);
  });

  it("stops at the card's own sizes and at the edge of the grid", () => {
    const { minW, minH, maxH } = cardSize("month");
    expect(find(resizeCard([month], "month", { w: 0, h: 0 }, cardSize("month")), "month")).toMatchObject({ w: minW, h: minH });
    expect(find(resizeCard([{ ...month, x: 7 }], "month", { w: 12, h: 99 }, cardSize("month")), "month")).toMatchObject({ w: 5, h: maxH });
  });
});

describe("adding and removing", () => {
  it("takes the first free place that is large enough", () => {
    expect(addCard([month, bills], "pool", { w: 4, h: 4 })).toEqual([month, bills, pool]);
    const gap: PulpitLayout = [month, { ...pool, x: 7, w: 5 }];
    expect(find(addCard(gap, "bills", { w: 4, h: 6 }), "bills")).toMatchObject({ x: 0, y: 4 });
  });

  it("closes the gap after a card taken away", () => {
    expect(removeCard<PulpitCardId>([month, pool, bills], "month")).toEqual([pool, { ...bills, y: 0 }]);
  });
});

describe("the automatic layout", () => {
  it("every card may stand in a pair and in a three, so an arrangement always exists", () => {
    for (const id of pulpitCardIds) {
      const { w, h, minW, maxW, minH, maxH } = cardSize(id);
      expect(minW <= 4 && maxW >= 6 && minH <= 7 && maxH >= 7, id).toBe(true);
      expect(w >= minW && w <= maxW && h >= minH && h <= maxH, id).toBe(true);
    }
    expect(cardSize("today").maxW).toBe(gridColumns);
  });

  // Every set of cards, each in an order of its own, split so that the parts can run on their own.
  it.each([0, 1, 2, 3])("fills a rectangle without holes for every set of cards, on both screens (%i/4)", (part) => {
    const random = randomFrom(part + 1);
    for (let set = part; set < 2 ** pulpitWidgetIds.length; set += 4) {
      const chosen: PulpitCardId[] = ["today", ...pulpitWidgetIds.filter((_, index) => set & 2 ** index)];
      const ids = set % 8 < 4 ? chosen : shuffled(chosen, random);
      const layout = automaticLayout(ids);
      expect(idsOf(layout)).toEqual(ids);
      expectFullRectangle(layout, gridColumns);
      expect(dashboardLayoutSchema.safeParse(layout).success).toBe(true);
      expectFullRectangle(tabletLayout(layout), 2);
    }
  }, 30_000);
});

describe("any sequence of changes", () => {
  it("leaves a settled layout that can be saved and read back, and two full columns for a tablet", () => {
    for (let seed = 1; seed <= 150; seed++) {
      const random = randomFrom(seed);
      let cards = automaticLayout(["today", ...shuffled(pulpitWidgetIds, random).slice(0, random(13))]);
      for (let step = 0; step < 12; step++) {
        cards = change(cards, random);
        expectSettled(cards);
      }
      expect(dashboardLayoutSchema.safeParse(cards).success, `seed ${seed}`).toBe(true);
      expect(resolveLayout(JSON.parse(JSON.stringify(cards)))).toEqual(cards);
      expectFullRectangle(tabletLayout(cards), 2);
      expectFullRectangle(automaticLayout(cards.map(({ id }) => id)), gridColumns);
    }
  }, 30_000);
});

describe("cards that come and go", () => {
  it("an untouched arrangement stays without holes", () => {
    const all = pulpitWidgetIds.reduce<PulpitLayout>(showCard, defaultLayout());
    expect(all).toHaveLength(pulpitCardIds.length);
    expectFullRectangle(all, gridColumns);
    expectFullRectangle(hideCard(all, "calendar-week"), gridColumns);
  });

  it("in an arrangement made by hand the others stay where they are", () => {
    const mine = moveCard(defaultLayout(), "month", { x: 0, y: 0 });
    expect(isAutomatic(mine)).toBe(false);
    const more = showCard(mine, "goals");
    for (const card of mine) expect(find(more, card.id)).toEqual(card);
  });

  it("the agenda cannot be hidden", () => {
    expect(hideCard(defaultLayout(), "today")).toEqual(defaultLayout());
  });

  it("choosing by name keeps, adds and hides", () => {
    expect(idsOf(chooseCards(defaultLayout(), ["month", "goals"])).sort()).toEqual(["goals", "month", "today"]);
    expect(idsOf(chooseCards(defaultLayout(), []))).toEqual(["today"]);
  });
});

describe("the order on a phone", () => {
  const mine = moveCard(defaultLayout(), "month", { x: 0, y: 0 });

  it("follows the places until it is changed by hand", () => {
    const followed = followPlaces(defaultLayout(), mine);
    expect(idsOf(followed)).toEqual(idsOf(readingOrder(mine)));
    const own = reorderCard(followed, "shopping-list", 0);
    expect(own[0].id).toBe("shopping-list");
    expect(idsOf(followPlaces(own, moveCard(own, "month", { x: 8, y: 0 })))).toEqual(idsOf(own));
  });

  it("does not touch an arrangement made by hand on a wide screen", () => {
    const own = reorderCard(mine, "shopping-list", 0);
    for (const card of mine) expect(find(own, card.id)).toEqual(card);
  });

  it("arranges the wide screen anew when nobody has done it by hand", () => {
    const layout = reorderCard(defaultLayout(), "shopping-list", 0);
    expect(isAutomatic(layout)).toBe(true);
    expect(find(layout, "shopping-list")).toMatchObject({ x: 0, y: 0 });
  });
});

describe("reading a saved setting", () => {
  it.each([undefined, null, "month", 42, { month: true }, ["weather", "news"], [{ id: "month" }]])("falls back to the defaults for %j", (saved) => {
    expect(resolveLayout(saved)).toEqual(defaultLayout());
    expect(idsOf(defaultLayout())).toEqual(["today", ...defaultWidgetIds]);
  });

  it("turns the old list of names into the automatic layout in its order", () => {
    expect(resolveLayout(["trend", "month", "weather", 3, "trend"])).toEqual(automaticLayout(["today", "trend", "month"]));
    expect(resolveLayout([])).toEqual(automaticLayout(["today"]));
  });

  it("drops cards that are gone, corrects sizes and overlaps, and never loses the agenda", () => {
    const layout = resolveLayout([{ ...month, w: 1, h: 90 }, { ...pool, x: 2 }, { id: "weather", x: 0, y: 0, w: 4, h: 4 }, month, null]);
    expect(idsOf(layout).sort()).toEqual(["month", "pool", "today"]);
    expectSettled(layout);
    expect(find(layout, "month")).toMatchObject({ w: 4, h: cardSize("month").maxH });
  });
});
