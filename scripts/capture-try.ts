// Ręczna próba „Dodaj cokolwiek” na prawdziwym modelu: pnpm run capture:try ["własny tekst"] [--trudne] [--ile N]
// Bez tekstu: zestaw przykładów z scripts/capture-examples.ts i porównanie z oczekiwanym wynikiem. --trudne: tylko te,
// których nie rozstrzygają reguły (tylko one trafiają do modelu w aplikacji). --ile N: pierwsze N.
// Czyta AI_* z .env i wywołuje skonfigurowanego dostawcę: jedno płatne zapytanie na przykład. Nie działa w CI.
import "dotenv/config";
import { captureExamples, exampleContext, type ExpectedEntry } from "./capture-examples";
import { timeInWarsaw, todayInWarsaw } from "../src/lib/warsaw-date";
import { createAiProvider, readAiConfig } from "../src/modules/ai/config";
import { AiError } from "../src/modules/ai/errors";
import type { AiProposal } from "../src/modules/capture/ai";
import { readCaptureByAi } from "../src/modules/capture/ai-reader";
import { peopleNamed } from "../src/modules/capture/people";
import { fold } from "../src/modules/capture/polish";

const atOnce = 4;

function shown(entry: AiProposal): Partial<ExpectedEntry> {
  const { kind, text, day, time, endTime, repeat, person, amount, quantity, unit, packageQuantity, packageUnit, location, expiresOn } = entry;
  const values = {
    kind, text, day, time, end: endTime, repeat: repeat && [repeat.frequency, repeat.interval, repeat.weekdays?.join("") ?? ""].join(":"),
    person: person && (peopleNamed(person, exampleContext.people)[0]?.userId ?? person), amount: amount?.replace(/[,.]00$/, ""), quantity, unit, package: packageUnit ? `${packageQuantity} ${packageUnit}` : undefined, location, expiresOn, private: entry.private || undefined,
  };
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== null && value !== undefined));
}

/** The title may be worded a little differently; every other field must be the same. */
function differences(expected: ExpectedEntry, got: Partial<ExpectedEntry> | undefined): string[] {
  if (!got) return [`brak: ${expected.kind} „${expected.text}”`];
  const names = new Set([...Object.keys(expected), ...Object.keys(got)] as (keyof ExpectedEntry)[]);
  names.delete("category");
  names.delete("check");
  return [...names].filter((name) => name === "text"
    ? !fold(got.text ?? "").includes(fold(expected.text).slice(0, 4)) : String(expected[name] ?? "") !== String(got[name] ?? ""))
    .map((name) => `${name}: ${expected[name] ?? "—"} → ${got[name] ?? "—"}`);
}

async function main() {
  const args = process.argv.slice(2);
  const config = readAiConfig();
  const ai = createAiProvider();
  if (!config.enabled || !ai) {
    console.error(`Odczyt przez AI jest wyłączony. ${(!config.enabled && config.reason) || "Ustaw AI_PROVIDER w .env (docs/rozwoj.md)."}`);
    process.exitCode = 1;
    return;
  }
  const countAt = args.indexOf("--ile");
  const own = args.find((arg, index) => !arg.startsWith("--") && (countAt < 0 || index !== countAt + 1));
  if (own) {
    const { proposals, usage } = await readCaptureByAi(ai, own, { today: todayInWarsaw(), now: timeInWarsaw(), household: true });
    console.table(proposals.map((entry) => ({ ...shown(entry), sprawdź: entry.unsure.join(", ") })));
    console.log(`Tokeny: wejście ${usage?.inputTokens ?? "?"}, wyjście ${usage?.outputTokens ?? "?"}`);
    return;
  }

  const limit = countAt < 0 ? Number.POSITIVE_INFINITY : Number(args[countAt + 1]);
  const examples = captureExamples.filter(({ rules }) => !args.includes("--trudne") || rules === "ask").slice(0, limit);
  console.log(`Dostawca: ${config.provider}, model: ${config.model}, przykładów: ${examples.length} (tyle płatnych zapytań)`);
  const totals = { good: 0, input: 0, output: 0 };
  const times: number[] = [];
  const waiting = [...examples];
  async function worker() {
    for (let example = waiting.shift(); example; example = waiting.shift()) {
      const started = Date.now();
      try {
        const { proposals, usage } = await readCaptureByAi(ai!, example.text, exampleContext);
        times.push(Date.now() - started);
        totals.input += usage?.inputTokens ?? 0;
        totals.output += usage?.outputTokens ?? 0;
        const wrong = [
          ...example.expect.flatMap((expected, index) => differences(expected, proposals[index] && shown(proposals[index]))),
          ...proposals.slice(example.expect.length).map((entry) => `nadmiarowy: ${entry.kind} „${entry.text}”`),
        ];
        if (wrong.length === 0) totals.good += 1;
        console.log(`${wrong.length === 0 ? "✓" : "✗"} ${example.text.replace(/\n/g, " / ")}${wrong.map((line) => `\n    ${line}`).join("")}`);
      } catch (error) {
        console.log(`! ${example.text}\n    ${error instanceof AiError ? `${error.code} (${error.detail ?? ""})` : "nieoczekiwany błąd"}`);
      }
    }
  }
  await Promise.all(Array.from({ length: atOnce }, worker));
  times.sort((a, b) => a - b);
  console.log(`\nZgodnych: ${totals.good} z ${examples.length}. Mediana czasu: ${((times[Math.floor(times.length / 2)] ?? 0) / 1000).toFixed(1)} s. Tokeny: wejście ${totals.input}, wyjście ${totals.output}.`);
}

main().catch((error: unknown) => {
  console.error(`Nieoczekiwany błąd: ${error instanceof AiError ? error.code : error instanceof Error ? error.name : "nieznany"}`);
  process.exitCode = 1;
});
