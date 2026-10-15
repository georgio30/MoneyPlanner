import type { RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import { addDays, addMonthsToMonth, daysInMonth, monthOf, monthRange, today } from '../lib/dates.js';
import { formatMoney, percentOf, toCents, type Cents } from '../lib/money.js';
import { getBudgetStatuses, projectedSpending, type BudgetStatus } from './budgets.service.js';
import { getBaseCurrency } from './users.service.js';

export type InsightSeverity = 'info' | 'success' | 'warning';

export interface Insight {
  key: string;
  severity: InsightSeverity;
  title: string;
  message: string;
  link?: string;
}

export interface InsightData {
  now: string;
  /** Expense totals per category per month: the current month and the 3 before it. */
  categoryMonths: { month: string; category_id: number | null; name: string; total: Cents }[];
  /** Month-end expense estimates for the current month, keyed like spendKey(). */
  projected: Map<string, Cents>;
  current: { income: Cents; expense: Cents };
  previous: { income: Cents; expense: Cents };
  budgets: Pick<BudgetStatus, 'id' | 'category_name' | 'amount' | 'spent' | 'projected' | 'state'>[];
  /** Repeating identical charges not yet tracked as recurring bills. */
  subscriptions: { label: string; amount: Cents; months: number }[];
  /** Recent unusually large expenses. */
  largeExpenses: { description: string; amount: Cents; date: string; median: Cents }[];
  fmt: (cents: Cents) => string;
}

/** Spikes need a meaningful baseline and absolute size to be worth mentioning. */
const SPIKE_RATIO = 1.25;
const MIN_SPIKE_CENTS = 2_000;
const MIN_PROJECTION_DAY = 7;

/** Pure: turns the user's numbers into a ranked list of plain-language insights. */
export function buildInsights(d: InsightData): Insight[] {
  const out: Insight[] = [];
  const month = monthOf(d.now);
  const day = Number(d.now.slice(8, 10));
  const monthDays = daysInMonth(month);
  const pct = (n: number) => `${Math.round(n)}%`;

  // 1. Category trends: this month's pace vs. the average of the previous 3 months.
  //    Early in the month a projection is noise, so compare last month instead.
  const useCurrent = day >= MIN_PROJECTION_DAY;
  const focus = useCurrent ? month : addMonthsToMonth(month, -1);
  const baselineMonths = [1, 2, 3].map((i) => addMonthsToMonth(focus, -i));
  const categories = new Map<string, { name: string; focus: Cents; baseline: Cents[] }>();
  for (const row of d.categoryMonths) {
    const key = String(row.category_id ?? 'none');
    const entry = categories.get(key) ?? { name: row.name, focus: 0, baseline: [] };
    if (row.month === focus) entry.focus = row.total;
    if (baselineMonths.includes(row.month)) entry.baseline.push(row.total);
    categories.set(key, entry);
  }
  for (const [key, c] of categories) {
    if (c.baseline.length < 2) continue; // not enough history for a fair comparison
    const avg = Math.round(c.baseline.reduce((s, v) => s + v, 0) / 3);
    const value = useCurrent ? (d.projected.get(key) ?? Math.round((c.focus / day) * monthDays)) : c.focus;
    if (avg <= 0) continue;
    const when = useCurrent ? 'is on pace for' : 'came to';
    if (value > avg * SPIKE_RATIO && value - avg >= MIN_SPIKE_CENTS) {
      out.push({
        key: `trend-up:${key}`,
        severity: 'warning',
        title: `${c.name} spending is up ${pct(((value - avg) / avg) * 100)}`,
        message: `${c.name} ${when} ${d.fmt(value)} ${useCurrent ? 'this month' : 'last month'}, vs. a 3-month average of ${d.fmt(avg)}.`,
        link: '/analytics',
      });
    } else if (value < avg / SPIKE_RATIO && avg - value >= MIN_SPIKE_CENTS) {
      out.push({
        key: `trend-down:${key}`,
        severity: 'success',
        title: `${c.name} spending is down ${pct(((avg - value) / avg) * 100)}`,
        message: `${c.name} ${when} ${d.fmt(value)}, below your 3-month average of ${d.fmt(avg)}. Nice work.`,
        link: '/analytics',
      });
    }
  }

  // 2. Budgets heading for an overrun that hasn't happened yet.
  for (const b of d.budgets) {
    if (b.state === 'exceeded' || b.projected === null || day < MIN_PROJECTION_DAY) continue;
    const limit = toCents(b.amount);
    const projected = toCents(b.projected);
    if (projected > limit) {
      const label = b.category_name ?? 'overall';
      out.push({
        key: `budget-pace:${b.id}`,
        severity: 'warning',
        title: `On pace to exceed your ${label} budget`,
        message: `At your current pace you'll spend about ${d.fmt(projected)} against a ${d.fmt(limit)} limit. ${d.fmt(Math.max(0, limit - toCents(b.spent)))} remains for the rest of the month.`,
        link: '/budgets',
      });
    }
  }

  // 3. Saving rate for the most recent complete picture.
  const period = useCurrent ? d.current : d.previous;
  const periodLabel = useCurrent ? 'this month' : 'last month';
  if (period.income > 0) {
    const rate = percentOf(period.income - period.expense, period.income);
    if (period.expense > period.income) {
      out.push({
        key: 'overspend',
        severity: 'warning',
        title: `You've spent more than you earned ${periodLabel}`,
        message: `Expenses of ${d.fmt(period.expense)} exceed income of ${d.fmt(period.income)} by ${d.fmt(period.expense - period.income)}.`,
        link: '/analytics',
      });
    } else if (rate >= 20) {
      out.push({
        key: 'saving-rate',
        severity: 'success',
        title: `You're saving ${pct(rate)} of your income`,
        message: `${d.fmt(period.income - period.expense)} kept ${periodLabel}. A 20%+ saving rate is a strong habit.`,
      });
    }
  }

  // 4. Charges that look like subscriptions but aren't tracked yet.
  for (const s of d.subscriptions.slice(0, 3)) {
    out.push({
      key: `subscription:${s.label.toLowerCase()}:${s.amount}`,
      severity: 'info',
      title: `"${s.label}" looks like a recurring charge`,
      message: `${d.fmt(s.amount)} appeared in ${s.months} different months. Add it as a recurring bill to get reminders and a better forecast.`,
      link: '/recurring',
    });
  }

  // 5. Unusually large recent expenses.
  for (const e of d.largeExpenses.slice(0, 2)) {
    out.push({
      key: `large:${e.date}:${e.amount}`,
      severity: 'info',
      title: `Large expense: ${e.description}`,
      message: `${d.fmt(e.amount)} on ${e.date} is about ${Math.round(e.amount / Math.max(1, e.median))}× your typical expense of ${d.fmt(e.median)}.`,
      link: '/transactions',
    });
  }

  // 6. Uncategorized spending hides where money goes.
  const focusRows = d.categoryMonths.filter((r) => r.month === focus);
  const focusTotal = focusRows.reduce((s, r) => s + r.total, 0);
  const uncategorized = focusRows.find((r) => r.category_id === null)?.total ?? 0;
  if (focusTotal > 0 && percentOf(uncategorized, focusTotal) >= 25) {
    out.push({
      key: 'uncategorized',
      severity: 'info',
      title: `${pct(percentOf(uncategorized, focusTotal))} of spending is uncategorized`,
      message: 'Assigning categories makes your budgets, charts and insights much more accurate.',
      link: '/transactions',
    });
  }

  // 7. Where most of the money went.
  const top = focusRows.filter((r) => r.category_id !== null).sort((a, b) => b.total - a.total)[0];
  if (top && focusTotal > 0) {
    out.push({
      key: `top:${top.category_id}`,
      severity: 'info',
      title: `${top.name} is your biggest expense`,
      message: `${d.fmt(top.total)} (${pct(percentOf(top.total, focusTotal))} of spending) ${periodLabel}.`,
      link: '/analytics',
    });
  }

  const rank: Record<InsightSeverity, number> = { warning: 0, success: 1, info: 2 };
  return out.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

export async function loadInsightData(userId: number): Promise<InsightData> {
  const now = today();
  const month = monthOf(now);
  const firstMonth = addMonthsToMonth(month, -4);
  const base = await getBaseCurrency(userId);

  const [[catRows], [totRows], budgets, [subRows], [recent], [median], projected, [labelRows]] = await Promise.all([
    pool.query<RowDataPacket[]>(
      `SELECT DATE_FORMAT(t.date, '%Y-%m') AS month, t.category_id, COALESCE(c.name, 'Uncategorized') AS name,
              SUM(t.base_amount) AS total
       FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
       WHERE t.user_id = ? AND t.type = 'expense' AND t.date >= ?
       GROUP BY month, t.category_id, c.name`,
      [userId, monthRange(firstMonth).start],
    ),
    pool.query<RowDataPacket[]>(
      `SELECT DATE_FORMAT(date, '%Y-%m') AS month,
              COALESCE(SUM(CASE WHEN type = 'income'  THEN base_amount END), 0) AS income,
              COALESCE(SUM(CASE WHEN type = 'expense' THEN base_amount END), 0) AS expense
       FROM transactions WHERE user_id = ? AND date >= ? GROUP BY month`,
      [userId, monthRange(addMonthsToMonth(month, -1)).start],
    ),
    getBudgetStatuses(userId, month),
    pool.query<RowDataPacket[]>(
      `SELECT MAX(t.description) AS label, t.base_amount AS amount,
              COUNT(DISTINCT DATE_FORMAT(t.date, '%Y-%m')) AS months
       FROM transactions t
       WHERE t.user_id = ? AND t.type = 'expense' AND t.recurring_bill_id IS NULL
         AND t.description IS NOT NULL AND t.date >= ?
         AND NOT EXISTS (SELECT 1 FROM recurring_bills r
                         WHERE r.user_id = t.user_id AND LOWER(r.name) = LOWER(TRIM(t.description)))
       GROUP BY LOWER(TRIM(t.description)), t.base_amount
       HAVING months >= 3
       ORDER BY months DESC, amount DESC
       LIMIT 20`,
      [userId, monthRange(firstMonth).start],
    ),
    pool.query<RowDataPacket[]>(
      `SELECT COALESCE(description, 'Unnamed expense') AS description, base_amount, date
       FROM transactions WHERE user_id = ? AND type = 'expense' AND date > ?
       ORDER BY base_amount DESC LIMIT 5`,
      [userId, addDays(now, -14)],
    ),
    pool.query<RowDataPacket[]>(
      'SELECT base_amount FROM transactions WHERE user_id = ? AND type = ? AND date > ? ORDER BY base_amount',
      [userId, 'expense', addDays(now, -90)],
    ),
    projectedSpending(userId, month),
    // How often each merchant/description shows up: subscriptions appear about
    // once a month, while a restaurant you visit weekly does not.
    pool.query<RowDataPacket[]>(
      `SELECT LOWER(TRIM(description)) AS label, COUNT(*) AS n,
              COUNT(DISTINCT DATE_FORMAT(date, '%Y-%m')) AS months
       FROM transactions
       WHERE user_id = ? AND type = 'expense' AND description IS NOT NULL AND date >= ?
       GROUP BY label`,
      [userId, monthRange(firstMonth).start],
    ),
  ]);

  const labels = new Map(labelRows.map((r) => [r.label as string, { n: Number(r.n), months: Number(r.months) }]));
  const isMonthlyRegular = (description: string) => {
    const l = labels.get(description.trim().toLowerCase());
    return !!l && l.months >= 3 && l.n <= l.months + 1;
  };

  // One suggestion per merchant, only for ones that charge about once a month.
  const seen = new Set<string>();
  const subscriptions = subRows
    .filter((r) => isMonthlyRegular(r.label))
    .filter((r) => !seen.has(r.label.toLowerCase()) && seen.add(r.label.toLowerCase()))
    .map((r) => ({ label: r.label as string, amount: toCents(r.amount), months: Number(r.months) }));

  const totals = new Map(totRows.map((r) => [r.month as string, { income: toCents(r.income), expense: toCents(r.expense) }]));
  const zero = { income: 0, expense: 0 };

  // A median needs a reasonable sample; "3× typical" from 4 expenses is meaningless.
  const amounts = median.map((r) => toCents(r.base_amount));
  const med = amounts.length >= 10 ? (amounts[Math.floor(amounts.length / 2)] ?? 0) : 0;
  const largeExpenses = med > 0
    ? recent
        .map((r) => ({ description: r.description as string, amount: toCents(r.base_amount), date: r.date as string, median: med }))
        // Regular monthly payments (rent, tuition) are big but not unusual.
        .filter((e) => e.amount >= med * 3 && e.amount >= 5_000 && !isMonthlyRegular(e.description))
    : [];

  return {
    now,
    categoryMonths: catRows.map((r) => ({ month: r.month, category_id: r.category_id, name: r.name, total: toCents(r.total) })),
    projected,
    current: totals.get(month) ?? zero,
    previous: totals.get(addMonthsToMonth(month, -1)) ?? zero,
    budgets,
    subscriptions,
    largeExpenses,
    fmt: (c) => formatMoney(c, base),
  };
}
