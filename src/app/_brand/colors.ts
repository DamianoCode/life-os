// DESIGN.md: the Life OS mark is a leaf tile with a roof in forest green and a pulse in deep green (`Mark` in
// app-shell.tsx); the frame is forest green on warm paper. Icons and the manifest have no CSS variables, so the
// colours are written out here.
export const brandColors = { leaf: "#b9dc8f", ink: "#1c3a30", accent: "#285446", shell: "#1c3a30", canvas: "#f3f4ef" } as const;
/** `theme-color` for each theme: the frame (`--shell` in globals.css). The icons and the manifest are the same in both. */
export const frameColors = { light: brandColors.shell, dark: "#11291f" } as const;
