// All money arithmetic happens in integer cents so sums never drift
// (0.1 + 0.2 !== 0.3 in floating point). MySQL DECIMAL values arrive as
// strings and are parsed digit-by-digit, never through parseFloat.

export type Cents = number;

const DECIMAL_RE = /^(-)?(\d+)(?:\.(\d+))?$/;

/** Parses a DECIMAL string or a number into integer cents (half-up rounding). */
export function toCents(value: string | number | null | undefined): Cents {
  if (value === null || value === undefined || value === '') return 0;
  const text = typeof value === 'number' ? numberToPlainString(value) : value.trim();
  const m = DECIMAL_RE.exec(text);
  if (!m) throw new Error(`Invalid money value: ${value}`);
  const [, sign, whole = '0', frac = ''] = m;
  let cents = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  if (Number(frac[2] ?? '0') >= 5) cents += 1;
  return sign ? -cents : cents;
}

/** Converts cents back to a number with exactly 2 decimals (for JSON responses). */
export function fromCents(cents: Cents): number {
  return Math.round(cents) / 100;
}

/** Converts cents to a DECIMAL string for SQL parameters, e.g. 12345 -> "123.45". */
export function centsToDecimal(cents: Cents): string {
  const abs = Math.abs(Math.round(cents));
  const s = `${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
  return cents < 0 ? `-${s}` : s;
}

/** Sums money values without floating point drift. */
export function sumCents(values: Iterable<string | number | null | undefined>): Cents {
  let total = 0;
  for (const v of values) total += toCents(v);
  return total;
}

/**
 * Multiplies cents by an exchange rate (DECIMAL string or number) and rounds
 * half-up to the nearest cent. The rate is scaled to an integer first so the
 * product stays exact for realistic magnitudes.
 */
export function convertCents(cents: Cents, rate: string | number): Cents {
  const text = typeof rate === 'number' ? numberToPlainString(rate) : rate.trim();
  const m = DECIMAL_RE.exec(text);
  if (!m || m[1]) throw new Error(`Invalid exchange rate: ${rate}`);
  const frac = (m[3] ?? '').slice(0, 8).padEnd(8, '0');
  const scaled = BigInt(m[2] ?? '0') * 100_000_000n + BigInt(frac);
  const product = BigInt(Math.round(cents)) * scaled;
  const negative = product < 0n;
  const abs = negative ? -product : product;
  const rounded = (abs + 50_000_000n) / 100_000_000n;
  return Number(negative ? -rounded : rounded);
}

/** Percentage (0-100+) of part over whole, rounded to one decimal. */
export function percentOf(part: Cents, whole: Cents): number {
  if (whole <= 0) return part > 0 ? 100 : 0;
  return Math.round((part / whole) * 1000) / 10;
}

function numberToPlainString(n: number): string {
  if (!Number.isFinite(n)) throw new Error(`Invalid money value: ${n}`);
  // toFixed(8) avoids exponent notation for tiny/large values and keeps enough
  // precision to round correctly to cents.
  return n.toFixed(8);
}

/** Human-readable amount for notification text, e.g. "$1,234.50" or "€99.00". */
export function formatMoney(cents: Cents, currency: string): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(fromCents(cents));
}
