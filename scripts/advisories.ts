import semver from "semver";

/** Where the makers of what runs in production publish security advisories. Every production dependency needs an entry. */
export const advisoryRepositories: Record<string, string> = {
  "@anthropic-ai/sdk": "anthropics/anthropic-sdk-typescript",
  "@better-auth/drizzle-adapter": "better-auth/better-auth",
  "@dnd-kit/core": "clauderic/dnd-kit",
  "better-auth": "better-auth/better-auth",
  "drizzle-orm": "drizzle-team/drizzle-orm",
  next: "vercel/next.js",
  nodemailer: "nodemailer/nodemailer",
  "pdfjs-dist": "mozilla/pdf.js",
  pg: "brianc/node-postgres",
  react: "facebook/react",
  "react-dom": "facebook/react",
  zod: "colinhacks/zod",
};

/** Advisories somebody has read and found harmless for us, with the reason. They are not reported again. */
export const reviewedAdvisories: Record<string, string> = {};

export type Advisory = {
  ghsa_id: string;
  html_url: string;
  severity: string | null;
  summary: string;
  withdrawn_at?: string | null;
  vulnerabilities: { package: { name: string | null } | null; vulnerable_version_range: string | null; patched_versions: string | null }[] | null;
};

export type Finding = { id: string; name: string; version: string; severity: string; summary: string; patched: string; url: string; unreadable: boolean };

/** Every installed version of every package, also the indirect ones, from the `packages:` part of pnpm-lock.yaml. */
export function installedVersions(lockfile: string) {
  const packages = lockfile.replaceAll("\r\n", "\n").split(/^packages:$/m)[1]?.split(/^\S/m)[0] ?? "";
  const versions = new Map<string, Set<string>>();
  for (const [, name, version] of packages.matchAll(/^ {2}'?((?:@[^/\s]+\/)?[^@\s]+)@([^:'()\s]+)'?:/gm)) {
    versions.set(name, (versions.get(name) ?? new Set()).add(version));
  }
  return versions;
}

/**
 * Whether the version already has the fix. Authors often leave the range open (">= 16.0.0") and name only the versions
 * with the fix, one for each line they keep up: a fix in the same minor line counts, or being past the newest one.
 */
function hasFix(version: string, patched: string[]) {
  const fixes = patched.join(" ").replaceAll("?", "99999").match(/\d+\.\d+\.\d+(?:-[\w.]+)?/g) ?? [];
  const stable = fixes.filter((fix) => semver.prerelease(fix) === null);
  const sameLine = stable.filter((fix) => semver.satisfies(version, `~${semver.major(fix)}.${semver.minor(fix)}.0`));
  if (sameLine.length > 0) return sameLine.every((fix) => semver.gte(version, fix));
  return stable.length > 0 && stable.every((fix) => semver.gt(version, fix));
}

/** Advisories that cover an installed version. A range the program cannot read counts: somebody has to look. */
export function findAdvisories(advisories: Advisory[], installed: Map<string, Set<string>>, reviewed: Record<string, string>): Finding[] {
  return advisories.filter(({ ghsa_id, withdrawn_at }) => !withdrawn_at && !Object.hasOwn(reviewed, ghsa_id)).flatMap((advisory) => {
    const entries = advisory.vulnerabilities ?? [];
    return entries.flatMap((entry) => {
      const name = entry.package?.name ?? "";
      const fixes = entries.filter((other) => other.package?.name === name).map((other) => other.patched_versions ?? "");
      const text = (entry.vulnerable_version_range ?? "").replaceAll(",", " ").trim();
      const range = text ? semver.validRange(text) : null;
      return [...installed.get(name) ?? []]
        .filter((version) => range === null || semver.satisfies(version, range, { includePrerelease: true }))
        .filter((version) => !hasFix(version, fixes))
        .map((version) => ({
          id: advisory.ghsa_id, name, version, severity: advisory.severity ?? "?", summary: advisory.summary,
          patched: entry.patched_versions || "brak", url: advisory.html_url, unreadable: range === null,
        }));
    });
  });
}
