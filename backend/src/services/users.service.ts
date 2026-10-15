import type { RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import { HttpError } from '../lib/http.js';

export async function getBaseCurrency(userId: number): Promise<string> {
  const [rows] = await pool.query<RowDataPacket[]>('SELECT base_currency FROM users WHERE id = ?', [userId]);
  // A valid token for a deleted account: treat as signed out.
  if (!rows[0]) throw new HttpError(401, 'Account no longer exists');
  return rows[0].base_currency as string;
}
