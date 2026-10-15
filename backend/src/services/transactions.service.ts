import type { RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import { toCents } from '../lib/money.js';

/** All-time totals in the user's base currency. */
export async function getBalanceCents(userId: number) {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT
       COALESCE(SUM(CASE WHEN type = 'income'  THEN base_amount END), 0) AS income,
       COALESCE(SUM(CASE WHEN type = 'expense' THEN base_amount END), 0) AS expenses
     FROM transactions
     WHERE user_id = ?`,
    [userId],
  );
  const income = toCents(rows[0]?.income);
  const expenses = toCents(rows[0]?.expenses);
  return { income, expenses, balance: income - expenses };
}
