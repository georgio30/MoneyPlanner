import type { RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import { HttpError } from '../lib/http.js';
import { convertCents, type Cents } from '../lib/money.js';
import { getBaseCurrency } from './users.service.js';

const CACHE_HOURS = 12;
const PROVIDER_URL = 'https://api.frankfurter.dev/v1/latest';

/**
 * Rate to convert 1 unit of `from` into `to`, as a DECIMAL string.
 * Uses the shared cache when fresh, otherwise refreshes from the ECB feed,
 * falling back to a stale cached rate if the provider is unreachable.
 */
export async function getRate(from: string, to: string): Promise<string> {
  if (from === to) return '1';

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT rate, fetched_at > NOW() - INTERVAL ? HOUR AS fresh
     FROM exchange_rates WHERE base_currency = ? AND quote_currency = ?`,
    [CACHE_HOURS, from, to],
  );
  const cached = rows[0];
  if (cached?.fresh) return cached.rate as string;

  if (process.env.FX_PROVIDER !== 'off') {
    try {
      const rates = await fetchRates(from);
      const rate = rates[to];
      if (rate) return rate;
    } catch (err) {
      console.warn(`Exchange rate refresh failed for ${from}: ${(err as Error).message}`);
    }
  }

  if (cached) return cached.rate as string;
  throw new HttpError(503, `No exchange rate available for ${from} → ${to}. Enter the rate manually.`);
}

async function fetchRates(base: string): Promise<Record<string, string>> {
  const res = await fetch(`${PROVIDER_URL}?base=${encodeURIComponent(base)}`, {
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as { date?: string; rates?: Record<string, number> };
  if (!data.rates || !data.date) throw new Error('Unexpected response');

  const rates: Record<string, string> = {};
  const values: (string | number)[][] = [];
  for (const [quote, value] of Object.entries(data.rates)) {
    if (!/^[A-Z]{3}$/.test(quote) || !(value > 0)) continue;
    rates[quote] = value.toFixed(8);
    values.push([base, quote, rates[quote], data.date]);
  }
  if (values.length) {
    await pool.query(
      `INSERT INTO exchange_rates (base_currency, quote_currency, rate, rate_date) VALUES ?
       ON DUPLICATE KEY UPDATE rate = VALUES(rate), rate_date = VALUES(rate_date), fetched_at = NOW()`,
      [values],
    );
  }
  return rates;
}

export interface Conversion {
  currency: string;
  fxRate: string;
  baseCents: Cents;
}

/**
 * Converts an amount entered in `currency` to the user's base currency.
 * An explicit rate (entered by the user) wins over the reference rate.
 */
export async function toBase(userId: number, currency: string, cents: Cents, explicitRate?: string | null): Promise<Conversion> {
  const base = await getBaseCurrency(userId);
  const fxRate = currency === base ? '1' : (explicitRate ?? (await getRate(currency, base)));
  return { currency, fxRate, baseCents: convertCents(cents, fxRate) };
}
