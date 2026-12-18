import { ImageResponse } from "next/og";
import { brandColors } from "./colors";

/**
 * `tile`: the mark as in the app, a rounded tile on a transparent background (browser tab, "any" icons).
 * `full`: an opaque full-bleed leaf square with the mark in its middle, for icons the system crops itself
 * (Android `maskable`: the safe zone is the central 80%; the iOS home screen rounds the corners).
 */
export type IconShape = "tile" | "full";

function MarkLines({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32">
      <path d="M8 15.5 16 9l8 6.5" fill="none" stroke={brandColors.ink} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M9 22h3l2-4 3 7 2.5-5H23" fill="none" stroke={brandColors.accent} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function appIcon(size: number, shape: IconShape) {
  // The tile's lines fill the tile like the 32px mark; in `full` they stay inside the maskable safe zone.
  const lines = shape === "tile" ? size : Math.round(size * 0.78);
  return new ImageResponse(
    (
      <div style={{
        width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center",
        background: brandColors.leaf, borderRadius: shape === "tile" ? Math.round(size * 9 / 32) : 0,
      }}>
        <MarkLines size={lines} />
      </div>
    ),
    { width: size, height: size },
  );
}

/** The installed app's icons, served by `src/app/ikony/[plik]/route.ts` and listed in `src/app/manifest.ts`. */
export const manifestIcons = {
  "192.png": { size: 192, shape: "tile", purpose: "any" },
  "512.png": { size: 512, shape: "tile", purpose: "any" },
  "maskable-512.png": { size: 512, shape: "full", purpose: "maskable" },
} as const satisfies Record<string, { size: number; shape: IconShape; purpose: "any" | "maskable" }>;
