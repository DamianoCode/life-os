import type { ReactNode } from "react";
import type { CategoryCode } from "@/modules/budget/plan";

/** One stroke family for the whole app: 24px grid, 1.8 stroke, round joins. */
export function StrokeIcon({ children, size = 20, className = "icon" }: { children: ReactNode; size?: number; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false"
      fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  );
}

export type ModuleId = "pulpit" | "kalendarz" | "zadania" | "budzet" | "przepisy" | "jadlospis" | "zakupy" | "zapasy";

const modulePaths: Record<ModuleId, ReactNode> = {
  pulpit: <path d="M4 4.5h7v7H4zM13 4.5h7v4h-7zM13 10.5h7v9h-7zM4 13.5h7v6H4z" />,
  kalendarz: <path d="M4.5 6.5h15v13h-15zM4.5 10.5h15M8.5 4.5v4M15.5 4.5v4M8 14.5h1.5M11.25 14.5h1.5M14.5 14.5H16" />,
  zadania: <path d="M4.5 6.5 6 8l2.5-3M4.5 13.5 6 15l2.5-3M11.5 7h8M11.5 14h8M11.5 19h5" />,
  budzet: <path d="M3.5 8.5h17v11h-17zM3.5 8.5l2.5-4h12l2.5 4M15 14h2.5" />,
  przepisy: <path d="M5 20.5h14M6.5 20.5c-1.5-2.5-2-5-2-8h15c0 3-.5 5.5-2 8M9 9c0-2 1.5-2 1.5-4M13.5 9c0-2 1.5-2 1.5-4" />,
  jadlospis: <path d="M4.5 6.5h15v13h-15zM4.5 10.5h15M8.5 4.5v4M15.5 4.5v4M8 14h2M14 14h2M8 17h2" />,
  zakupy: <path d="M4.5 9h15l-1.3 9.2a1.5 1.5 0 0 1-1.5 1.3H7.3a1.5 1.5 0 0 1-1.5-1.3zM8.5 9V7.5a3.5 3.5 0 0 1 7 0V9M10 13.5l1.5 1.5 2.5-3" />,
  zapasy: <path d="M8.5 3.5h7v3h-7zM7.5 6.5h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-10a2 2 0 0 1 2-2zM5.5 11h13M5.5 16h13" />,
};

export function ModuleIcon({ module, size }: { module: ModuleId; size?: number }) {
  return <StrokeIcon size={size}>{modulePaths[module]}</StrokeIcon>;
}

const categoryPaths: Record<CategoryCode, ReactNode> = {
  housing: <path d="M4 11 12 4.5 20 11M6.5 9v10.5h11V9M10 19.5v-5h4v5" />,
  bills: <path d="M13 3.5 6 13.5h5.5L10.5 20.5 18 10.5h-5.5z" />,
  food: <path d="M4.5 9.5h15l-1.6 9.2a1.5 1.5 0 0 1-1.5 1.3H7.6a1.5 1.5 0 0 1-1.5-1.3zM8.5 9.5 11 4.5M15.5 9.5 13 4.5M9.5 13v3.5M14.5 13v3.5" />,
  transport: <path d="M5 16.5V9.8L7 5.5h10l2 4.3v6.7M5 16.5h14M5 16.5v2.5M19 16.5v2.5M5 11.5h14M8 14h1M15 14h1" />,
  other: <path d="M4.5 8 12 4.5 19.5 8v8.5L12 20l-7.5-3.5zM4.5 8 12 11.5 19.5 8M12 11.5V20" />,
};

export function CategoryIcon({ category, size = 18 }: { category: CategoryCode; size?: number }) {
  return <StrokeIcon size={size}>{categoryPaths[category]}</StrokeIcon>;
}

/** Category glyph on its own tinted chip; the hue comes from `--cat-<code>` tokens. */
export function CategoryChip({ category, size = "md" }: { category: CategoryCode; size?: "sm" | "md" }) {
  return (
    <span className={`category-chip category-chip-${size}`} data-category={category} aria-hidden="true">
      <CategoryIcon category={category} size={size === "sm" ? 15 : 18} />
    </span>
  );
}

/** Two arrows in a circle: the mark of a repeating event or task. */
export function RepeatIcon({ size = 14 }: { size?: number }) {
  return <StrokeIcon size={size}><path d="M19 9.5A7.5 7.5 0 0 0 5.6 7.6M5 4.5v3.5h3.5M5 14.5a7.5 7.5 0 0 0 13.4 1.9M19 19.5V16h-3.5" /></StrokeIcon>;
}
