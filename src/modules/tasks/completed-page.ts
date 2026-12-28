/** "Ukończone" shows the newest tasks in pages of this size; `?ukonczone=` asks for more (works without JavaScript). */
export const completedPageSize = 30;
/** Above any real list, only so that a made-up number does not reach the query. */
const maxCompletedShown = 30_000;

/** `?ukonczone=` rounded up to whole pages; anything that is not a larger number is one page. */
export function completedShown(value: string | undefined): number {
  const asked = /^\d{1,9}$/.test(value ?? "") ? Number(value) : 0;
  return Math.min(maxCompletedShown, Math.max(1, Math.ceil(asked / completedPageSize)) * completedPageSize);
}
