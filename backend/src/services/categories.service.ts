import type { RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import { badRequest } from '../lib/http.js';

/**
 * Ensures a category belongs to the user and (optionally) has the given type,
 * so an expense can't be filed under an income category or someone else's category.
 */
export async function assertCategory(userId: number, categoryId: number | null, type?: 'income' | 'expense'): Promise<void> {
  if (categoryId === null) return;
  const [rows] = await pool.query<RowDataPacket[]>('SELECT type FROM categories WHERE id = ? AND user_id = ?', [
    categoryId,
    userId,
  ]);
  if (!rows[0]) throw badRequest('Invalid category');
  if (type && rows[0].type !== type) throw badRequest(`Category must be an ${type} category`);
}
