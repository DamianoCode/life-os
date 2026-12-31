import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { frameColors } from "../../src/app/_brand/colors";

const css = readFileSync("src/app/globals.css", "utf8").replaceAll("\r\n", "\n");
/** The block with every color of both themes. */
const tokens = /\n:root \{\n([\s\S]*?)\n\}/.exec(css)![1];

/** The only places with a color of their own, each with its reason. */
const exceptions = new Map([
  ["src/app/_brand/colors.ts", "icons, the manifest and theme-color have no CSS variables"],
  ["src/app/_images/draw.ts", "a photo made smaller: transparent parts become white paper"],
]);
const names = "white|black|red|green|blue|gray|grey|silver|yellow|orange|purple|pink|brown";
const literal = new RegExp(`(?<!&)#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\\b|\\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|light-dark)\\(|(?<=[:,"'(\\s])(?:${names})(?=[;,"'\\s)}])`, "gi");
const withoutComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");

describe("colors of the interface", () => {
  it("the search below finds every way of writing one", () => {
    for (const text of ["color: #fff;", "a{fill:#1c3a30}", 'fill="#12345678"', "background: rgb(0 0 0 / .4)", "0 0 1px RGBA(1,2,3,.4)", "color: white;", 'stroke="black"', "border: 1px solid red}", "oklch(.2 .1 120)"]) {
      expect(text.match(literal), text).not.toBeNull();
    }
    for (const text of ["white-space: nowrap", "&#243;", "color: var(--ink)", "color-mix(in srgb, var(--error) 6%, var(--surface))", "/konto#wyglad", "currentColor"]) {
      expect(text.match(literal), text).toBeNull();
    }
  });

  it("styles take every color from the tokens", () => {
    expect(withoutComments(css.replace(tokens, "")).match(literal) ?? []).toEqual([]);
  });

  it("no component writes a color by hand", () => {
    // Styles, drawings and class names; ordinary text in these files is Polish, addresses with a hash are not colors.
    const found = readdirSync("src/app", { recursive: true, encoding: "utf8" })
      .filter((file) => /\.tsx?$/.test(file)).map((file) => join("src/app", file).replaceAll("\\", "/"))
      .filter((file) => !exceptions.has(file))
      .flatMap((file) => (withoutComments(readFileSync(file, "utf8")).match(literal) ?? []).map((color) => `${file}: ${color}`));
    expect(found).toEqual([]);
  });

  it("every color has a value for the night, or is the same by design", () => {
    const same = [...tokens.matchAll(/--([\w-]+): (?!light-dark)(?:#|rgb)/g)].map(([, name]) => name);
    // The mark is one drawing in both themes; the frame is dark in both, so white see-through layers work the same.
    expect(same.filter((name) => !/^(brand-mark|shell)-/.test(name))).toEqual([]);
  });

  it("every variable used exists", () => {
    const defined = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map(([, name]) => name));
    // Set by components in `style`.
    for (const name of ["--plan-row", "--plan-col", "--keyboard", "--x", "--y", "--w", "--h", "--tx", "--ty", "--tw", "--th", "--i"]) defined.add(name);
    expect([...new Set([...css.matchAll(/var\((--[\w-]+)/g)].map(([, name]) => name))].filter((name) => !defined.has(name))).toEqual([]);
  });

  it("theme-color is the color of the frame", () => {
    const [, light, dark] = /--shell: light-dark\((#\w+), (#\w+)\);/.exec(tokens)!;
    expect(frameColors).toEqual({ light, dark });
  });
});
