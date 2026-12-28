import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import PageError from "../../src/app/error";
import GlobalError from "../../src/app/global-error";

vi.mock("../../src/app/globals.css", () => ({}));

const failure = Object.assign(new Error("relation \"tasks\" does not exist"), { digest: "1234567890" });

describe("error screens", () => {
  it.each([["error", PageError], ["global-error", GlobalError]])("%s says what happened in Polish, with only the digest", (_, Screen) => {
    const html = renderToStaticMarkup(<Screen error={failure} retry={() => {}} />);
    expect(html).toContain("Coś poszło nie tak");
    expect(html).toContain("Spróbuj ponownie");
    expect(html).toContain('href="/"');
    expect(html).toContain("Kod błędu: 1234567890");
    expect(html).not.toContain("relation");
  });

  it("global-error brings its own document", () => {
    expect(renderToStaticMarkup(<GlobalError error={undefined} retry={() => {}} />)).toMatch(/^<html lang="pl">/);
  });

  it("accepts anything thrown, also without a digest", () => {
    for (const thrown of ["text", null, undefined, { digest: 5 }]) {
      expect(renderToStaticMarkup(<PageError error={thrown} retry={() => {}} />)).not.toContain("Kod błędu");
    }
  });
});
