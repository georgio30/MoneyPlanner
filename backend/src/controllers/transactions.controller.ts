import type { Response } from 'express';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import type { AuthRequest } from '../middleware/auth.middleware.js';

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export const listTransactions = async (req: AuthRequest, res: Response) => {
  const month = req.query.month as string | undefined;

  if (month && !MONTH_RE.test(month)) {
    return res.status(400).json({ message: 'month must be YYYY-MM' });
  }

  try {
    const params: (string | number | undefined)[] = [req.userId];
    let where = 'WHERE t.user_id = ?';
    if (month) {
      where += " AND DATE_FORMAT(t.date, '%Y-%m') = ?";
      params.push(month);
    }

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT t.id, t.type, t.amount, t.description,
              DATE_FORMAT(t.date, '%Y-%m-%d') AS date,
              t.category_id, c.name AS category_name
       FROM transactions t
       LEFT JOIN categories c ON c.id = t.category_id
       ${where}
       ORDER BY t.date DESC, t.id DESC`,
      params,
    );
    return res.json(rows);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Server error' });
  }
};

export const createTransaction = async (req: AuthRequest, res: Response) => {
  const { type, amount, description, date, category_id } = req.body;

  if (!['income', 'expense'].includes(type) || !date) {
    return res.status(400).json({ message: 'type and date are required' });
  }
  if (typeof amount !== 'number' || !(amount > 0)) {
    return res.status(400).json({ message: 'amount must be a positive number' });
  }

  try {
    if (category_id) {
      const [cats] = await pool.query<RowDataPacket[]>(
        'SELECT id FROM categories WHERE id = ? AND user_id = ?',
        [category_id, req.userId],
      );
      if (cats.length === 0) {
        return res.status(400).json({ message: 'Invalid category' });
      }
    }

    const [result] = await pool.query<ResultSetHeader>(
      `INSERT INTO transactions (user_id, category_id, type, amount, description, date)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [req.userId, category_id ?? null, type, amount, description || null, date],
    );
    return res.status(201).json({ id: result.insertId });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Server error' });
  }
};

export const deleteTransaction = async (req: AuthRequest, res: Response) => {
  try {
    const [result] = await pool.query<ResultSetHeader>(
      'DELETE FROM transactions WHERE id = ? AND user_id = ?',
      [req.params.id, req.userId],
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ message: 'Transaction not found' });
    }
    return res.status(204).send();
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Server error' });
  }
};

export const getBalance = async (req: AuthRequest, res: Response) => {
  try {
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT
         COALESCE(SUM(CASE WHEN type = 'income'  THEN amount END), 0) AS income,
         COALESCE(SUM(CASE WHEN type = 'expense' THEN amount END), 0) AS expenses
       FROM transactions
       WHERE user_id = ?`,
      [req.userId],
    );
    const income = Number(rows[0]?.income ?? 0);
    const expenses = Number(rows[0]?.expenses ?? 0);
    return res.json({ income, expenses, balance: income - expenses });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Server error' });
  }
};
