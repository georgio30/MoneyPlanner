import type { Response } from 'express';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import type { AuthRequest } from '../middleware/auth.middleware.js';

const STATUSES = ['planned', 'bought', 'cancelled'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const listPlannedPurchases = async (req: AuthRequest, res: Response) => {
  try {
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT id, name, estimated_cost, status,
              DATE_FORMAT(target_date, '%Y-%m-%d') AS target_date
       FROM planned_purchases
       WHERE user_id = ?
       ORDER BY status = 'planned' DESC, target_date IS NULL, target_date, id DESC`,
      [req.userId],
    );
    return res.json(rows);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Server error' });
  }
};

export const createPlannedPurchase = async (req: AuthRequest, res: Response) => {
  const { name, estimated_cost, target_date } = req.body;

  if (!name || typeof name !== 'string') {
    return res.status(400).json({ message: 'name is required' });
  }
  if (typeof estimated_cost !== 'number' || !(estimated_cost > 0)) {
    return res.status(400).json({ message: 'estimated_cost must be a positive number' });
  }
  if (target_date && !DATE_RE.test(target_date)) {
    return res.status(400).json({ message: 'target_date must be YYYY-MM-DD' });
  }

  try {
    const [result] = await pool.query<ResultSetHeader>(
      `INSERT INTO planned_purchases (user_id, name, estimated_cost, target_date)
       VALUES (?, ?, ?, ?)`,
      [req.userId, name.trim(), estimated_cost, target_date || null],
    );
    return res.status(201).json({ id: result.insertId });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Server error' });
  }
};

export const updatePlannedPurchaseStatus = async (req: AuthRequest, res: Response) => {
  const { status } = req.body;

  if (!STATUSES.includes(status)) {
    return res.status(400).json({ message: 'status must be planned, bought or cancelled' });
  }

  try {
    const [result] = await pool.query<ResultSetHeader>(
      'UPDATE planned_purchases SET status = ? WHERE id = ? AND user_id = ?',
      [status, req.params.id, req.userId],
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ message: 'Planned purchase not found' });
    }
    return res.json({ id: Number(req.params.id), status });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Server error' });
  }
};

export const deletePlannedPurchase = async (req: AuthRequest, res: Response) => {
  try {
    const [result] = await pool.query<ResultSetHeader>(
      'DELETE FROM planned_purchases WHERE id = ? AND user_id = ?',
      [req.params.id, req.userId],
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ message: 'Planned purchase not found' });
    }
    return res.status(204).send();
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Server error' });
  }
};

export const buyPlannedPurchase = async (req: AuthRequest, res: Response) => {
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT id, name, estimated_cost, status FROM planned_purchases
       WHERE id = ? AND user_id = ? FOR UPDATE`,
      [req.params.id, req.userId],
    );
    const purchase = rows[0];

    if (!purchase) {
      await conn.rollback();
      return res.status(404).json({ message: 'Planned purchase not found' });
    }
    if (purchase.status !== 'planned') {
      await conn.rollback();
      return res.status(409).json({ message: 'Purchase is not in planned status' });
    }

    await conn.query(
      `INSERT INTO transactions (user_id, type, amount, description, date)
       VALUES (?, 'expense', ?, ?, CURDATE())`,
      [req.userId, purchase.estimated_cost, purchase.name],
    );
    await conn.query("UPDATE planned_purchases SET status = 'bought' WHERE id = ?", [purchase.id]);

    await conn.commit();
    return res.json({ id: purchase.id, status: 'bought' });
  } catch (err) {
    await conn.rollback();
    console.error(err);
    return res.status(500).json({ message: 'Server error' });
  } finally {
    conn.release();
  }
};
