const isoDate = /^\d{4}-\d{2}-\d{2}$/;

/** Parses an ISO calendar day to its UTC midnight; throws RangeError for anything else. */
export function parseIsoDay(day: string): Date {
  if (!isoDate.test(day)) throw new RangeError(`Expected ISO date YYYY-MM-DD, got ${JSON.stringify(day)}`);
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== day) {
    throw new RangeError(`Invalid calendar date ${JSON.stringify(day)}`);
  }
  return date;
}

/** Adds whole days to an ISO calendar day using UTC arithmetic. */
export function addDays(day: string, days: number): string {
  const date = parseIsoDay(day);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
