import type { AiProvider, AiRequest } from "../../src/modules/ai/provider";

/**
 * Tests only: an `AiProvider` that answers from `answer` without any network call (it may throw an
 * `AiError`). Records every request, so a test can check what would have been sent. Not selectable from env.
 */
export function createFakeAiProvider(answer: (request: AiRequest) => unknown): AiProvider & { requests: AiRequest[] } {
  const requests: AiRequest[] = [];
  return {
    provider: "anthropic",
    model: "fake",
    pdf: false,
    requests,
    async generate(request) {
      requests.push(request);
      return { raw: structuredClone(answer(request)), usage: { inputTokens: 100, outputTokens: 50 } };
    },
  };
}

/** The answer for a page read: one made-up recipe with the given lines (each `"line = baseName"` or just a line). */
export function fakePageAnswer(title: string, lines: readonly string[], steps: readonly string[] = ["Wymieszaj.", "Smaż."]) {
  return {
    recipe: {
      title, servings: 4, prepMinutes: 30, steps,
      ingredients: lines.map((entry) => {
        const [line, baseName] = entry.split(" = ");
        return { line, baseName: baseName ?? null };
      }),
    },
  };
}

/** The answer for shopping names: base forms looked up in `names` (missing ones are `null`), one per ingredient sent. */
export function fakeNamesAnswer(request: AiRequest, names: Record<string, string>) {
  const lines = (request.text ?? "").split("\n").slice(1).map((line) => line.replace(/^\d+\. /, ""));
  return { baseNames: lines.map((line) => names[line] ?? null) };
}
