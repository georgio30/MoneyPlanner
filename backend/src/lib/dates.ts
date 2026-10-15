// Calendar dates are handled as 'YYYY-MM-DD' strings and computed in UTC so
// server/browser timezones can never shift a transaction to another day.

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export type Frequency = 'weekly' | 'monthly' | 'quarterly' | 'yearly';
export const FREQUENCIES: readonly Frequency[] = ['weekly', 'monthly', 'quarterly', 'yearly'];

export function isValidDate(s: string): boolean {
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1900 || y > 2200 || mo < 1 || mo > 12) return false;
  return d >= 1 && d <= daysInMonthOf(y, mo);
}

function parse(s: string): Date {
  return new Date(`${s}T00:00:00Z`);
}

function format(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Today's date in the server's local timezone. */
export function today(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function addDays(s: string, days: number): string {
  const d = parse(s);
  d.setUTCDate(d.getUTCDate() + days);
  return format(d);
}

/** Whole days from a to b (positive when b is later). */
export function daysBetween(a: string, b: string): number {
  return Math.round((parse(b).getTime() - parse(a).getTime()) / 86_400_000);
}

export function daysInMonthOf(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** 'YYYY-MM' for a date. */
export function monthOf(s: string): string {
  return s.slice(0, 7);
}

export function daysInMonth(month: string): number {
  return daysInMonthOf(Number(month.slice(0, 4)), Number(month.slice(5, 7)));
}

/** First and last day of a 'YYYY-MM' month. */
export function monthRange(month: string): { start: string; end: string } {
  return { start: `${month}-01`, end: `${month}-${String(daysInMonth(month)).padStart(2, '0')}` };
}

export function addMonthsToMonth(month: string, n: number): string {
  const total = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

/**
 * Adds months keeping the intended day of month: a bill anchored on the 31st
 * falls on Feb 28/29, then back on Mar 31 (not drifting to the 28th forever).
 */
export function addMonths(s: string, n: number, anchorDay?: number): string {
  const month = addMonthsToMonth(monthOf(s), n);
  const day = Math.min(anchorDay ?? Number(s.slice(8, 10)), daysInMonth(month));
  return `${month}-${String(day).padStart(2, '0')}`;
}

/** The occurrence after `s` for a recurring schedule. */
export function nextOccurrence(s: string, frequency: Frequency, anchorDay?: number): string {
  switch (frequency) {
    case 'weekly':
      return addDays(s, 7);
    case 'monthly':
      return addMonths(s, 1, anchorDay);
    case 'quarterly':
      return addMonths(s, 3, anchorDay);
    case 'yearly':
      return addMonths(s, 12, anchorDay);
  }
}

/** All occurrences of a schedule from `first` up to and including `until`. */
export function occurrencesUntil(first: string, frequency: Frequency, until: string, anchorDay?: number, max = 1000): string[] {
  const out: string[] = [];
  let d = first;
  while (d <= until && out.length < max) {
    out.push(d);
    d = nextOccurrence(d, frequency, anchorDay);
  }
  return out;
}
