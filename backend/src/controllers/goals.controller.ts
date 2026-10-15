import type { Response } from 'express';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import type { AuthRequest } from '../middleware/auth.middleware.js';
import { uid } from '../middleware/auth.middleware.js';
import { badRequest, notFound } from '../lib/http.js';
import { centsToDecimal, fromCents, toCents } from '../lib/money.js';
import { today } from '../lib/dates.js';
import {
  body, idParam, optionalDate, optionalEnum, optionalString, requiredAmount, requiredString,
} from '../lib/validate.js';
import { loadGoals, syncGoalStatus } from '../services/goals.service.js';

async function assertGoal(userId: number, goalId: number) {
  const [rows] = await pool.query<RowDataPacket[]>('SELECT id FROM savings_goals WHERE id = ? AND user_id = ?', [
    goalId,
    userId,
  ]);
  if (!rows[0]) throw notFound('Savings goal');
}

export const listGoals = async (req: AuthRequest, res: Response) => {
  const goals = await loadGoals(uid(req));
  const active = goals.filter((g) => g.status !== 'archived');
  return res.json({
    items: goals,
    summary: {
      saved: fromCents(active.reduce((s, g) => s + toCents(g.saved), 0)),
      target: fromCents(active.reduce((s, g) => s + toCents(g.target_amount), 0)),
    },
  });
};

export const createGoal = async (req: AuthRequest, res: Response) => {
  const b = body(req);
  const [result] = await pool.query<ResultSetHeader>(
    'INSERT INTO savings_goals (user_id, name, target_amount, target_date) VALUES (?, ?, ?, ?)',
    [uid(req), requiredString(b, 'name', 150), centsToDecimal(requiredAmount(b, 'target_amount')), optionalDate(b, 'target_date')],
  );
  return res.status(201).json({ id: result.insertId });
};

export const updateGoal = async (req: AuthRequest, res: Response) => {
  const id = idParam(req);
  const b = body(req);
  const [result] = await pool.query<ResultSetHeader>(
    `UPDATE savings_goals SET name = ?, target_amount = ?, target_date = ?, status = ?
     WHERE id = ? AND user_id = ?`,
    [
      requiredString(b, 'name', 150),
      centsToDecimal(requiredAmount(b, 'target_amount')),
      optionalDate(b, 'target_date'),
      optionalEnum(b, 'status', ['active', 'completed', 'archived'] as const, 'active'),
      id,
      uid(req),
    ],
  );
  if (result.affectedRows === 0) throw notFound('Savings goal');
  await syncGoalStatus(uid(req), id);
  return res.json({ id });
};

export const deleteGoal = async (req: AuthRequest, res: Response) => {
  const [result] = await pool.query<ResultSetHeader>('DELETE FROM savings_goals WHERE id = ? AND user_id = ?', [
    idParam(req),
    uid(req),
  ]);
  if (result.affectedRows === 0) throw notFound('Savings goal');
  return res.status(204).send();
};

export const listContributions = async (req: AuthRequest, res: Response) => {
  const goalId = idParam(req);
  await assertGoal(uid(req), goalId);
  const [rows] = await pool.query<RowDataPacket[]>(
    'SELECT id, amount, date, note FROM goal_contributions WHERE goal_id = ? ORDER BY date DESC, id DESC',
    [goalId],
  );
  return res.json(rows.map((r) => ({ ...r, amount: fromCents(toCents(r.amount)) })));
};

/** Positive amount = deposit, negative = withdrawal (can't withdraw more than saved). */
export const addContribution = async (req: AuthRequest, res: Response) => {
  const userId = uid(req);
  const goalId = idParam(req);
  const b = body(req);
  const amount = requiredAmount(b, 'amount', { allowNegative: true });
  const date = optionalDate(b, 'date') ?? today();
  const note = optionalString(b, 'note', 255);

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    // Lock the goal so two concurrent withdrawals can't both pass the balance check.
    const [goals] = await conn.query<RowDataPacket[]>('SELECT id FROM savings_goals WHERE id = ? AND user_id = ? FOR UPDATE', [
      goalId,
      userId,
    ]);
    if (!goals[0]) throw notFound('Savings goal');
    if (amount < 0) {
      const [sum] = await conn.query<RowDataPacket[]>(
        'SELECT COALESCE(SUM(amount), 0) AS saved FROM goal_contributions WHERE goal_id = ?',
        [goalId],
      );
      if (toCents(sum[0]?.saved) + amount < 0) throw badRequest("You can't withdraw more than you've saved");
    }
    const [result] = await conn.query<ResultSetHeader>(
      'INSERT INTO goal_contributions (goal_id, amount, date, note) VALUES (?, ?, ?, ?)',
      [goalId, centsToDecimal(amount), date, note],
    );
    await conn.commit();
    await syncGoalStatus(userId, goalId);
    return res.status(201).json({ id: result.insertId });
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
};

export const deleteContribution = async (req: AuthRequest, res: Response) => {
  const goalId = idParam(req);
  const contributionId = idParam(req, 'contributionId');
  await assertGoal(uid(req), goalId);

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT c.amount, (SELECT COALESCE(SUM(amount), 0) FROM goal_contributions WHERE goal_id = ?) AS saved
     FROM goal_contributions c WHERE c.id = ? AND c.goal_id = ?`,
    [goalId, contributionId, goalId],
  );
  if (!rows[0]) throw notFound('Contribution');
  // Removing a deposit that later withdrawals relied on would leave a negative balance.
  if (toCents(rows[0].saved) - toCents(rows[0].amount) < 0) {
    throw badRequest('Remove the later withdrawals first; this would make the saved amount negative');
  }

  await pool.query('DELETE FROM goal_contributions WHERE id = ? AND goal_id = ?', [contributionId, goalId]);
  await syncGoalStatus(uid(req), goalId);
  return res.status(204).send();
};
