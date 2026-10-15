import type { Response } from 'express';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import type { AuthRequest } from '../middleware/auth.middleware.js';
import { uid } from '../middleware/auth.middleware.js';
import { badRequest, conflict, notFound } from '../lib/http.js';
import { centsToDecimal, fromCents, toCents, type Cents } from '../lib/money.js';
import { today } from '../lib/dates.js';
import {
  body, idParam, optionalAmount, optionalDate, optionalEnum, optionalId, optionalString, requiredEnum,
  requiredString, requiredAmount,
} from '../lib/validate.js';
import { assertCategory } from '../services/categories.service.js';
import { toBase, type Conversion } from '../services/fx.service.js';
import { getBaseCurrency } from '../services/users.service.js';
import { checkBudgetAlerts } from '../services/budgets.service.js';
import { latestQuotesByPurchase, serializeQuote } from '../services/priceQuotes.service.js';

const PRIORITIES = ['low', 'medium', 'high'] as const;

const SELECT = `SELECT p.id, p.name, p.estimated_cost, p.target_price, p.status, p.priority, p.notes,
                       p.target_date, p.category_id, c.name AS category_name, p.transaction_id
                FROM planned_purchases p
                LEFT JOIN categories c ON c.id = p.category_id`;

function serializePurchase(r: RowDataPacket) {
  return {
    id: r.id,
    name: r.name,
    estimated_cost: fromCents(toCents(r.estimated_cost)),
    target_price: r.target_price === null ? null : fromCents(toCents(r.target_price)),
    status: r.status,
    priority: r.priority,
    notes: r.notes,
    target_date: r.target_date,
    category_id: r.category_id,
    category_name: r.category_name,
    transaction_id: r.transaction_id,
  };
}

async function findPurchase(userId: number, id: number) {
  const [rows] = await pool.query<RowDataPacket[]>(`${SELECT} WHERE p.id = ? AND p.user_id = ?`, [id, userId]);
  if (!rows[0]) throw notFound('Planned purchase');
  return rows[0];
}

function parsePurchase(req: AuthRequest) {
  const b = body(req);
  return {
    name: requiredString(b, 'name', 150),
    estimatedCost: requiredAmount(b, 'estimated_cost'),
    targetPrice: optionalAmount(b, 'target_price'),
    targetDate: optionalDate(b, 'target_date'),
    priority: optionalEnum(b, 'priority', PRIORITIES, 'medium'),
    notes: optionalString(b, 'notes', 500),
    categoryId: optionalId(b, 'category_id'),
  };
}

export const listPlannedPurchases = async (req: AuthRequest, res: Response) => {
  const userId = uid(req);
  const [[rows], latest] = await Promise.all([
    pool.query<RowDataPacket[]>(
      `${SELECT}
       WHERE p.user_id = ?
       ORDER BY p.status = 'planned' DESC, FIELD(p.priority, 'high', 'medium', 'low'),
                p.target_date IS NULL, p.target_date, p.id DESC`,
      [userId],
    ),
    latestQuotesByPurchase(userId),
  ]);

  return res.json(
    rows.map((r) => {
      const quotes = latest.get(r.id) ?? [];
      const best = quotes[0] ?? null; // sorted cheapest first
      const estimated = toCents(r.estimated_cost);
      return {
        ...serializePurchase(r),
        store_count: quotes.length,
        best_quote: best ? serializeQuote(best) : null,
        // Positive when the best store price beats the original estimate.
        potential_savings: best ? fromCents(estimated - toCents(best.base_total)) : null,
      };
    }),
  );
};

export const getPlannedPurchase = async (req: AuthRequest, res: Response) => {
  const userId = uid(req);
  const id = idParam(req);
  const purchase = await findPurchase(userId, id);
  const [quotes] = await pool.query<RowDataPacket[]>(
    `SELECT * FROM price_quotes WHERE planned_purchase_id = ? AND user_id = ? ORDER BY observed_on DESC, id DESC`,
    [id, userId],
  );
  const latest = (await latestQuotesByPurchase(userId, id)).get(id) ?? [];
  return res.json({
    ...serializePurchase(purchase),
    quotes: quotes.map(serializeQuote),
    latest_quotes: latest.map(serializeQuote),
  });
};

