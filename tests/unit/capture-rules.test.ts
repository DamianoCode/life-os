import { describe, expect, it } from "vitest";
import { readCapture } from "../../src/modules/capture/rules";
import type { CaptureContext, Proposal } from "../../src/modules/capture/types";
import { captureExamples, exampleContext, type ExpectedEntry } from "../../scripts/capture-examples";

const read = (text: string, context: Partial<CaptureContext> = {}) => readCapture(text, { ...exampleContext, ...context });

/** A proposal in the shape of the examples, only with the category the example names. */
function shown(proposal: Proposal, expected?: ExpectedEntry): ExpectedEntry {
  const { kind, text, day, time, endTime, repeat, personId, amount, category, quantity, unit, packageQuantity, packageUnit, location, expiresOn } = proposal;
  const entry = {
    kind, text, day, time, end: endTime, repeat: repeat && [repeat.frequency, repeat.interval, repeat.weekdays?.join("") ?? ""].join(":"),
    person: personId, amount, category: expected?.category ? category : null, quantity, unit, package: packageUnit && `${packageQuantity} ${packageUnit}`, location, expiresOn, private: proposal.private || null,
  };
  return Object.fromEntries(Object.entries(entry).filter(([, value]) => value !== null)) as unknown as ExpectedEntry;
}

describe("examples", () => {
  it("has at least 60 different ones", () => {
    expect(new Set(captureExamples.map(({ text }) => text)).size).toBeGreaterThanOrEqual(60);
  });
  it.each(captureExamples.filter(({ rules }) => rules !== "ask"))("reads on the device: $text", ({ text, expect: expected }) => {
    const { proposals, ask } = read(text);
    expect(proposals.map((proposal, index) => shown(proposal, expected[index]))).toEqual(expected.map(({ check: _, ...entry }) => entry));
    expected.forEach(({ check = [] }, index) => expect(proposals[index].unsure).toEqual(expect.arrayContaining(check)));
    expect(ask).toBe(false);
  });
  it.each(captureExamples.filter(({ rules }) => rules === "ask"))("leaves to the model, and marks what it shows meanwhile: $text", ({ text, expect: expected }) => {
    const { proposals, ask } = read(text);
    expect(ask).toBe(true);
    // Without a model nothing else would say that something was left out or guessed.
    const marks = proposals.flatMap(({ unsure }) => unsure);
    expect(marks.length).toBeGreaterThan(0);
    expect(marks).toEqual(expect.arrayContaining(expected.flatMap(({ check = [] }) => check)));
    expect(proposals.length).toBeGreaterThan(0);
    // Whatever stays is never lost: a task with the words, or an entry the person sees marked.
    for (const { text: words } of proposals) expect(words).not.toBe("");
  });
});

describe("days and hours", () => {
  const day = (text: string, context?: Partial<CaptureContext>) => read(`${text} oddać książki`, context).proposals[0];
  it.each([
    ["dziś", "2027-01-06"], ["dzisiaj", "2027-01-06"], ["jutro", "2027-01-07"], ["pojutrze", "2027-01-08"], ["w piątek", "2027-01-08"], ["we wtorek", "2027-01-12"],
    ["do soboty", "2027-01-09"], ["za tydzień", "2027-01-13"], ["za dwa tygodnie", "2027-01-20"], ["za 3 dni", "2027-01-09"], ["za miesiąc", "2027-02-06"],
    ["10.01", "2027-01-10"], ["10.1", "2027-01-10"], ["10/01", "2027-01-10"], ["10.01.2028", "2028-01-10"], ["2027-02-01", "2027-02-01"], ["10 stycznia", "2027-01-10"],
    ["1 maja", "2027-05-01"], ["5.01", "2028-01-05"], ["29 lutego", "2028-02-29"], ["15-go", "2027-01-15"],
  ])("%s", (text, expected) => {
    expect(day(text)).toMatchObject({ kind: "task", text: "Oddać książki", day: expected, time: null });
  });
  it.each([
    ["jutro o 17", "17:00"], ["jutro 17:30", "17:30"], ["jutro o 17.30", "17:30"], ["jutro o godz. 8", "08:00"], ["jutro o ósmej rano", "08:00"],
    ["jutro o siedemnastej", "17:00"], ["jutro o 8 wieczorem", "20:00"], ["jutro kwadrans po ósmej rano", "08:15"], ["jutro o wpół do dziesiątej", "09:30"],
    ["jutro w południe", "12:00"], ["jutro o 5", "17:00"], ["jutro o 5 rano", "05:00"], ["jutro do 18", "18:00"],
  ])("%s", (text, expected) => {
    expect(day(text)).toMatchObject({ kind: "task", text: "Oddać książki", day: "2027-01-07", time: expected });
  });

  it("asks to check what the text leaves open", () => {
    expect(day("jutro o 5").unsure).toContain("time");
    expect(day("5.01").unsure).toContain("day");
    expect(day("w przyszły piątek").unsure).toContain("day");
    // On a Wednesday "w środę" is the next one, probably.
    expect(day("w środę")).toMatchObject({ day: "2027-01-13", unsure: ["day"] });
    expect(read("spotkanie 12-14").proposals[0].unsure).toContain("day");
    expect(read("wazon 45 zł").proposals[0]).toMatchObject({ category: "other", unsure: ["category"] });
  });

  it("puts an hour that has passed on the next day and crosses midnight", () => {
    expect(day("o 9", { now: "10:00" })).toMatchObject({ day: "2027-01-07", time: "09:00" });
    expect(day("za 2 godziny", { now: "23:30" })).toMatchObject({ day: "2027-01-07", time: "01:30" });
  });

  it("does not take other numbers for a day or an hour", () => {
    for (const text of ["odebrać 12 zdjęć", "wymienić filtr 3/4", "kupić bilet na 112", "pomalować pokój 12 m", "oddać książkę nr 17", "31.02 oddać", "napisać do 7b"]) {
      expect(read(text).proposals[0], text).toMatchObject({ day: null, time: null });
    }
  });

  it("does not guess days it does not know", () => {
    for (const text of ["na święta upiec sernik", "w weekend umyć auto", "od 3 stycznia do 5 lutego zebrać faktury", "co 2 godziny podać lek"]) {
      expect(read(text).ask, text).toBe(true);
    }
  });

  it("takes the past day for money spent", () => {
    expect(read("w piątek 80 zł restauracja").proposals[0]).toMatchObject({ kind: "expense", day: "2027-01-01", unsure: expect.arrayContaining(["day"]) });
    expect(read("3.01 80 zł restauracja").proposals[0]).toMatchObject({ kind: "expense", day: "2027-01-03" });
  });
});

