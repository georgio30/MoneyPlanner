import type { RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import { processAutoPay, remindUpcomingBills } from './recurring.service.js';
import { remindGoalDeadlines } from './goals.service.js';

// Per-user throttle for the on-demand checks. Every check is idempotent (dedupe
// keys, row locks), so with several server instances this only costs some
// redundant work, never duplicate data.
const lastRun = new Map<number, number>();
const THROTTLE_MS = 60_000;

/** Time-based checks for one user: auto-pay, bill reminders, goal deadlines. */
export async function runUserChecks(userId: number, { force = false } = {}): Promise<void> {
  const now = Date.now();
  if (!force && now - (lastRun.get(userId) ?? 0) < THROTTLE_MS) return;
  lastRun.set(userId, now);

  await processAutoPay(userId);
  await remindUpcomingBills(userId);
  await remindGoalDeadlines(userId);
}

/** One pass over all users that have something time-based to check. */
export async function runAllChecks(): Promise<void> {
  await processAutoPay();
  await remindUpcomingBills();
  const [users] = await pool.query<RowDataPacket[]>(
    "SELECT DISTINCT user_id FROM savings_goals WHERE status = 'active' AND target_date IS NOT NULL",
  );
  for (const u of users) await remindGoalDeadlines(u.user_id);
}

/** Runs the checks shortly after startup and then every hour. */
export function startScheduler(intervalMs = 60 * 60 * 1000): void {
  const run = () => runAllChecks().catch((err) => console.error('Scheduled checks failed:', err));
  setTimeout(run, 5_000).unref();
  setInterval(run, intervalMs).unref();
}
