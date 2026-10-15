import type { Response } from 'express';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import type { AuthRequest } from '../middleware/auth.middleware.js';
import { uid } from '../middleware/auth.middleware.js';
import { notFound } from '../lib/http.js';
import { idParam, queryInt } from '../lib/validate.js';
import { runUserChecks } from '../services/scheduler.service.js';

export const listNotifications = async (req: AuthRequest, res: Response) => {
  const userId = uid(req);
  const limit = queryInt(req.query.limit, 'limit', 1, 100, 30);
  const unreadOnly = req.query.unread === '1' || req.query.unread === 'true';

  // Time-based alerts (bills due soon, goal deadlines) are evaluated lazily
  // here as well as by the background job, so they're fresh when you look.
  await runUserChecks(userId);

  const [[items], [count]] = await Promise.all([
    pool.query<RowDataPacket[]>(
      `SELECT id, type, severity, title, message, link, read_at, created_at
       FROM notifications
       WHERE user_id = ? AND dismissed_at IS NULL ${unreadOnly ? 'AND read_at IS NULL' : ''}
       ORDER BY created_at DESC, id DESC
       LIMIT ?`,
      [userId, limit],
    ),
    pool.query<RowDataPacket[]>('SELECT COUNT(*) AS unread FROM notifications WHERE user_id = ? AND read_at IS NULL AND dismissed_at IS NULL', [userId]),
  ]);
  return res.json({ items, unread: Number(count[0]?.unread ?? 0) });
};

export const markRead = async (req: AuthRequest, res: Response) => {
  const [result] = await pool.query<ResultSetHeader>(
    'UPDATE notifications SET read_at = COALESCE(read_at, NOW()) WHERE id = ? AND user_id = ?',
    [idParam(req), uid(req)],
  );
  if (result.affectedRows === 0) throw notFound('Notification');
  return res.status(204).send();
};

export const markAllRead = async (req: AuthRequest, res: Response) => {
  await pool.query('UPDATE notifications SET read_at = NOW() WHERE user_id = ? AND read_at IS NULL', [uid(req)]);
  return res.status(204).send();
};

/** Hides a notification (soft delete, so a deduplicated alert isn't raised again). */
export const dismissNotification = async (req: AuthRequest, res: Response) => {
  const [result] = await pool.query<ResultSetHeader>(
    'UPDATE notifications SET dismissed_at = NOW(), read_at = COALESCE(read_at, NOW()) WHERE id = ? AND user_id = ?',
    [idParam(req), uid(req)],
  );
  if (result.affectedRows === 0) throw notFound('Notification');
  return res.status(204).send();
};
