import type { Response } from 'express';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import type { AuthRequest } from '../middleware/auth.middleware.js';
import { uid } from '../middleware/auth.middleware.js';
import { conflict, notFound } from '../lib/http.js';
import { body, idParam, requiredEnum, requiredString } from '../lib/validate.js';

const TYPES = ['income', 'expense'] as const;

export const listCategories = async (req: AuthRequest, res: Response) => {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT c.id, c.name, c.type, COUNT(t.id) AS transaction_count
     FROM categories c
     LEFT JOIN transactions t ON t.category_id = c.id
     WHERE c.user_id = ?
     GROUP BY c.id
     ORDER BY c.name`,
    [uid(req)],
  );
  return res.json(rows.map((r) => ({ ...r, transaction_count: Number(r.transaction_count) })));
};

export const createCategory = async (req: AuthRequest, res: Response) => {
  const b = body(req);
  const name = requiredString(b, 'name', 100);
  const type = requiredEnum(b, 'type', TYPES);

  try {
    const [result] = await pool.query<ResultSetHeader>(
      'INSERT INTO categories (user_id, name, type) VALUES (?, ?, ?)',
      [uid(req), name, type],
    );
    return res.status(201).json({ id: result.insertId, name, type });
  } catch (err) {
    if ((err as { code?: string }).code === 'ER_DUP_ENTRY') throw conflict('Category already exists');
    throw err;
  }
};

export const updateCategory = async (req: AuthRequest, res: Response) => {
  const id = idParam(req);
  const b = body(req);
  const name = requiredString(b, 'name', 100);
  const type = requiredEnum(b, 'type', TYPES);

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT c.type,
            (SELECT COUNT(*) FROM transactions t WHERE t.category_id = c.id) +
            (SELECT COUNT(*) FROM budgets bu WHERE bu.category_id = c.id) +
            (SELECT COUNT(*) FROM recurring_bills r WHERE r.category_id = c.id) AS used
     FROM categories c WHERE c.id = ? AND c.user_id = ?`,
    [id, uid(req)],
  );
  const current = rows[0];
  if (!current) throw notFound('Category');
  // Switching type would silently turn existing expenses into "income" categories.
  if (current.type !== type && Number(current.used) > 0) {
    throw conflict('This category is in use, so its type cannot be changed');
  }

  try {
    await pool.query('UPDATE categories SET name = ?, type = ? WHERE id = ? AND user_id = ?', [name, type, id, uid(req)]);
  } catch (err) {
    if ((err as { code?: string }).code === 'ER_DUP_ENTRY') throw conflict('Category already exists');
    throw err;
  }
  return res.json({ id, name, type });
};

/** Transactions keep their data and become uncategorized; the category's budgets are removed. */
export const deleteCategory = async (req: AuthRequest, res: Response) => {
  const [result] = await pool.query<ResultSetHeader>('DELETE FROM categories WHERE id = ? AND user_id = ?', [
    idParam(req),
    uid(req),
  ]);
  if (result.affectedRows === 0) throw notFound('Category');
  return res.status(204).send();
};
