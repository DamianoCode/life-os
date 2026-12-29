import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { advisoryRepositories, findAdvisories, installedVersions, type Advisory } from "../../scripts/advisories";

const lockfile = `lockfileVersion: '9.0'

importers:

  .:
    dependencies:
      next:
        version: 16.5.1

packages:

  '@better-auth/core@1.7.32':
    resolution: {integrity: sha512-a}

  next@16.5.1:
    resolution: {integrity: sha512-b}

  next@15.0.0:
    resolution: {integrity: sha512-c}

snapshots:

  next@14.0.0(react@19.3.1):
    dependencies: {}
`;
const installed = installedVersions(lockfile);

function advisory(range: string | null, change: Partial<Advisory> = {}, name = "next"): Advisory {
  return {
    ghsa_id: "GHSA-test", html_url: "https://example.test", severity: "high", summary: "Luka",
    vulnerabilities: [{ package: { name }, vulnerable_version_range: range, patched_versions: "16.5.2" }], ...change,
  };
}
const versions = (entry: Advisory, reviewed = {}) => findAdvisories([entry], installed, reviewed).map(({ version }) => version);

test("wersje z pliku blokady, także pośrednie i podwójne", () => {
  expect(Object.fromEntries([...installed].map(([name, found]) => [name, [...found]]))).toEqual({
    "@better-auth/core": ["1.7.32"], next: ["16.5.1", "15.0.0"],
  });
});

test.each([
  [">= 16.0.0, <= 16.5.1", ["16.5.1"]],
  [">= 16.0.0 <= 16.5.1", ["16.5.1"]],
  ["< 16.5.1", ["15.0.0"]],
  [">= 15.0.0", ["16.5.1", "15.0.0"]],
  ["16.5.1", ["16.5.1"]],
  [">= 16.5.2", []],
  // Unreadable or missing: somebody has to look.
  ["=>14.0 <14.2.25", ["16.5.1", "15.0.0"]],
  [null, ["16.5.1", "15.0.0"]],
])("zakres %s", (range, expected) => {
  expect(versions(advisory(range))).toEqual(expected);
});

test.each([
  ["16.5.3", ">= 16.0.0", ["16.3.?"], false],
  ["16.3.4", ">= 16.0.0", ["16.3.?"], true],
  ["16.5.3", ">=9.5.0", ["16.1.7, 15.5.13"], false],
  ["16.0.3", ">=9.5.0", ["16.1.7, 15.5.13"], true],
  ["15.5.13", ">=9.5.0", ["16.1.7, 15.5.13"], false],
  ["15.6.0", ">=9.5.0", ["16.1.7, 15.5.13"], true],
  ["0.45.4", "<= 1.0.0-beta.19", ["0.45.2", "1.0.0-beta.20"], false],
  ["0.45.1", "<= 1.0.0-beta.19", ["0.45.2", "1.0.0-beta.20"], true],
  ["1.0.0-beta.3", "<= 1.0.0-beta.19", ["1.0.0-beta.20"], true],
  ["16.5.3", "=>14.0 <14.2.25", ["v14.2.25"], false],
  ["16.5.3", ">= 16.0.0", [""], true],
])("%s, zakres %s, poprawione w %j: zgłasza %s", (version, range, patched, reported) => {
  const entry = advisory(range, { vulnerabilities: patched.map((patched_versions) => ({ package: { name: "next" }, vulnerable_version_range: range, patched_versions })) });
  expect(findAdvisories([entry], new Map([["next", new Set([version])]]), {}).length > 0).toBe(reported);
});

test("pomija przeczytane, wycofane i pakiety, których nie mamy", () => {
  expect(versions(advisory("< 17"), { "GHSA-test": "powód" })).toEqual([]);
  expect(versions(advisory("< 17", { withdrawn_at: "2026-12-01T00:00:00Z" }))).toEqual([]);
  expect(versions(advisory("< 17", {}, "@better-auth/expo"))).toEqual([]);
});

test("każda zależność produkcyjna ma adres ogłoszeń, a plik blokady da się odczytać", () => {
  const { dependencies } = JSON.parse(readFileSync("package.json", "utf8")) as { dependencies: Record<string, string> };
  expect(Object.keys(advisoryRepositories).sort()).toEqual(Object.keys(dependencies).sort());
  const real = installedVersions(readFileSync("pnpm-lock.yaml", "utf8"));
  for (const [name, version] of Object.entries(dependencies)) expect([...real.get(name) ?? []]).toContain(version);
});
