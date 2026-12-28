import type { Page } from "@playwright/test";

/**
 * The states a screen is measured in. All but the first are put on every element at once, which finds the same colors as
 * going through the elements one by one, in a fraction of the time.
 */
export const contrastStates = ["rest", "hover", "focus", "disabled"] as const;
export type ContrastState = (typeof contrastStates)[number];

/**
 * Measures the contrast of what is really on the screen: every visible text (also a field's value and `placeholder`)
 * against the background under it, and the borders of fields, icons and focus rings against theirs. Backgrounds and
 * `opacity` are put together from the element's ancestors. Returns one line for every color pair that is too weak:
 * under 4.5:1 for text, under 3:1 for large text, icons, borders and focus rings (WCAG 1.4.3 and 1.4.11). Leaves the
 * page changed, so a test measures last.
 */
export function weakContrast(page: Page, state: ContrastState = "rest"): Promise<string[]> {
  return page.evaluate((state) => {
    type Color = [number, number, number, number];
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    const known = new Map<string, Color>();
    const parse = (css: string): Color => {
      let color = known.get(css);
      if (!color) {
        context.clearRect(0, 0, 1, 1);
        context.fillStyle = css;
        context.fillRect(0, 0, 1, 1);
        const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
        known.set(css, color = [r, g, b, a / 255]);
      }
      return color;
    };
    const over = ([r, g, b, a]: Color, [br, bg, bb]: Color, opacity = 1): Color => {
      const alpha = a * opacity;
      return [r * alpha + br * (1 - alpha), g * alpha + bg * (1 - alpha), b * alpha + bb * (1 - alpha), 1];
    };
    const luminance = (color: Color) => {
      const [r, g, b] = color.slice(0, 3).map((value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (one: Color, two: Color) => {
      const [light, dark] = [luminance(one), luminance(two)].sort((a, b) => b - a);
      return (light + 0.05) / (dark + 0.05);
    };
    const hex = (color: Color) => `#${color.slice(0, 3).map((value) => Math.round(value).toString(16).padStart(2, "0")).join("")}`;

    /** `color` drawn in `element`, and the background under it, both as they end up on the screen. */
    const onScreen = (element: Element, color: string): [Color, Color] => {
      const chain: Element[] = [];
      const { left, top, width, height } = element.getBoundingClientRect();
      const [x, y] = [left + width / 2, top + height / 2];
      for (let at: Element | null = element; at; at = at.parentElement) {
        // A label may stand outside the element it belongs to, on what is behind both. What a box
        // scrolls is in it, also while it is out of sight.
        const box = at.getBoundingClientRect();
        const under = at === element || at === document.body || at === document.documentElement
          || getComputedStyle(at).overflowY !== "visible" || (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom);
        if (under) chain.unshift(at);
      }
      let background: Color = parse(getComputedStyle(document.body).backgroundColor);
      const groups: { opacity: number; backdrop: Color }[] = [];
      for (const at of chain) {
        const style = getComputedStyle(at);
        if (Number(style.opacity) < 1) groups.push({ opacity: Number(style.opacity), backdrop: background });
        background = over(parse(style.backgroundColor), background);
      }
      let shown = over(parse(color), background);
      for (const { opacity, backdrop } of groups.reverse()) {
        shown = over(shown, backdrop, opacity);
        background = over(background, backdrop, opacity);
      }
      return [shown, background];
    };
    const visible = (element: Element) => {
      const { width, height } = element.getBoundingClientRect();
      if (width <= 1.5 || height <= 1.5 || !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
      // Something for screen readers only is a one-pixel box that cuts off what is in it.
      for (let at = element.parentElement; at; at = at.parentElement) {
        const box = at.getBoundingClientRect();
        if ((box.width <= 1.5 || box.height <= 1.5) && getComputedStyle(at).overflow !== "visible") return false;
      }
      return true;
    };

    const weak = new Set<string>();
    const check = (what: string, element: Element, [shown, background]: [Color, Color], least: number) => {
      const contrast = ratio(shown, background);
      if (contrast >= least - 0.005) return;
      const name = [element, element.parentElement].map((at) => at && `${at.tagName.toLowerCase()}${[...at.classList].map((item) => `.${item}`).join("")}`)
        .reverse().join(" > ");
      weak.add(`${what} ${contrast.toFixed(2)}:1 (${hex(shown)} na ${hex(background)}) ${name}`);
    };
    const leastForText = ({ fontSize, fontWeight }: CSSStyleDeclaration) => {
      const size = Number.parseFloat(fontSize);
      return size >= 24 || (size >= 18.66 && Number(fontWeight) >= 700) ? 3 : 4.5;
    };

    if (state === "hover") {
      const copyHover = (rules: CSSRuleList, into: CSSStyleSheet | CSSGroupingRule) => {
        for (let index = rules.length - 1; index >= 0; index -= 1) {
          const rule = rules[index];
          if (rule instanceof CSSStyleRule && rule.selectorText.includes(":hover")) {
            into.insertRule(rule.cssText.replaceAll(":hover", ":is(:hover, [data-measured])"), index + 1);
          }
          // Hover styles of devices with a mouse apply here whatever the emulated device says.
          else if (rule instanceof CSSGroupingRule) copyHover(rule.cssRules, rule);
        }
      };
      for (const sheet of document.styleSheets) copyHover(sheet.cssRules, sheet);
      for (const element of document.body.querySelectorAll("*")) element.setAttribute("data-measured", "");
    }
    if (state === "disabled") {
      for (const control of document.querySelectorAll<HTMLButtonElement>("button, input, select, textarea")) control.disabled = true;
    }
    // Colors as they settle, not somewhere on the way.
    const still = document.createElement("style");
    still.textContent = "*, *::before, *::after { transition: none !important; animation: none !important; }";
    document.head.append(still);

    if (state === "focus") {
      for (const control of document.querySelectorAll<HTMLElement>("a[href], button, input, select, textarea, summary")) {
        if (!visible(control)) continue;
        control.focus({ preventScroll: true });
        if (document.activeElement !== control || !control.matches(":focus-visible")) continue;
        // The ring may stand on what the control is in (a day of the calendar) or, for a covered input, on the element drawn in its place.
        const rings = [control, control.nextElementSibling, control.closest(".cal-cell")].filter((at) => at !== null)
          .filter((at) => getComputedStyle(at).outlineStyle !== "none" && Number.parseFloat(getComputedStyle(at).outlineWidth) >= 2);
        if (rings.length === 0) weak.add(`fokus bez obrysu ${control.tagName.toLowerCase()}.${control.className}`);
        for (const ring of rings) check("fokus", ring, onScreen(ring.parentElement!, getComputedStyle(ring).outlineColor), 3);
      }
      return [...weak];
    }

    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const element = texts.currentNode.parentElement!;
      if (!texts.currentNode.textContent?.trim() || element.closest("script, style, option") || !visible(element)) continue;
      const style = getComputedStyle(element);
      check("tekst", element, onScreen(element, style.color), leastForText(style));
    }
    for (const field of document.querySelectorAll<HTMLInputElement>("input:not([type=hidden], [type=checkbox], [type=radio]), select, textarea")) {
      if (!visible(field)) continue;
      const style = getComputedStyle(field);
      check("pole", field, onScreen(field, style.color), leastForText(style));
      if (field.placeholder) {
        const placeholder = getComputedStyle(field, "::placeholder");
        const color = parse(placeholder.color);
        check("placeholder", field, onScreen(field, `rgb(${color[0]} ${color[1]} ${color[2]} / ${color[3] * Number(placeholder.opacity)})`), leastForText(style));
      }
      if (Number.parseFloat(style.borderTopWidth) > 0 && parse(style.borderTopColor)[3] > 0) {
        check("obrys", field, onScreen(field.parentElement!, style.borderTopColor), 3);
      }
    }
    for (const shape of document.querySelectorAll<SVGElement>("svg :is(path, circle, rect, polyline, line)")) {
      // The mark carries its own background, and a jar is told by its outline.
      const drawing = shape.closest("svg")!;
      if (drawing.matches(".brand-mark") || (drawing.matches(".goal-jar") && !shape.matches(".goal-jar-outline")) || !visible(drawing)) continue;
      const style = getComputedStyle(shape);
      // A filled shape with an edge is seen by the stronger of the two.
      const pairs = [style.stroke, style.fill].filter((color) => color !== "none" && parse(color)[3] > 0).map((color) => onScreen(drawing, color));
      pairs.sort((a, b) => ratio(...b) - ratio(...a));
      if (pairs[0]) check("ikona", drawing, pairs[0], 3);
    }
    return [...weak];
  }, state);
}
