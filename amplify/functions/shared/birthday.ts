/** Birthday arithmetic on 'MM-DD' strings. Pure, no AWS imports. All dates are UTC calendar days. */
const DAY_MS = 86_400_000;

export const isLeapYear = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** The day a birthday is kept in a given year. A 02-29 birthday is kept on 02-28 in years without a leap day. */
function occurrence(year: number, mmdd: string): number {
  const month = Number(mmdd.slice(0, 2));
  let day = Number(mmdd.slice(3, 5));
  if (month === 2 && day === 29 && !isLeapYear(year)) day = 28;
  return Date.UTC(year, month - 1, day);
}

/** Whole days from `now` (its UTC date) to the next occurrence of the birthday. Today is 0. */
export function daysUntilBirthday(mmdd: string, now: Date): number {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  for (const year of [now.getUTCFullYear(), now.getUTCFullYear() + 1]) {
    const t = occurrence(year, mmdd);
    if (t >= today) return Math.round((t - today) / DAY_MS);
  }
  /* istanbul ignore next: the next year always qualifies */
  throw new Error('unreachable');
}