describe("the reader", () => {
  it("keeps what is private off the household's lists, and a purchase is still a purchase", () => {
    expect(read("kup prezent, tylko dla mnie").proposals).toMatchObject([{ kind: "task", text: "Kup prezent", private: true }]);
    expect(read("kup mleko, prywatnie zadzwonić do Ani").proposals).toMatchObject([{ kind: "shopping", private: false }, { kind: "task", text: "Zadzwonić do Ani", private: true }]);
    expect(read("45 zł paliwo prywatnie").proposals).toMatchObject([{ kind: "expense", text: "Paliwo", unsure: expect.arrayContaining(["kind"]) }]);
    for (const text of ["jutro 17 prywatna wizyta", "zapisać Olę na lekcje prywatne"]) expect(read(text).proposals[0], text).toMatchObject({ private: false, text: expect.stringMatching(/prywatn/i) });
    expect(read("zadzwonić prywatnie do Ani jutro").proposals).toMatchObject([{ kind: "task", text: "Zadzwonić do Ani", day: "2027-01-07", private: true }]);
    expect(read("prywatnie").proposals).toHaveLength(1);
  });
  it("keeps private things possible without a household, as one task instead of a list", () => {
    const alone = { household: false, people: [] };
    expect(read("jutro 17 dentysta, kup mleko, chleb i masło, 45 zł paliwo", alone).proposals.map(({ kind, text }) => [kind, text])).toEqual([
      ["event", "Dentysta"], ["task", "Kup mleko, chleb i masło"], ["task", "45 zł paliwo"],
    ]);
  });
  it("names two people of one name as a question", () => {
    const people = [{ userId: "a", name: "Anna Lis" }, { userId: "b", name: "Ania Kos" }];
    expect(read("Ania odbierze paczkę", { people })).toMatchObject({ ask: true, proposals: [{ personId: "a", unsure: ["person"] }] });
  });
  it.each([
    ["jutro", { kind: "task", text: "Jutro", day: "2027-01-07", time: null, private: false }],
    ["jutro prywatnie", { kind: "task", text: "Jutro", day: "2027-01-07", private: true }],
    ["jutro o 17", { text: "Jutro o 17", day: "2027-01-07", time: "17:00" }],
    ["17:00", { text: "17:00", day: "2027-01-06", time: "17:00" }],
    ["jutro 9-15", { kind: "event", text: "Jutro 9-15", day: "2027-01-07", time: "09:00", endTime: "15:00" }],
    ["co środę", { kind: "task", text: "Co środę", repeat: { frequency: "weekly" } }],
  ])("keeps the day and the words of an entry that says only when, and asks to check its name: %s", (text, expected) => {
    const { ask, proposals } = read(text);
    expect(proposals).toHaveLength(1);
    expect(proposals[0]).toMatchObject(expected);
    expect(proposals[0].unsure).toContain("text");
    expect(ask).toBe(true);
  });
  it.each(["jutro prywatnie, oddać książki", "oddać książki, jutro prywatnie"])("keeps the privacy said together with the day: %s", (text) => {
    expect(read(text).proposals).toMatchObject([{ text: "Oddać książki", day: "2027-01-07", private: true }]);
  });
  it("never throws and never loses the text", () => {
    for (const text of ["", " ", ",,,", "!!!", "ą", "17", "jutro", "zł", "45 zł", "co", "za", "kup", "🙂", "a i o", "x".repeat(2000), "1.".repeat(500), "jutro ".repeat(300), "co wtorek ".repeat(100)]) {
      const { proposals } = read(text);
      if (/[\p{L}\p{N}]/u.test(text) && !/^kup$/.test(text)) expect(proposals.length, text.slice(0, 20)).toBeGreaterThan(0);
    }
  });
});
