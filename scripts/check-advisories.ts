import { readFileSync } from "node:fs";
import { advisoryRepositories, findAdvisories, installedVersions, reviewedAdvisories, type Advisory } from "./advisories";

/** One page, tried three times: a passing network error is not worth an alarm. */
async function page(url: string, attempt = 1): Promise<Response> {
  const token = process.env.GITHUB_TOKEN;
  try {
    const response = await fetch(url, {
      headers: { accept: "application/vnd.github+json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error(`GitHub odpowiedział ${response.status}: ${url}`);
    return response;
  } catch (error) {
    if (attempt === 3) throw error;
    await new Promise((resolve) => setTimeout(resolve, attempt * 3_000));
    return page(url, attempt + 1);
  }
}

/** All pages; any failure ends the check with an error, so "nothing found" always means that everything was read. */
async function published(repository: string) {
  const advisories: Advisory[] = [];
  let url: string | undefined = `https://api.github.com/repos/${repository}/security-advisories?per_page=100&state=published`;
  while (url) {
    const response: Response = await page(url);
    advisories.push(...await response.json() as Advisory[]);
    url = /<([^>]+)>; rel="next"/.exec(response.headers.get("link") ?? "")?.[1];
  }
  return advisories;
}

async function main() {
  const repositories = [...new Set(Object.values(advisoryRepositories))];
  const advisories = (await Promise.all(repositories.map(published))).flat();
  const findings = findAdvisories(advisories, installedVersions(readFileSync("pnpm-lock.yaml", "utf8")), reviewedAdvisories);
  for (const { id, name, version, severity, summary, patched, url, unreadable } of findings) {
    console.log(`${name} ${version} [${severity}] ${summary}\n  ${unreadable ? "zakres wersji nieczytelny, przeczytaj ogłoszenie" : `poprawione w: ${patched}`}\n  ${id} ${url}`);
  }
  console.log(`Sprawdzone ogłoszenia: ${advisories.length} z ${repositories.length} repozytoriów. Do sprawdzenia: ${findings.length}.`);
  if (findings.length > 0) process.exitCode = 1;
}

// A failed request rejects and ends the process with an error.
void main();
