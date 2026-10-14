import type { Response } from 'express';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import type { AuthRequest } from '../middleware/auth.middleware.js';

export const listCategories = async (req: AuthRequest, res: Response) => {
  try {
    const [rows] = await pool.query<RowDataPacket[]>(
      'SELECT id, name, type FROM categories WHERE user_id = ? ORDER BY name',
      [req.userId],
    );
    return res.json(rows);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Server error' });
  }
};

export const createCategory = async (req: AuthRequest, res: Response) => {
  const { name, type } = req.body;

  if (!name || !['income', 'expense'].includes(type)) {
    return res.status(400).json({ message: 'name and a valid type are required' });
  }

  try {
    const [result] = await pool.query<ResultSetHeader>(
      'INSERT INTO categories (user_id, name, type) VALUES (?, ?, ?)',
      [req.userId, name, type],
    );
    return res.status(201).json({ id: result.insertId, name, type });
  } catch (err) {
    if ((err as { code?: string }).code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ message: 'Category already exists' });
    }
    console.error(err);
    return res.status(500).json({ message: 'Server error' });
  }
};
