import { badRequest } from './http.js';
import { toCents, type Cents } from './money.js';
import { isValidDate } from './dates.js';
import { isSupportedCurrency } from './currencies.js';

// Small, dependency-free validators. Each one either returns a clean value or
// throws a 400 HttpError with a message the UI can show directly.

type Body = Record<string, unknown>;

/** Largest amount that fits DECIMAL(12,2) with headroom; per-row values are far smaller. */
export const MAX_AMOUNT_CENTS = 99_999_999_99; // 99,999,999.99

export function body(req: { body?: unknown }): Body {
  const b = req.body;
  return b && typeof b === 'object' && !Array.isArray(b) ? (b as Body) : {};
}

export function requiredString(b: Body, key: string, max: number): string {
  const v = b[key];
  if (typeof v !== 'string' || !v.trim()) throw badRequest(`${key} is required`);
  const s = v.trim();
  if (s.length > max) throw badRequest(`${key} must be at most ${max} characters`);
  return s;
}

export function optionalString(b: Body, key: string, max: number): string | null {
  const v = b[key];
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string') throw badRequest(`${key} must be a string`);
  const s = v.trim();
  if (s.length > max) throw badRequest(`${key} must be at most ${max} characters`);
  return s || null;
}

/** A positive money amount, accepted as a number or numeric string, returned in cents. */
export function requiredAmount(b: Body, key: string, { allowZero = false, allowNegative = false } = {}): Cents {
  const v = b[key];
  if (typeof v !== 'number' && typeof v !== 'string') throw badRequest(`${key} must be a number`);
  let cents: Cents;
  try {
    cents = toCents(v);
  } catch {
    throw badRequest(`${key} must be a number`);
  }
  if (!allowNegative && cents < 0) throw badRequest(`${key} must be positive`);
  if (!allowZero && cents === 0) throw badRequest(`${key} must be greater than 0`);
  if (Math.abs(cents) > MAX_AMOUNT_CENTS) throw badRequest(`${key} is too large`);
  return cents;
}

export function optionalAmount(b: Body, key: string): Cents | null {
  const v = b[key];
  if (v === undefined || v === null || v === '') return null;
  return requiredAmount(b, key);
}

export function requiredDate(b: Body, key: string): string {
  const v = b[key];
  if (typeof v !== 'string' || !isValidDate(v)) throw badRequest(`${key} must be a valid date (YYYY-MM-DD)`);
  return v;
}

export function optionalDate(b: Body, key: string): string | null {
  const v = b[key];
  if (v === undefined || v === null || v === '') return null;
  return requiredDate(b, key);
}

export function requiredEnum<T extends string>(b: Body, key: string, allowed: readonly T[]): T {
  const v = b[key];
  if (typeof v !== 'string' || !allowed.includes(v as T)) {
    throw badRequest(`${key} must be one of: ${allowed.join(', ')}`);
  }
  return v as T;
}

export function optionalEnum<T extends string>(b: Body, key: string, allowed: readonly T[], fallback: T): T {
  return b[key] === undefined || b[key] === null ? fallback : requiredEnum(b, key, allowed);
}

export function optionalId(b: Body, key: string): number | null {
  const v = b[key];
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n <= 0) throw badRequest(`${key} must be a valid id`);
  return n;
}

export function optionalBoolean(b: Body, key: string, fallback: boolean): boolean {
  const v = b[key];
  if (v === undefined || v === null) return fallback;
  if (typeof v !== 'boolean') throw badRequest(`${key} must be true or false`);
  return v;
}

export function optionalInt(b: Body, key: string, min: number, max: number, fallback: number): number {
  const v = b[key];
  if (v === undefined || v === null || v === '') return fallback;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw badRequest(`${key} must be a whole number from ${min} to ${max}`);
  return n;
}

export function currency(b: Body, key: string, fallback: string): string {
  const v = b[key];
  if (v === undefined || v === null || v === '') return fallback;
  if (typeof v !== 'string' || !isSupportedCurrency(v.toUpperCase())) throw badRequest(`${key} is not a supported currency`);
  return v.toUpperCase();
}

/** Positive decimal exchange rate as a string with up to 8 decimals, or null when absent. */
export function optionalRate(b: Body, key: string): string | null {
  const v = b[key];
  if (v === undefined || v === null || v === '') return null;
  const s = typeof v === 'number' ? v.toFixed(8) : typeof v === 'string' ? v.trim() : '';
  if (!/^\d{1,10}(\.\d{1,12})?$/.test(s) || Number(s) <= 0) throw badRequest(`${key} must be a positive number`);
  return s;
}

/** Only http(s) URLs: blocks javascript:/data: links that would become XSS when rendered as href. */
export function optionalUrl(b: Body, key: string): string | null {
  const s = optionalString(b, key, 500);
  if (!s) return null;
  let url: URL;
  try {
    url = new URL(s);
  } catch {
    throw badRequest(`${key} must be a valid URL`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw badRequest(`${key} must start with http:// or https://`);
  return url.toString();
}

/** Route `:id` parameter as a positive integer. */
export function idParam(req: { params: Record<string, string | string[] | undefined> }, key = 'id'): number {
  const raw = req.params[key];
  const n = typeof raw === 'string' ? Number(raw) : NaN;
  if (!Number.isSafeInteger(n) || n <= 0) throw badRequest(`Invalid ${key}`);
  return n;
}

// --- query-string helpers ---------------------------------------------------

export function queryString(q: unknown): string | undefined {
  return typeof q === 'string' && q !== '' ? q : undefined;
}

export function queryMonth(q: unknown): string | undefined {
  const s = queryString(q);
  if (s === undefined) return undefined;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) throw badRequest('month must be YYYY-MM');
  return s;
}

export function queryDate(q: unknown, key: string): string | undefined {
  const s = queryString(q);
  if (s === undefined) return undefined;
  if (!isValidDate(s)) throw badRequest(`${key} must be a valid date (YYYY-MM-DD)`);
  return s;
}

export function queryInt(q: unknown, key: string, min: number, max: number, fallback: number): number {
  const s = queryString(q);
  if (s === undefined) return fallback;
  const n = Number(s);
  if (!Number.isInteger(n) || n < min || n > max) throw badRequest(`${key} must be from ${min} to ${max}`);
  return n;
}
