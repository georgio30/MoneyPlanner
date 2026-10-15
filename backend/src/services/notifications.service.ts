import { pool } from '../db.js';

export type NotificationType = 'budget' | 'bill' | 'goal' | 'price' | 'insight' | 'system';
export type Severity = 'info' | 'success' | 'warning' | 'error';

export interface NewNotification {
  type: NotificationType;
  severity: Severity;
  title: string;
  message: string;
  /** In-app route to open, e.g. '/budgets'. */
  link?: string;
  /** Same key = same alert: a second notify() with it is a no-op. */
  dedupeKey?: string;
}

/** Records a notification; returns true if it was new (not deduplicated). */
export async function notify(userId: number, n: NewNotification): Promise<boolean> {
  const [result] = await pool.query<import('mysql2').ResultSetHeader>(
    `INSERT INTO notifications (user_id, type, severity, title, message, link, dedupe_key)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE id = id`,
    [userId, n.type, n.severity, n.title.slice(0, 150), n.message.slice(0, 500), n.link ?? null, n.dedupeKey ?? null],
  );
  // affectedRows is 1 for an insert and 0 when the dedupe key already existed.
  return result.affectedRows === 1;
}
