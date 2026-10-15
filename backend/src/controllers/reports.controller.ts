import type { Response } from 'express';
import type { RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import type { AuthRequest } from '../middleware/auth.middleware.js';
import { uid } from '../middleware/auth.middleware.js';
import { badRequest } from '../lib/http.js';
import { fromCents, toCents } from '../lib/money.js';
import { monthOf, today } from '../lib/dates.js';
import { toCsv } from '../lib/csv.js';
import { queryDate, queryInt } from '../lib/validate.js';
import { getBaseCurrency } from '../services/users.service.js';
import { categoryTotals, monthlyTotals, serializeCategories, serializeMonth } from '../services/analytics.service.js';

/** Max rows per export; keeps a single request bounded. */
const MAX_ROWS = 50_000;

function sendCsv(res: Response, filename: string, csv: string) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  return res.send(csv);
}

function parseRange(req: AuthRequest) {
  const to = queryDate(req.query.to, 'to') ?? today();
  const from = queryDate(req.query.from, 'from') ?? `${monthOf(to)}-01`;
  if (from > to) throw badRequest('from must be on or before to');
  return { from, to };
}

export const transactionsCsv = async (req: AuthRequest, res: Response) => {
  const { from, to } = parseRange(req);
  const base = await getBaseCurrency(uid(req));
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT t.date, t.type, COALESCE(c.name, '') AS category, t.description, t.amount, t.currency, t.fx_rate, t.base_amount
     FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
     WHERE t.user_id = ? AND t.date BETWEEN ? AND ?
     ORDER BY t.date, t.id
     LIMIT ?`,
    [uid(req), from, to, MAX_ROWS],
  );

  const csv = toCsv(
    ['Date', 'Type', 'Category', 'Description', 'Amount', 'Currency', 'Exchange rate', `Amount (${base})`],
    rows.map((r) => [
      r.date, r.type, r.category, r.description,
      // Signed so the column sums to the net change in a spreadsheet.
      (r.type === 'expense' ? -1 : 1) * fromCents(toCents(r.amount)),
      r.currency, Number(r.fx_rate),
      (r.type === 'expense' ? -1 : 1) * fromCents(toCents(r.base_amount)),
    ]),
  );
  return sendCsv(res, `transactions_${from}_to_${to}.csv`, csv);
};

export const monthlySummaryCsv = async (req: AuthRequest, res: Response) => {
  const year = queryInt(req.query.year, 'year', 1900, 2200, Number(today().slice(0, 4)));
  const months = (await monthlyTotals(uid(req), `${year}-12`, 12)).map(serializeMonth);
  const base = await getBaseCurrency(uid(req));
  const total = months.reduce(
    (t, m) => ({ income: t.income + toCents(m.income), expense: t.expense + toCents(m.expense) }),
    { income: 0, expense: 0 },
  );
  const yearRow = serializeMonth({ month: `${year} total`, ...total });

  const csv = toCsv(
    ['Month', `Income (${base})`, `Expenses (${base})`, `Net (${base})`, 'Savings rate %'],
    [...months, yearRow].map((m) => [m.month, m.income, m.expense, m.net, m.savings_rate]),
  );
  return sendCsv(res, `monthly_summary_${year}.csv`, csv);
};

export const categoriesCsv = async (req: AuthRequest, res: Response) => {
  const { from, to } = parseRange(req);
  const base = await getBaseCurrency(uid(req));
  const [expense, income] = await Promise.all([
    categoryTotals(uid(req), from, to, 'expense'),
    categoryTotals(uid(req), from, to, 'income'),
  ]);
  const rows = [
    ...serializeCategories(expense).map((c) => ['expense', c.name, c.total, c.count, c.percent]),
    ...serializeCategories(income).map((c) => ['income', c.name, c.total, c.count, c.percent]),
  ];
  const csv = toCsv(['Type', 'Category', `Total (${base})`, 'Transactions', 'Share %'], rows);
  return sendCsv(res, `categories_${from}_to_${to}.csv`, csv);
};
