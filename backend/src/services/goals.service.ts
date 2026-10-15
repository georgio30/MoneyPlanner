import type { RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import { addDays, daysBetween, today } from '../lib/dates.js';
import { formatMoney, fromCents, percentOf, toCents, type Cents } from '../lib/money.js';
import { notify } from './notifications.service.js';
import { getBaseCurrency } from './users.service.js';

const DAYS_PER_MONTH = 30.4375;

export interface GoalProgress {
  percent: number;
  remaining: Cents;
  /** Whole months until the target date (0 when overdue, null without a date). */
  monthsLeft: number | null;
  /** Saving needed per month to hit the target date. */
  monthlyNeeded: Cents | null;
  /** When the goal completes at the recent saving pace (null when not saving). */
  projectedDate: string | null;
  onTrack: boolean | null;
}

/** Pure: progress and pacing for a savings goal. */
export function goalProgress(
  saved: Cents,
  target: Cents,
  targetDate: string | null,
  now: string,
  avgMonthly: Cents,
): GoalProgress {
  const remaining = Math.max(0, target - saved);
  const percent = Math.min(100, percentOf(saved, target));
  if (remaining === 0) {
    return { percent: 100, remaining: 0, monthsLeft: targetDate ? 0 : null, monthlyNeeded: 0, projectedDate: now, onTrack: true };
  }

  const projectedDate = avgMonthly > 0 ? addDays(now, Math.ceil((remaining / avgMonthly) * DAYS_PER_MONTH)) : null;
  if (!targetDate) return { percent, remaining, monthsLeft: null, monthlyNeeded: null, projectedDate, onTrack: null };

  const daysLeft = daysBetween(now, targetDate);
  const monthsLeft = daysLeft <= 0 ? 0 : Math.max(1, Math.ceil(daysLeft / DAYS_PER_MONTH));
  const monthlyNeeded = monthsLeft === 0 ? remaining : Math.ceil(remaining / monthsLeft);
  return {
    percent,
    remaining,
    monthsLeft,
    monthlyNeeded,
    projectedDate,
    onTrack: projectedDate !== null && projectedDate <= targetDate,
  };
}

/** Goals with their saved totals and recent (90-day) average monthly saving. */
export async function loadGoals(userId: number, goalId?: number) {
  const now = today();
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT g.id, g.name, g.target_amount, g.target_date, g.status, g.created_at,
            COALESCE(SUM(c.amount), 0) AS saved,
            COALESCE(SUM(CASE WHEN c.date > ? THEN c.amount END), 0) AS recent
     FROM savings_goals g
     LEFT JOIN goal_contributions c ON c.goal_id = g.id
     WHERE g.user_id = ? ${goalId ? 'AND g.id = ?' : ''}
     GROUP BY g.id
     ORDER BY FIELD(g.status, 'active', 'completed', 'archived'), g.target_date IS NULL, g.target_date, g.id`,
    goalId ? [addDays(now, -90), userId, goalId] : [addDays(now, -90), userId],
  );

  return rows.map((g) => {
    const saved = toCents(g.saved);
    const target = toCents(g.target_amount);
    // Recent pace: last 90 days of net contributions ≈ 3 months.
    const avgMonthly = Math.round(toCents(g.recent) / 3);
    const p = goalProgress(saved, target, g.target_date, now, avgMonthly);
    return {
      id: g.id,
      name: g.name,
      target_amount: fromCents(target),
      target_date: g.target_date,
      status: g.status,
      saved: fromCents(saved),
      remaining: fromCents(p.remaining),
      percent: p.percent,
      months_left: p.monthsLeft,
      monthly_needed: p.monthlyNeeded === null ? null : fromCents(p.monthlyNeeded),
      avg_monthly: fromCents(avgMonthly),
      projected_date: p.projectedDate,
      on_track: p.onTrack,
    };
  });
}

/** Keeps status in sync with the saved amount and celebrates completion. */
export async function syncGoalStatus(userId: number, goalId: number): Promise<void> {
  const [goal] = await loadGoals(userId, goalId);
  if (!goal || goal.status === 'archived') return;

  const reached = goal.saved >= goal.target_amount;
  if (reached && goal.status === 'active') {
    await pool.query("UPDATE savings_goals SET status = 'completed' WHERE id = ?", [goalId]);
    const base = await getBaseCurrency(userId);
    await notify(userId, {
      type: 'goal',
      severity: 'success',
      title: `Goal reached: ${goal.name}`,
      message: `You saved ${formatMoney(toCents(goal.saved), base)}. Congratulations!`,
      link: '/goals',
      dedupeKey: `goal-done:${goalId}:${toCents(goal.target_amount)}`,
    });
  } else if (!reached && goal.status === 'completed') {
    await pool.query("UPDATE savings_goals SET status = 'active' WHERE id = ?", [goalId]);
  }
}

/** Warns about active goals whose deadline is near but which are behind pace. */
export async function remindGoalDeadlines(userId: number): Promise<void> {
  const base = await getBaseCurrency(userId);
  for (const g of await loadGoals(userId)) {
    if (g.status !== 'active' || !g.target_date || g.on_track) continue;
    const days = daysBetween(today(), g.target_date);
    if (days < 0 || days > 30) continue;
    await notify(userId, {
      type: 'goal',
      severity: 'warning',
      title: `${g.name} is behind schedule`,
      message: `${formatMoney(toCents(g.remaining), base)} still needed by ${g.target_date} (${days} days left).`,
      link: '/goals',
      dedupeKey: `goal-behind:${g.id}:${g.target_date}`,
    });
  }
}
