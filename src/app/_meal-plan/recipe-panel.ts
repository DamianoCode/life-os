/** The recipes beside the week, folded away or not. A cookie, so the server already sends the week at its right width. */
export const recipePanelCookie = "life-os-panel-przepisow";
const folded = "zwiniety";

export const isRecipePanelFolded = (value: string | undefined) => value === folded;

/** The `document.cookie` line that remembers the choice on this device (400 days is the longest browsers allow). */
export const recipePanelCookieLine = (isFolded: boolean, https: boolean) =>
  `${recipePanelCookie}=${isFolded ? folded : ""}; path=/jadlospis; max-age=${isFolded ? 400 * 24 * 60 * 60 : 0}; samesite=lax${https ? "; secure" : ""}`;
