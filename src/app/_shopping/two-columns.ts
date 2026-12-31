/**
 * Where the second column of a list in sections starts, on a wide screen: the index of its first section, or `null` when
 * there is nothing to divide. Sections stay whole and in order, so a list in shop order is still read (and tabbed
 * through) that way: down the first column, then down the second. The taller column is as short as it can be; of equal
 * splits the first column gets more. Sections without rows take no room. Give it every row that may come back to a
 * section (bought items too), so that ticking one off changes nothing.
 */
export function secondColumnStart(rowCounts: readonly number[]): number | null {
  // A heading takes about as much room as a row.
  const heights = rowCounts.map((rows) => rows > 0 ? rows + 1 : 0);
  const total = heights.reduce((sum, height) => sum + height, 0);
  let best: { start: number; tallest: number } | null = null;
  let first = 0;
  for (let start = 1; start < heights.length; start += 1) {
    first += heights[start - 1];
    if (first === 0 || first === total) continue;
    const tallest = Math.max(first, total - first);
    if (!best || tallest <= best.tallest) best = { start, tallest };
  }
  return best?.start ?? null;
}
