import type { RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import { addDays, daysBetween, occurrencesUntil, today, type Frequency } from '../lib/dates.js';
import { fromCents, toCents, type Cents } from '../lib/money.js';
import { getBalanceCents } from './transactions.service.js';
import { billBaseCents, monthlyEquivalent } from './recurring.service.js';
import { latestQuotesByPurchase } from './priceQuotes.service.js';

export interface RecurringItem {
  name: string;
  type: 'income' | 'expense';
  baseCents: Cents;
  frequency: Frequency;
  nextDue: string;
  anchorDay: number;
}

export interface PlannedOutflow {
  /** Planned purchase id, when the outflow comes from one. */
  id?: number;
  name: string;
  date: string;
  baseCents: Cents;
}

export interface ForecastInput {
  start: string;
  days: number;
  startBalance: Cents;
  recurring: RecurringItem[];
  /** Average day-to-day spending not covered by recurring items (cents/day, may be fractional). */
  dailyDiscretionary: number;
  planned: PlannedOutflow[];
}

export interface ForecastEvent {
  date: string;
  name: string;
  kind: 'income' | 'bill' | 'purchase';
  amount: Cents; // signed: positive adds to the balance
}

export interface ForecastResult {
  points: { date: string; balance: Cents }[];
  events: ForecastEvent[];
  lowest: { date: string; balance: Cents };
  endBalance: Cents;
  totals: { income: Cents; bills: Cents; discretionary: Cents; purchases: Cents };
}

/**
 * Pure: projects the balance day by day. Scheduled items land on their dates;
 * discretionary spending accrues smoothly. Cumulative discretionary spend is
 * rounded once per day from the exact running total, so rounding never drifts.
 */
export function forecastBalance(input: ForecastInput): ForecastResult {
  const end = addDays(input.start, input.days);
  const events: ForecastEvent[] = [];

  for (const r of input.recurring) {
    // Overdue manual bills are still owed: count them on the first forecast day.
    for (const date of occurrencesUntil(r.nextDue, r.frequency, end, r.anchorDay)) {
      events.push({
        date: date < input.start ? input.start : date,
        name: r.name,
        kind: r.type === 'income' ? 'income' : 'bill',
        amount: r.type === 'income' ? r.baseCents : -r.baseCents,
      });
    }
  }
  for (const p of input.planned) {
    if (p.date > end) continue;
    events.push({ date: p.date < input.start ? input.start : p.date, name: p.name, kind: 'purchase', amount: -p.baseCents });
  }
  events.sort((a, b) => a.date.localeCompare(b.date) || a.amount - b.amount);

  const byDate = new Map<string, Cents>();
  for (const e of events) byDate.set(e.date, (byDate.get(e.date) ?? 0) + e.amount);

  const points: { date: string; balance: Cents }[] = [];
  let scheduled = input.startBalance;
  let lowest = { date: input.start, balance: input.startBalance };
  let discretionary = 0;

  for (let i = 0; i <= input.days; i++) {
    const date = addDays(input.start, i);
    scheduled += byDate.get(date) ?? 0;
    discretionary = Math.round(input.dailyDiscretionary * i);
    const balance = scheduled - discretionary;
    points.push({ date, balance });
    if (balance < lowest.balance) lowest = { date, balance };
  }

  const sum = (kind: ForecastEvent['kind']) => events.filter((e) => e.kind === kind).reduce((s, e) => s + Math.abs(e.amount), 0);
  return {
    points,
    events,
    lowest,
    endBalance: points[points.length - 1]?.balance ?? input.startBalance,
    totals: { income: sum('income'), bills: sum('bill'), discretionary, purchases: sum('purchase') },
  };
}

export type Verdict = 'safe' | 'tight' | 'unsafe';

/**
 * Pure: judges a purchase against the projected low point of the free-to-spend
 * balance (balance minus money set aside in savings goals). "tight" means it
 * would leave less than a month's worth of typical outflows as a cushion.
 */
export function assessPurchase(lowestFreeAfter: Cents, monthlyOutflow: Cents): Verdict {
  if (lowestFreeAfter < 0) return 'unsafe';
  if (lowestFreeAfter < monthlyOutflow) return 'tight';
  return 'safe';
}

/** Loads the user's data and builds the forecast inputs. */
export async function buildForecastInput(userId: number, days: number, includePlanned: boolean): Promise<ForecastInput & { goalSavings: Cents; monthlyOutflow: Cents }> {
  const start = today();
  const historyStart = addDays(start, -90);

  const [{ balance }, [bills], [planned], [hist], [goals], quotes] = await Promise.all([
    getBalanceCents(userId),
    pool.query<RowDataPacket[]>('SELECT * FROM recurring_bills WHERE user_id = ? AND active = TRUE', [userId]),
    pool.query<RowDataPacket[]>(
      `SELECT id, name, target_date, estimated_cost FROM planned_purchases
       WHERE user_id = ? AND status = 'planned' AND target_date IS NOT NULL`,
      [userId],
    ),
    // Day-to-day spending: expenses that aren't recurring bills or planned-purchase buys
    // (those are modeled explicitly, so counting them here would double them).
    pool.query<RowDataPacket[]>(
      `SELECT COALESCE(SUM(t.base_amount), 0) AS total, MIN(t.date) AS first_date
       FROM transactions t
       WHERE t.user_id = ? AND t.type = 'expense' AND t.date > ? AND t.date <= ?
         AND t.recurring_bill_id IS NULL
         AND NOT EXISTS (SELECT 1 FROM planned_purchases p WHERE p.transaction_id = t.id)`,
      [userId, historyStart, start],
    ),
    pool.query<RowDataPacket[]>(
      `SELECT COALESCE(SUM(c.amount), 0) AS saved
       FROM goal_contributions c JOIN savings_goals g ON g.id = c.goal_id
       WHERE g.user_id = ? AND g.status <> 'archived'`,
      [userId],
    ),
    latestQuotesByPurchase(userId),
  ]);

  const recurring: RecurringItem[] = [];
  let monthlyBills = 0;
  for (const b of bills) {
    const baseCents = await billBaseCents(userId, b);
    recurring.push({ name: b.name, type: b.type, baseCents, frequency: b.frequency, nextDue: b.next_due_date, anchorDay: b.anchor_day });
    if (b.type === 'expense') monthlyBills += monthlyEquivalent(baseCents, b.frequency);
  }

  // Average over the history we actually have, but at least 30 days so one
  // big purchase in a brand-new account doesn't dominate the projection.
  const firstDate = hist[0]?.first_date as string | null;
  const historyDays = firstDate ? Math.min(90, Math.max(30, daysBetween(firstDate, start) + 1)) : 30;
  const dailyDiscretionary = toCents(hist[0]?.total) / historyDays;

  return {
    start,
    days,
    startBalance: balance,
    recurring,
    dailyDiscretionary,
    planned: includePlanned
      ? planned.map((p) => {
          // The cheapest current store price beats the original estimate when known.
          const best = quotes.get(p.id)?.[0];
          return { id: p.id, name: p.name, date: p.target_date, baseCents: best ? toCents(best.base_total) : toCents(p.estimated_cost) };
        })
      : [],
    goalSavings: toCents(goals[0]?.saved),
    monthlyOutflow: monthlyBills + Math.round(dailyDiscretionary * 30),
  };
}

export function serializeForecast(input: ForecastInput & { goalSavings: Cents; monthlyOutflow: Cents }, r: ForecastResult) {
  return {
    start: input.start,
    days: input.days,
    start_balance: fromCents(input.startBalance),
    goal_savings: fromCents(input.goalSavings),
    daily_discretionary: fromCents(Math.round(input.dailyDiscretionary)),
    monthly_outflow: fromCents(input.monthlyOutflow),
    end_balance: fromCents(r.endBalance),
    lowest: { date: r.lowest.date, balance: fromCents(r.lowest.balance) },
    totals: {
      income: fromCents(r.totals.income),
      bills: fromCents(r.totals.bills),
      discretionary: fromCents(r.totals.discretionary),
      purchases: fromCents(r.totals.purchases),
    },
    points: r.points.map((p) => ({ date: p.date, balance: fromCents(p.balance) })),
    events: r.events.map((e) => ({ ...e, amount: fromCents(e.amount) })),
  };
}
