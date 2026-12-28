/** First match wins, so the more specific names come first (an Edge user agent also says "Chrome" and "Safari"). */
const systems: [RegExp, string][] = [
  [/iPhone|iPod/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/CrOS/, "Chromebook"],
  [/Windows/, "Windows"],
  [/Macintosh|Mac OS X/, "Mac"],
  [/Linux|X11/, "Linux"],
];
const browsers: [RegExp, string][] = [
  [/Edg(?:e|A|iOS)?\//, "Edge"],
  [/OPR\/|OPT\//, "Opera"],
  [/SamsungBrowser\//, "Samsung Internet"],
  [/Firefox\/|FxiOS\//, "Firefox"],
  [/Chrome\/|CriOS\//, "Chrome"],
  [/Version\/.*Safari\//, "Safari"],
];

/**
 * "iPhone · Safari" from a user agent. Only names from the lists above come out, never the header's own text.
 * An app on the iPhone's Home Screen names no browser, so it is just "iPhone"; an iPad's Safari introduces itself as a Mac.
 */
export function deviceName(userAgent: string | null | undefined): string {
  const find = (names: [RegExp, string][]) => names.find(([pattern]) => pattern.test(userAgent ?? ""))?.[1];
  return [find(systems), find(browsers)].filter(Boolean).join(" · ") || "Nieznane urządzenie";
}
