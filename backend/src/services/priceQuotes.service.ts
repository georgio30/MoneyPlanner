import type { RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import { fromCents, toCents } from '../lib/money.js';

export function serializeQuote(q: RowDataPacket) {
  return {
    id: q.id,
    planned_purchase_id: q.planned_purchase_id,
    store: q.store,
    price: fromCents(toCents(q.price)),
    shipping: fromCents(toCents(q.shipping)),
    currency: q.currency,
    base_total: fromCents(toCents(q.base_total)),
    url: q.url,
    observed_on: q.observed_on,
  };
}

/**
 * The current price at each store (its most recent quote), grouped by
 * purchase and sorted cheapest first by total cost in base currency.
 */
export async function latestQuotesByPurchase(userId: number, purchaseId?: number): Promise<Map<number, RowDataPacket[]>> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT * FROM (
       SELECT q.*, ROW_NUMBER() OVER (
                PARTITION BY q.planned_purchase_id, q.store
                ORDER BY q.observed_on DESC, q.id DESC) AS rn
       FROM price_quotes q
       WHERE q.user_id = ? ${purchaseId ? 'AND q.planned_purchase_id = ?' : ''}
     ) latest
     WHERE rn = 1
     ORDER BY planned_purchase_id, base_total, store`,
    purchaseId ? [userId, purchaseId] : [userId],
  );
  const map = new Map<number, RowDataPacket[]>();
  for (const r of rows) {
    const list = map.get(r.planned_purchase_id) ?? [];
    list.push(r);
    map.set(r.planned_purchase_id, list);
  }
  return map;
}
