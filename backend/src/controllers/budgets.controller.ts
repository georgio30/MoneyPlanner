import type { Response } from 'express';
import type { ResultSetHeader } from 'mysql2';
import { pool } from '../db.js';
import type { AuthRequest } from '../middleware/auth.middleware.js';
import { uid } from '../middleware/auth.middleware.js';
import { conflict, notFound } from '../lib/http.js';
import { centsToDecimal, fromCents, sumCents } from '../lib/money.js';
import { monthOf, today } from '../lib/dates.js';
import { body, idParam, optionalId, optionalInt, queryMonth, requiredAmount } from '../lib/validate.js';
import { assertCategory } from '../services/categories.service.js';
import { checkBudgetAlerts, getBudgetStatuses } from '../services/budgets.service.js';

export const listBudgets = async (req: AuthRequest, res: Response) => {
  const month = queryMonth(req.query.month) ?? monthOf(today());
  const budgets = await getBudgetStatuses(uid(req), month);
  const categoryBudgets = budgets.filter((b) => b.category_id !== null);
  return res.json({
    month,
    budgets,
    summary: {
      // Sum of per-category limits, useful to compare against the overall limit.
      allocated: fromCents(sumCents(categoryBudgets.map((b) => b.amount))),
      exceeded: budgets.filter((b) => b.state === 'exceeded').length,
      warning: budgets.filter((b) => b.state === 'warning').length,
    },
  });
};

function parseBudget(req: AuthRequest) {
  const b = body(req);
  return {
    categoryId: optionalId(b, 'category_id'),
    amount: requiredAmount(b, 'amount'),
    threshold: optionalInt(b, 'alert_threshold', 1, 100, 80),
  };
}

const duplicate = (err: unknown) => {
  if ((err as { code?: string }).code === 'ER_DUP_ENTRY') {
    return conflict('A budget for this category already exists');
  }
  return err;
};

export const createBudget = async (req: AuthRequest, res: Response) => {
  const { categoryId, amount, threshold } = parseBudget(req);
  await assertCategory(uid(req), categoryId, 'expense');
  try {
    const [result] = await pool.query<ResultSetHeader>(
      'INSERT INTO budgets (user_id, category_id, amount, alert_threshold) VALUES (?, ?, ?, ?)',
      [uid(req), categoryId, centsToDecimal(amount), threshold],
    );
    await checkBudgetAlerts(uid(req), today());
    return res.status(201).json({ id: result.insertId });
  } catch (err) {
    throw duplicate(err);
  }
};

export const updateBudget = async (req: AuthRequest, res: Response) => {
  const id = idParam(req);
  const { categoryId, amount, threshold } = parseBudget(req);
  await assertCategory(uid(req), categoryId, 'expense');
  try {
    const [result] = await pool.query<ResultSetHeader>(
      'UPDATE budgets SET category_id = ?, amount = ?, alert_threshold = ? WHERE id = ? AND user_id = ?',
      [categoryId, centsToDecimal(amount), threshold, id, uid(req)],
    );
    if (result.affectedRows === 0) throw notFound('Budget');
  } catch (err) {
    throw duplicate(err);
  }
  await checkBudgetAlerts(uid(req), today());
  return res.json({ id, amount: fromCents(amount) });
};

export const deleteBudget = async (req: AuthRequest, res: Response) => {
  const [result] = await pool.query<ResultSetHeader>('DELETE FROM budgets WHERE id = ? AND user_id = ?', [
    idParam(req),
    uid(req),
  ]);
  if (result.affectedRows === 0) throw notFound('Budget');
  return res.status(204).send();
};
