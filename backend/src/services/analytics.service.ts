import type { RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import { addMonthsToMonth, daysInMonth, monthOf, monthRange, today } from '../lib/dates.js';
import { fromCents, percentOf, toCents, type Cents } from '../lib/money.js';

export interface MonthTotals {
  month: string;
  income: Cents;
  expense: Cents;
}

/** Income/expense per month for the `months` months ending at `endMonth`, gaps filled with zeros. */
export async function monthlyTotals(userId: number, endMonth: string, months: number): Promise<MonthTotals[]> {
  const startMonth = addMonthsToMonth(endMonth, -(months - 1));
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT DATE_FORMAT(date, '%Y-%m') AS month,
            COALESCE(SUM(CASE WHEN type = 'income'  THEN base_amount END), 0) AS income,
            COALESCE(SUM(CASE WHEN type = 'expense' THEN base_amount END), 0) AS expense
     FROM transactions
     WHERE user_id = ? AND date BETWEEN ? AND ?
     GROUP BY month`,
    [userId, monthRange(startMonth).start, monthRange(endMonth).end],
  );
  const byMonth = new Map(rows.map((r) => [r.month as string, r]));
  return Array.from({ length: months }, (_, i) => {
    const month = addMonthsToMonth(startMonth, i);
    const r = byMonth.get(month);
    return { month, income: toCents(r?.income), expense: toCents(r?.expense) };
  });
}

export interface CategoryTotal {
  category_id: number | null;
  name: string;
  total: Cents;
  count: number;
}

export async function categoryTotals(userId: number, from: string, to: string, type: 'income' | 'expense'): Promise<CategoryTotal[]> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT t.category_id, COALESCE(c.name, 'Uncategorized') AS name,
            SUM(t.base_amount) AS total, COUNT(*) AS count
     FROM transactions t
     LEFT JOIN categories c ON c.id = t.category_id
     WHERE t.user_id = ? AND t.type = ? AND t.date BETWEEN ? AND ?
     GROUP BY t.category_id, c.name
     ORDER BY total DESC`,
    [userId, type, from, to],
  );
  return rows.map((r) => ({ category_id: r.category_id, name: r.name, total: toCents(r.total), count: Number(r.count) }));
}

export function serializeMonth(m: MonthTotals) {
  const net = m.income - m.expense;
  return {
    month: m.month,
    income: fromCents(m.income),
    expense: fromCents(m.expense),
    net: fromCents(net),
    // Share of income kept; null when there was no income to compare against.
    savings_rate: m.income > 0 ? percentOf(net, m.income) : null,
  };
}

export function serializeCategories(totals: CategoryTotal[]) {
  const sum = totals.reduce((s, c) => s + c.total, 0);
  return totals.map((c) => ({ ...c, total: fromCents(c.total), percent: percentOf(c.total, sum) }));
}

/** Change in percent from `prev` to `cur` (null when there's no baseline). */
export function changePercent(cur: Cents, prev: Cents): number | null {
  if (prev === 0) return null;
  return Math.round(((cur - prev) / prev) * 1000) / 10;
}

export async function overview(userId: number, month: string) {
  const { start, end } = monthRange(month);
  const [[prev, cur], expenses, income] = await Promise.all([
    monthlyTotals(userId, month, 2),
    categoryTotals(userId, start, end, 'expense'),
    categoryTotals(userId, start, end, 'income'),
  ]);
  const curr = cur as MonthTotals;
  const previous = prev as MonthTotals;

  const now = today();
  const elapsedDays = monthOf(now) === month ? Number(now.slice(8, 10)) : month < monthOf(now) ? daysInMonth(month) : 0;

  return {
    ...serializeMonth(curr),
    previous: serializeMonth(previous),
    change: {
      income: changePercent(curr.income, previous.income),
      expense: changePercent(curr.expense, previous.expense),
    },
    avg_daily_expense: elapsedDays > 0 ? fromCents(Math.round(curr.expense / elapsedDays)) : 0,
    expense_categories: serializeCategories(expenses),
    income_categories: serializeCategories(income),
  };
}

/** Day-by-day cumulative spending for a month next to the previous month's curve. */
export async function dailyCumulative(userId: number, month: string) {
  const prevMonth = addMonthsToMonth(month, -1);
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT date, SUM(base_amount) AS total
     FROM transactions
     WHERE user_id = ? AND type = 'expense' AND date BETWEEN ? AND ?
     GROUP BY date`,
    [userId, monthRange(prevMonth).start, monthRange(month).end],
  );
  const byDate = new Map(rows.map((r) => [r.date as string, toCents(r.total)]));

  const now = today();
  const days = Math.max(daysInMonth(month), daysInMonth(prevMonth));
  let cum = 0;
  let prevCum = 0;
  const points = [];
  for (let d = 1; d <= days; d++) {
    const dd = String(d).padStart(2, '0');
    const curDate = `${month}-${dd}`;
    const inCur = d <= daysInMonth(month);
    const inPrev = d <= daysInMonth(prevMonth);
    if (inCur) cum += byDate.get(curDate) ?? 0;
    if (inPrev) prevCum += byDate.get(`${prevMonth}-${dd}`) ?? 0;
    points.push({
      day: d,
      // Future days of the current month are left empty rather than flat-lined.
      current: inCur && curDate <= now ? fromCents(cum) : null,
      previous: inPrev ? fromCents(prevCum) : null,
    });
  }
  return { month, previous_month: prevMonth, points };
}
