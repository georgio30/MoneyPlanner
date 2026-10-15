import { test } from 'node:test';
import assert from 'node:assert/strict';
import { budgetState, projectMonthEnd, projectWithHistory } from '../../src/services/budgets.service.js';
import { goalProgress } from '../../src/services/goals.service.js';
import { monthlyEquivalent } from '../../src/services/recurring.service.js';
import { assessPurchase, forecastBalance } from '../../src/services/forecast.service.js';
import { buildInsights, type InsightData } from '../../src/services/insights.service.js';

test('budget state thresholds', () => {
  assert.equal(budgetState(7900, 10000, 80), 'ok');
  assert.equal(budgetState(8000, 10000, 80), 'warning');
  assert.equal(budgetState(10000, 10000, 80), 'warning'); // exactly at the limit is not over
  assert.equal(budgetState(10001, 10000, 80), 'exceeded');
  assert.equal(projectMonthEnd(10000, 10, 30), 30000);
});

test('history-based projection does not multiply early lump sums', () => {
  // Rent 1,450 paid on the 2nd; on the 14th, previous months spent ~900 after the 14th.
  const spent = 145000 + 30000;
  assert.equal(projectWithHistory(spent, 3 * 90000, 3, 14, 31), spent + 90000);
  // A straight line would claim ~3,875.
  assert.equal(projectMonthEnd(spent, 14, 31), 387500);
  // No history yet: straight line.
  assert.equal(projectWithHistory(spent, 0, 0, 14, 31), 387500);
});

test('monthly equivalents', () => {
  assert.equal(monthlyEquivalent(1000, 'weekly'), 4333);
  assert.equal(monthlyEquivalent(12000, 'yearly'), 1000);
  assert.equal(monthlyEquivalent(3000, 'quarterly'), 1000);
});

test('goal progress and pacing', () => {
  const p = goalProgress(25000, 100000, '2027-04-14', '2026-10-14', 10000);
  assert.equal(p.percent, 25);
  assert.equal(p.remaining, 75000);
  assert.equal(p.monthsLeft, 6);
  assert.equal(p.monthlyNeeded, 12500);
  assert.equal(p.onTrack, false); // 100/month needs 7.5 months
  assert.ok(p.projectedDate && p.projectedDate > '2027-04-14');

  const done = goalProgress(100000, 100000, null, '2026-10-14', 0);
  assert.equal(done.percent, 100);
  assert.equal(done.remaining, 0);

  const overdue = goalProgress(0, 5000, '2026-01-01', '2026-10-14', 0);
  assert.equal(overdue.monthsLeft, 0);
  assert.equal(overdue.monthlyNeeded, 5000);
  assert.equal(overdue.onTrack, false);
});

test('forecast schedules bills/income and accrues discretionary spending', () => {
  const r = forecastBalance({
    start: '2026-10-14',
    days: 30,
    startBalance: 100000,
    recurring: [
      { name: 'Rent', type: 'expense', baseCents: 80000, frequency: 'monthly', nextDue: '2026-11-01', anchorDay: 1 },
      { name: 'Salary', type: 'income', baseCents: 300000, frequency: 'monthly', nextDue: '2026-10-25', anchorDay: 25 },
      { name: 'Late', type: 'expense', baseCents: 1000, frequency: 'monthly', nextDue: '2026-10-01', anchorDay: 1 },
    ],
    dailyDiscretionary: 1000.5,
    planned: [{ name: 'TV', date: '2026-10-20', baseCents: 50000 }],
  });
  assert.equal(r.points.length, 31);
  // The overdue bill is counted on day one.
  assert.equal(r.points[0]?.balance, 99000);
  assert.equal(r.totals.discretionary, Math.round(1000.5 * 30));
  // 'Late' is due Oct 1 (overdue) and again Nov 1, both inside the window.
  assert.equal(r.endBalance, 100000 - 2 * 1000 - 50000 + 300000 - 80000 - Math.round(1000.5 * 30));
  // The low point is the day before payday.
  assert.equal(r.lowest.date, '2026-10-24');
  assert.equal(r.events.filter((e) => e.kind === 'bill').length, 3);
});

test('purchase verdicts', () => {
  assert.equal(assessPurchase(-1, 50000), 'unsafe');
  assert.equal(assessPurchase(10000, 50000), 'tight');
  assert.equal(assessPurchase(60000, 50000), 'safe');
});

const fmt = (c: number) => `$${(c / 100).toFixed(2)}`;

test('insights flag spending spikes, overspending and untracked subscriptions', () => {
  const data: InsightData = {
    now: '2026-10-15',
    categoryMonths: [
      { month: '2026-07', category_id: 1, name: 'Dining', total: 20000 },
      { month: '2026-08', category_id: 1, name: 'Dining', total: 20000 },
      { month: '2026-09', category_id: 1, name: 'Dining', total: 20000 },
      { month: '2026-10', category_id: 1, name: 'Dining', total: 20000 }, // on pace for ~41,333
      { month: '2026-10', category_id: null, name: 'Uncategorized', total: 1000 },
    ],
    projected: new Map([['1', 41333]]),
    current: { income: 10000, expense: 21000 },
    previous: { income: 0, expense: 0 },
    budgets: [{ id: 3, category_name: 'Dining', amount: 300, spent: 200, projected: 413.33, state: 'ok' }],
    subscriptions: [{ label: 'Netflix', amount: 1599, months: 3 }],
    largeExpenses: [],
    fmt,
  };
  const insights = buildInsights(data);
  const keys = insights.map((i) => i.key);
  assert.ok(keys.includes('trend-up:1'), keys.join());
  assert.ok(keys.includes('budget-pace:3'));
  assert.ok(keys.includes('overspend'));
  assert.ok(keys.some((k) => k.startsWith('subscription:netflix')));
  assert.ok(keys.includes('top:1'));
  assert.equal(insights[0]?.severity, 'warning'); // warnings rank first
});

test('insights stay quiet without enough history', () => {
  const insights = buildInsights({
    now: '2026-10-15',
    categoryMonths: [{ month: '2026-10', category_id: 1, name: 'Dining', total: 90000 }],
    projected: new Map(),
    current: { income: 0, expense: 90000 },
    previous: { income: 0, expense: 0 },
    budgets: [],
    subscriptions: [],
    largeExpenses: [],
    fmt,
  });
  assert.deepEqual(insights.map((i) => i.key), ['top:1']);
});
