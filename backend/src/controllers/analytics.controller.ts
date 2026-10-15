import type { Response } from 'express';
import type { AuthRequest } from '../middleware/auth.middleware.js';
import { uid } from '../middleware/auth.middleware.js';
import { badRequest } from '../lib/http.js';
import { formatMoney, fromCents, toCents } from '../lib/money.js';
import { getBaseCurrency } from '../services/users.service.js';
import { daysBetween, monthOf, today } from '../lib/dates.js';
import { queryDate, queryInt, queryMonth, queryString } from '../lib/validate.js';
import { dailyCumulative, monthlyTotals, overview, serializeMonth } from '../services/analytics.service.js';
import { assessPurchase, buildForecastInput, forecastBalance, serializeForecast } from '../services/forecast.service.js';
import { buildInsights, loadInsightData } from '../services/insights.service.js';
import { getBudgetStatuses } from '../services/budgets.service.js';

export const getOverview = async (req: AuthRequest, res: Response) => {
  const month = queryMonth(req.query.month) ?? monthOf(today());
  return res.json(await overview(uid(req), month));
};

export const getTrend = async (req: AuthRequest, res: Response) => {
  const months = queryInt(req.query.months, 'months', 1, 36, 12);
  const end = queryMonth(req.query.end) ?? monthOf(today());
  return res.json((await monthlyTotals(uid(req), end, months)).map(serializeMonth));
};

export const getDaily = async (req: AuthRequest, res: Response) => {
  const month = queryMonth(req.query.month) ?? monthOf(today());
  return res.json(await dailyCumulative(uid(req), month));
};

export const getForecast = async (req: AuthRequest, res: Response) => {
  const days = queryInt(req.query.days, 'days', 7, 365, 90);
  const includePlanned = queryString(req.query.include_planned) !== 'false';
  const input = await buildForecastInput(uid(req), days, includePlanned);
  return res.json(serializeForecast(input, forecastBalance(input)));
};

export const getInsights = async (req: AuthRequest, res: Response) => {
  return res.json(buildInsights(await loadInsightData(uid(req))));
};

/**
 * "Can I afford this?" — simulates the purchase inside the forecast and
 * checks the projected low point of free-to-spend money and the budget impact.
 */
export const getAffordability = async (req: AuthRequest, res: Response) => {
  const amountText = queryString(req.query.amount);
  let amount: number;
  try {
    amount = toCents(amountText ?? '');
  } catch {
    throw badRequest('amount must be a number');
  }
  if (amount <= 0) throw badRequest('amount must be greater than 0');
  const date = queryDate(req.query.date, 'date') ?? today();
  if (date < today()) throw badRequest('date cannot be in the past');
  const categoryId = queryString(req.query.category_id);
  // When checking a planned item, its own scheduled entry must not count twice.
  const excludeId = Number(queryString(req.query.exclude_purchase_id) ?? 0);

  // Look at least 60 days past the purchase so later bills are accounted for.
  const days = Math.min(365, Math.max(90, daysBetween(today(), date) + 60));
  const full = await buildForecastInput(uid(req), days, true);
  const input = { ...full, planned: full.planned.filter((p) => p.id !== excludeId) };
  const without = forecastBalance(input);
  const withPurchase = forecastBalance({
    ...input,
    planned: [...input.planned, { name: 'This purchase', date, baseCents: amount }],
  });

  const lowestFree = withPurchase.lowest.balance - input.goalSavings;
  const verdict = assessPurchase(lowestFree, input.monthlyOutflow);
  const reasons: string[] = [];
  if (verdict === 'unsafe') {
    const base = await getBaseCurrency(uid(req));
    reasons.push(`Your free-to-spend balance is projected to drop to ${formatMoney(lowestFree, base)} on ${withPurchase.lowest.date}.`);
  } else if (verdict === 'tight') {
    reasons.push('It would leave less than one month of typical spending as a cushion.');
  }
  if (input.goalSavings > 0 && withPurchase.lowest.balance >= 0 && lowestFree < 0) {
    reasons.push('You could only pay for it by dipping into money set aside for savings goals.');
  }

  let budget = null;
  if (categoryId && monthOf(date) === monthOf(today())) {
    const status = (await getBudgetStatuses(uid(req), monthOf(date))).find((b) => String(b.category_id) === categoryId);
    if (status) {
      const after = toCents(status.spent) + amount;
      const limit = toCents(status.amount);
      budget = { category_name: status.category_name, limit: status.amount, spent_after: fromCents(after), exceeds: after > limit };
      if (after > limit) reasons.push(`It would push your ${status.category_name} budget over its limit.`);
    }
  }

  return res.json({
    amount: fromCents(amount),
    date,
    verdict: budget?.exceeds && verdict === 'safe' ? 'tight' : verdict,
    reasons,
    balance_now: fromCents(input.startBalance),
    goal_savings: fromCents(input.goalSavings),
    lowest_without: { date: without.lowest.date, balance: fromCents(without.lowest.balance) },
    lowest_with: { date: withPurchase.lowest.date, balance: fromCents(withPurchase.lowest.balance) },
    lowest_free_with: fromCents(lowestFree),
    monthly_outflow: fromCents(input.monthlyOutflow),
    budget,
  });
};
