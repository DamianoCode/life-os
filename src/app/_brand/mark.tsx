export function Mark() {
  return (
    <svg className="brand-mark" viewBox="0 0 32 32" width="32" height="32" aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="9" fill="currentColor" />
      <path d="M8 15.5 16 9l8 6.5" fill="none" stroke="var(--brand-mark-ink)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M9 22h3l2-4 3 7 2.5-5H23" fill="none" stroke="var(--brand-mark-accent)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
