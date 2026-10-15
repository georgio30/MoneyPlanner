import type { Response } from 'express';
import type { RowDataPacket } from 'mysql2';
import bcrypt from 'bcrypt';
import { pool } from '../db.js';
import type { AuthRequest } from '../middleware/auth.middleware.js';
import { uid } from '../middleware/auth.middleware.js';
import { HttpError, conflict } from '../lib/http.js';
import { body, currency, requiredString } from '../lib/validate.js';
import { CURRENCIES } from '../lib/currencies.js';
import { parseNewPassword, signToken } from './auth.Controller.js';

async function loadUser(userId: number) {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT u.id, u.name, u.email, u.base_currency, u.created_at,
            EXISTS (SELECT 1 FROM transactions    WHERE user_id = u.id) OR
            EXISTS (SELECT 1 FROM budgets         WHERE user_id = u.id) OR
            EXISTS (SELECT 1 FROM savings_goals   WHERE user_id = u.id) OR
            EXISTS (SELECT 1 FROM recurring_bills WHERE user_id = u.id) OR
            EXISTS (SELECT 1 FROM planned_purchases WHERE user_id = u.id) AS has_data
     FROM users u WHERE u.id = ?`,
    [userId],
  );
  const r = rows[0];
  if (!r) throw new HttpError(401, 'Account no longer exists');
  return {
    id: r.id as number,
    name: r.name as string,
    email: r.email as string,
    base_currency: r.base_currency as string,
    created_at: r.created_at as Date,
    can_change_currency: !r.has_data,
  };
}

export const getMe = async (req: AuthRequest, res: Response) => {
  return res.json(await loadUser(uid(req)));
};

export const updateMe = async (req: AuthRequest, res: Response) => {
  const b = body(req);
  const user = await loadUser(uid(req));
  const name = requiredString(b, 'name', 100);
  const baseCurrency = currency(b, 'base_currency', user.base_currency);

  // Stored base amounts were converted at historical rates; re-basing them
  // would silently rewrite history, so the base is fixed once data exists.
  if (baseCurrency !== user.base_currency && !user.can_change_currency) {
    throw conflict('Base currency can only be changed before you add any financial data');
  }

  await pool.query('UPDATE users SET name = ?, base_currency = ? WHERE id = ?', [name, baseCurrency, uid(req)]);
  return res.json(await loadUser(uid(req)));
};

export const changePassword = async (req: AuthRequest, res: Response) => {
  const b = body(req);
  const current = typeof b.current_password === 'string' ? b.current_password : '';
  const next = parseNewPassword(b, 'new_password');

  const [rows] = await pool.query<RowDataPacket[]>('SELECT password_hash FROM users WHERE id = ?', [uid(req)]);
  if (!rows[0] || !(await bcrypt.compare(current, rows[0].password_hash))) {
    throw new HttpError(400, 'Current password is incorrect');
  }
  // Log out every other session; this one continues with a fresh token.
  await pool.query('UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?', [
    await bcrypt.hash(next, 12),
    uid(req),
  ]);
  const [[user]] = await pool.query<RowDataPacket[]>('SELECT token_version FROM users WHERE id = ?', [uid(req)]);
  return res.json({ token: signToken(uid(req), user!.token_version) });
};

export const listCurrencies = (_req: AuthRequest, res: Response) => {
  return res.json(Object.entries(CURRENCIES).map(([code, name]) => ({ code, name })));
};
