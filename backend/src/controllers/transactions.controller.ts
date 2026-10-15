import type { Response } from 'express';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import type { AuthRequest } from '../middleware/auth.middleware.js';
import { uid } from '../middleware/auth.middleware.js';
import { badRequest, notFound } from '../lib/http.js';
import { centsToDecimal, fromCents, toCents } from '../lib/money.js';
import { monthRange } from '../lib/dates.js';
import {
  body, currency, idParam, optionalId, optionalRate, optionalString, queryDate, queryInt, queryMonth,
  queryString, requiredAmount, requiredDate, requiredEnum,
} from '../lib/validate.js';
import { assertCategory } from '../services/categories.service.js';
import { toBase } from '../services/fx.service.js';
import { getBaseCurrency } from '../services/users.service.js';
import { checkBudgetAlerts } from '../services/budgets.service.js';
import { getBalanceCents } from '../services/transactions.service.js';

const TYPES = ['income', 'expense'] as const;

const SELECT = `SELECT t.id, t.type, t.amount, t.currency, t.fx_rate, t.base_amount, t.description,
                       t.date, t.category_id, c.name AS category_name, t.recurring_bill_id
                FROM transactions t
                LEFT JOIN categories c ON c.id = t.category_id`;

export function serializeTransaction(r: RowDataPacket) {
  return {
    id: r.id,
    type: r.type,
    amount: fromCents(toCents(r.amount)),
    currency: r.currency,
    fx_rate: Number(r.fx_rate),
    base_amount: fromCents(toCents(r.base_amount)),
    description: r.description,
    date: r.date,
    category_id: r.category_id,
    category_name: r.category_name,
    recurring_bill_id: r.recurring_bill_id ?? null,
  };
}

/** Validates a create/update payload and converts it to the user's base currency. */
async function parseTransaction(req: AuthRequest) {
  const b = body(req);
  const userId = uid(req);
  const type = requiredEnum(b, 'type', TYPES);
  const cents = requiredAmount(b, 'amount');
  const date = requiredDate(b, 'date');
  const categoryId = optionalId(b, 'category_id');
  const description = optionalString(b, 'description', 255);
  const cur = currency(b, 'currency', await getBaseCurrency(userId));
  const conversion = await toBase(userId, cur, cents, optionalRate(b, 'fx_rate'));

  await assertCategory(userId, categoryId, type);
  return { type, cents, date, categoryId, description, ...conversion };
}

export const listTransactions = async (req: AuthRequest, res: Response) => {
  const month = queryMonth(req.query.month);
  let from = queryDate(req.query.from, 'from');
  let to = queryDate(req.query.to, 'to');
  if (month) ({ start: from, end: to } = monthRange(month));
  const type = queryString(req.query.type);
  if (type && !TYPES.includes(type as (typeof TYPES)[number])) throw badRequest('type must be income or expense');
  const category = queryString(req.query.category_id);
  const search = queryString(req.query.q);
  const page = queryInt(req.query.page, 'page', 1, 100_000, 1);
  const pageSize = queryInt(req.query.pageSize, 'pageSize', 1, 500, 50);

  const where = ['t.user_id = ?'];
  const params: (string | number)[] = [uid(req)];
  if (from) (where.push('t.date >= ?'), params.push(from));
  if (to) (where.push('t.date <= ?'), params.push(to));
  if (type) (where.push('t.type = ?'), params.push(type));
  if (category === 'none') where.push('t.category_id IS NULL');
  else if (category) {
    const id = Number(category);
    if (!Number.isSafeInteger(id) || id <= 0) throw badRequest('Invalid category_id');
    where.push('t.category_id = ?');
    params.push(id);
  }
  if (search) {
    if (search.length > 100) throw badRequest('q is too long');
    where.push("t.description LIKE ? ESCAPE '\\\\'");
    params.push(`%${search.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`);
  }
  const whereSql = `WHERE ${where.join(' AND ')}`;

  const [[rows], [agg]] = await Promise.all([
    pool.query<RowDataPacket[]>(`${SELECT} ${whereSql} ORDER BY t.date DESC, t.id DESC LIMIT ? OFFSET ?`, [
      ...params,
      pageSize,
      (page - 1) * pageSize,
    ]),
    pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(CASE WHEN t.type = 'income'  THEN t.base_amount END), 0) AS income,
              COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t.base_amount END), 0) AS expenses
       FROM transactions t ${whereSql}`,
      params,
    ),
  ]);

  const income = toCents(agg[0]?.income);
  const expenses = toCents(agg[0]?.expenses);
  return res.json({
    items: rows.map(serializeTransaction),
    total: Number(agg[0]?.total ?? 0),
    page,
    pageSize,
    totals: { income: fromCents(income), expenses: fromCents(expenses), net: fromCents(income - expenses) },
  });
};

export const getTransaction = async (req: AuthRequest, res: Response) => {
  const [rows] = await pool.query<RowDataPacket[]>(`${SELECT} WHERE t.id = ? AND t.user_id = ?`, [
    idParam(req),
    uid(req),
  ]);
  if (!rows[0]) throw notFound('Transaction');
  return res.json(serializeTransaction(rows[0]));
};

export const createTransaction = async (req: AuthRequest, res: Response) => {
  const t = await parseTransaction(req);
  const [result] = await pool.query<ResultSetHeader>(
    `INSERT INTO transactions (user_id, category_id, type, amount, currency, fx_rate, base_amount, description, date)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [uid(req), t.categoryId, t.type, centsToDecimal(t.cents), t.currency, t.fxRate, centsToDecimal(t.baseCents), t.description, t.date],
  );
  if (t.type === 'expense') await checkBudgetAlerts(uid(req), t.date);
  return res.status(201).json({ id: result.insertId });
};

export const updateTransaction = async (req: AuthRequest, res: Response) => {
  const id = idParam(req);
  const t = await parseTransaction(req);
  const [result] = await pool.query<ResultSetHeader>(
    `UPDATE transactions
     SET category_id = ?, type = ?, amount = ?, currency = ?, fx_rate = ?, base_amount = ?, description = ?, date = ?
     WHERE id = ? AND user_id = ?`,
    [t.categoryId, t.type, centsToDecimal(t.cents), t.currency, t.fxRate, centsToDecimal(t.baseCents), t.description, t.date, id, uid(req)],
  );
  if (result.affectedRows === 0) throw notFound('Transaction');
  if (t.type === 'expense') await checkBudgetAlerts(uid(req), t.date);
  return res.json({ id });
};

export const deleteTransaction = async (req: AuthRequest, res: Response) => {
  const [result] = await pool.query<ResultSetHeader>('DELETE FROM transactions WHERE id = ? AND user_id = ?', [
    idParam(req),
    uid(req),
  ]);
  if (result.affectedRows === 0) throw notFound('Transaction');
  return res.status(204).send();
};

export const getBalance = async (req: AuthRequest, res: Response) => {
  const { income, expenses, balance } = await getBalanceCents(uid(req));
  return res.json({ income: fromCents(income), expenses: fromCents(expenses), balance: fromCents(balance) });
};
