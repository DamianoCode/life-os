import { StrokeIcon } from "@/app/icons";

export function CheckIcon({ size = 16 }: { size?: number }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false"
      fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="m5.5 12.5 4 4 9-9" />
    </svg>
  );
}

export function ChevronIcon() {
  return <StrokeIcon size={18} className="icon task-row-chevron"><path d="m6 9 6 6 6-6" /></StrokeIcon>;
}

/** A sheet with lines: the task has a note. */
export function NoteIcon({ size = 14 }: { size?: number }) {
  return <StrokeIcon size={size}><path d="M5.5 4.5h13v15h-13zM8.5 9h7M8.5 12.5h7M8.5 16h4" /></StrokeIcon>;
}

/** Ticked lines: the progress of the steps. */
export function StepsIcon({ size = 14 }: { size?: number }) {
  return <StrokeIcon size={size}><path d="m4 7 1.5 1.5L8 5.5M4 16l1.5 1.5L8 14.5M12 7h8M12 16h8" /></StrokeIcon>;
}
