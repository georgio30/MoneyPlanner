import type { RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import { formatMoney, fromCents, percentOf, toCents, type Cents } from '../lib/money.js';
import { addMonthsToMonth, daysInMonth, monthOf, monthRange, today } from '../lib/dates.js';
import { notify } from './notifications.service.js';
import { getBaseCurrency } from './users.service.js';

export type BudgetState = 'ok' | 'warning' | 'exceeded';

export interface BudgetStatus {
  id: number;
  category_id: number | null;
  category_name: string | null;
  amount: number;
  alert_threshold: number;
  spent: number;
  remaining: number;
  percent: number;
  /** Estimated month-end spend (current month only); see projectedSpending. */
  projected: number | null;
  state: BudgetState;
}

/** Pure: classifies spending against a limit. */
export function budgetState(spent: Cents, limit: Cents, threshold: number): BudgetState {
  if (spent > limit) return 'exceeded';
  if (percentOf(spent, limit) >= threshold) return 'warning';
  return 'ok';
}

/** Pure: straight-line projection of month-to-date spend to the end of the month. */
export function projectMonthEnd(spent: Cents, dayOfMonth: number, monthDays: number): Cents {
  if (dayOfMonth <= 0) return spent;
  return Math.round((spent / dayOfMonth) * monthDays);
}

/**
 * Pure: month-end estimate = spent so far + what was typically spent in the
 * rest of the month in previous months. Unlike a straight line, this doesn't
 * multiply lumpy early-month costs (rent on the 1st) across the whole month.
 * Without history it falls back to the straight line.
 */
export function projectWithHistory(
  spent: Cents,
  historicalRemainder: Cents,
  historyMonths: number,
  dayOfMonth: number,
  monthDays: number,
): Cents {
  if (historyMonths <= 0) return projectMonthEnd(spent, dayOfMonth, monthDays);
  return spent + Math.round(historicalRemainder / historyMonths);
}

/** Key for per-category maps: a category id, 'none' for uncategorized, 'all' for the total. */
export type SpendKey = string;
export const spendKey = (categoryId: number | null): SpendKey => (categoryId === null ? 'none' : String(categoryId));

/**
 * Month-end projections of expenses for the current month, per category and
 * overall ('all'), based on the previous 3 months' spending after today's day.
 */
export async function projectedSpending(userId: number, month: string): Promise<Map<SpendKey, Cents>> {
  const now = today();
  const day = Number(now.slice(8, 10));
  const historyStart = monthRange(addMonthsToMonth(month, -3)).start;
  const { start, end } = monthRange(month);

  const [[current], [remainder], [history]] = await Promise.all([
    pool.query<RowDataPacket[]>(
      `SELECT category_id, SUM(base_amount) AS total FROM transactions
       WHERE user_id = ? AND type = 'expense' AND date BETWEEN ? AND ? GROUP BY category_id`,
      [userId, start, end],
    ),
    pool.query<RowDataPacket[]>(
      `SELECT category_id, SUM(base_amount) AS total FROM transactions
       WHERE user_id = ? AND type = 'expense' AND date >= ? AND date < ? AND DAY(date) > ?
       GROUP BY category_id`,
      [userId, historyStart, start, day],
    ),
    // Months the account was in use; a brand-new account has no pattern yet.
    pool.query<RowDataPacket[]>(
      `SELECT COUNT(DISTINCT DATE_FORMAT(date, '%Y-%m')) AS months FROM transactions
       WHERE user_id = ? AND date >= ? AND date < ?`,
      [userId, historyStart, start],
    ),
  ]);

  const months = Number(history[0]?.months ?? 0);
  const spentBy = new Map(current.map((r) => [spendKey(r.category_id), toCents(r.total)]));
  const restBy = new Map(remainder.map((r) => [spendKey(r.category_id), toCents(r.total)]));
  const keys = new Set([...spentBy.keys(), ...restBy.keys()]);

  const result = new Map<SpendKey, Cents>();
  let spentAll = 0;
  let restAll = 0;
  for (const key of keys) {
    const spent = spentBy.get(key) ?? 0;
    const rest = restBy.get(key) ?? 0;
    spentAll += spent;
    restAll += rest;
    result.set(key, projectWithHistory(spent, rest, months, day, daysInMonth(month)));
  }
  result.set('all', projectWithHistory(spentAll, restAll, months, day, daysInMonth(month)));
  return result;
}

/** Expense totals per category for a month; key 0 holds the overall total. */
async function spendingByCategory(userId: number, month: string): Promise<Map<number, Cents>> {
  const { start, end } = monthRange(month);
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT category_id, SUM(base_amount) AS spent
     FROM transactions
     WHERE user_id = ? AND type = 'expense' AND date BETWEEN ? AND ?
     GROUP BY category_id`,
    [userId, start, end],
  );
  const map = new Map<number, Cents>();
  let total = 0;
  for (const r of rows) {
    const cents = toCents(r.spent);
    total += cents;
    if (r.category_id !== null) map.set(r.category_id as number, cents);
  }
  map.set(0, total);
  return map;
}

export async function getBudgetStatuses(userId: number, month: string): Promise<BudgetStatus[]> {
  const isCurrent = monthOf(today()) === month;
  const [budgets, spending, projections] = await Promise.all([
    pool.query<RowDataPacket[]>(
      `SELECT b.id, b.category_id, c.name AS category_name, b.amount, b.alert_threshold
       FROM budgets b
       LEFT JOIN categories c ON c.id = b.category_id
       WHERE b.user_id = ?
       ORDER BY b.category_id IS NOT NULL, c.name`,
      [userId],
    ),
    spendingByCategory(userId, month),
    isCurrent ? projectedSpending(userId, month) : null,
  ]);

  return budgets[0].map((b) => {
    const limit = toCents(b.amount);
    const spent = spending.get(b.category_id ?? 0) ?? 0;
    return {
      id: b.id,
      category_id: b.category_id,
      category_name: b.category_name,
      amount: fromCents(limit),
      alert_threshold: b.alert_threshold,
      spent: fromCents(spent),
      remaining: fromCents(limit - spent),
      percent: percentOf(spent, limit),
      projected: projections ? fromCents(projections.get(b.category_id === null ? 'all' : String(b.category_id)) ?? spent) : null,
      state: budgetState(spent, limit, b.alert_threshold),
    };
  });
}

/**
 * Sends warning/exceeded notifications for the month containing `date`.
 * Only the current month alerts: back-dating an old expense shouldn't ping
 * the user about a month that's already over. Idempotent via dedupe keys.
 */
export async function checkBudgetAlerts(userId: number, date: string): Promise<void> {
  const month = monthOf(date);
  if (month !== monthOf(today())) return;

  const base = await getBaseCurrency(userId);
  const fmt = (n: number) => formatMoney(toCents(n), base);

  for (const b of await getBudgetStatuses(userId, month)) {
    if (b.state === 'ok') continue;
    const label = b.category_name ? `${b.category_name} budget` : 'Overall budget';
    const exceeded = b.state === 'exceeded';
    await notify(userId, {
      type: 'budget',
      severity: exceeded ? 'error' : 'warning',
      title: exceeded ? `${label} exceeded` : `${label} at ${Math.floor(b.percent)}%`,
      message: exceeded
        ? `You've spent ${fmt(b.spent)} of your ${fmt(b.amount)} limit this month.`
        : `You've used ${Math.floor(b.percent)}% of your ${fmt(b.amount)} limit; ${fmt(b.remaining)} left this month.`,
      link: '/budgets',
      // Including the limit re-arms the alert if the user raises the budget.
      dedupeKey: `budget:${b.id}:${month}:${b.state}:${toCents(b.amount)}`,
    });
  }
}