export const createPlannedPurchase = async (req: AuthRequest, res: Response) => {
  const p = parsePurchase(req);
  await assertCategory(uid(req), p.categoryId, 'expense');
  const [result] = await pool.query<ResultSetHeader>(
    `INSERT INTO planned_purchases (user_id, name, estimated_cost, target_price, target_date, priority, notes, category_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      uid(req), p.name, centsToDecimal(p.estimatedCost), p.targetPrice === null ? null : centsToDecimal(p.targetPrice),
      p.targetDate, p.priority, p.notes, p.categoryId,
    ],
  );
  return res.status(201).json({ id: result.insertId });
};

export const updatePlannedPurchase = async (req: AuthRequest, res: Response) => {
  const id = idParam(req);
  const p = parsePurchase(req);
  await assertCategory(uid(req), p.categoryId, 'expense');
  const [result] = await pool.query<ResultSetHeader>(
    `UPDATE planned_purchases
     SET name = ?, estimated_cost = ?, target_price = ?, target_date = ?, priority = ?, notes = ?, category_id = ?
     WHERE id = ? AND user_id = ?`,
    [
      p.name, centsToDecimal(p.estimatedCost), p.targetPrice === null ? null : centsToDecimal(p.targetPrice),
      p.targetDate, p.priority, p.notes, p.categoryId, id, uid(req),
    ],
  );
  if (result.affectedRows === 0) throw notFound('Planned purchase');
  return res.json({ id });
};

/**
 * Status changes other than buying. "bought" is reached only through /buy so
 * every purchase is backed by an expense transaction.
 */
export const updatePlannedPurchaseStatus = async (req: AuthRequest, res: Response) => {
  const id = idParam(req);
  const status = requiredEnum(body(req), 'status', ['planned', 'cancelled'] as const);
  const purchase = await findPurchase(uid(req), id);
  if (purchase.status === 'bought') throw conflict('This item was already bought');

  await pool.query('UPDATE planned_purchases SET status = ? WHERE id = ? AND user_id = ?', [status, id, uid(req)]);
  return res.json({ id, status });
};

export const deletePlannedPurchase = async (req: AuthRequest, res: Response) => {
  const [result] = await pool.query<ResultSetHeader>('DELETE FROM planned_purchases WHERE id = ? AND user_id = ?', [
    idParam(req),
    uid(req),
  ]);
  if (result.affectedRows === 0) throw notFound('Planned purchase');
  return res.status(204).send();
};

/**
 * Records the purchase as an expense and marks the item bought, atomically.
 * The price is, in order of preference: a chosen store quote, an explicit
 * amount actually paid (base currency), or the estimated cost.
 */
export const buyPlannedPurchase = async (req: AuthRequest, res: Response) => {
  const userId = uid(req);
  const id = idParam(req);
  const b = body(req);
  const quoteId = optionalId(b, 'quote_id');
  const paid = optionalAmount(b, 'amount');
  const date = optionalDate(b, 'date') ?? today();

  const purchase = await findPurchase(userId, id);
  if (purchase.status !== 'planned') throw conflict('Purchase is not in planned status');

  let description = purchase.name as string;
  let amountCents: Cents;
  let conversion: Conversion;
  if (quoteId) {
    const [quotes] = await pool.query<RowDataPacket[]>(
      'SELECT store, price, shipping, currency FROM price_quotes WHERE id = ? AND planned_purchase_id = ? AND user_id = ?',
      [quoteId, id, userId],
    );
    const quote = quotes[0];
    if (!quote) throw badRequest('Invalid quote_id');
    description = `${purchase.name} (${quote.store})`;
    amountCents = toCents(quote.price) + toCents(quote.shipping);
    conversion = await toBase(userId, quote.currency, amountCents);
  } else {
    amountCents = paid ?? toCents(purchase.estimated_cost);
    conversion = { currency: await getBaseCurrency(userId), fxRate: '1', baseCents: amountCents };
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // Re-check under a row lock so a double click can't buy twice.
    const [locked] = await conn.query<RowDataPacket[]>(
      'SELECT status FROM planned_purchases WHERE id = ? AND user_id = ? FOR UPDATE',
      [id, userId],
    );
    if (locked[0]?.status !== 'planned') {
      await conn.rollback();
      throw conflict('Purchase is not in planned status');
    }

    const [tx] = await conn.query<ResultSetHeader>(
      `INSERT INTO transactions (user_id, category_id, type, amount, currency, fx_rate, base_amount, description, date)
       VALUES (?, ?, 'expense', ?, ?, ?, ?, ?, ?)`,
      [
        userId, purchase.category_id, centsToDecimal(amountCents), conversion.currency, conversion.fxRate,
        centsToDecimal(conversion.baseCents), description.slice(0, 255), date,
      ],
    );
    await conn.query("UPDATE planned_purchases SET status = 'bought', transaction_id = ? WHERE id = ?", [tx.insertId, id]);
    await conn.commit();

    await checkBudgetAlerts(userId, date);
    return res.json({ id, status: 'bought', transaction_id: tx.insertId, amount: fromCents(conversion.baseCents) });
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
};
