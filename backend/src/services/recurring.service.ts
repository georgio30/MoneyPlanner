import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import { centsToDecimal, formatMoney, fromCents, toCents, type Cents } from '../lib/money.js';
import { addDays, daysBetween, nextOccurrence, today, type Frequency } from '../lib/dates.js';
import { conflict, notFound } from '../lib/http.js';
import { toBase } from './fx.service.js';
import { notify } from './notifications.service.js';
import { checkBudgetAlerts } from './budgets.service.js';

/** Safety cap when catching up a long-overdue auto-pay bill. */
const MAX_CATCH_UP = 24;

export function serializeBill(r: RowDataPacket) {
  return {
    id: r.id,
    name: r.name,
    type: r.type,
    amount: fromCents(toCents(r.amount)),
    currency: r.currency,
    category_id: r.category_id,
    category_name: r.category_name ?? null,
    frequency: r.frequency,
    next_due_date: r.next_due_date,
    auto_pay: Boolean(r.auto_pay),
    reminder_days: r.reminder_days,
    active: Boolean(r.active),
  };
}

/** Pure: normalizes a recurring amount to a monthly equivalent (cents). */
export function monthlyEquivalent(cents: Cents, frequency: Frequency): Cents {
  switch (frequency) {
    case 'weekly':
      return Math.round((cents * 52) / 12);
    case 'monthly':
      return cents;
    case 'quarterly':
      return Math.round(cents / 3);
    case 'yearly':
      return Math.round(cents / 12);
  }
}

/**
 * Posts the bill's current occurrence as a transaction and advances its due
 * date, atomically. `expectedDue` guards against double posting: if another
 * request already advanced the bill, this one fails with 409.
 */
export async function postOccurrence(
  userId: number,
  billId: number,
  opts: { expectedDue?: string | null; date?: string | null; amount?: Cents | null; skip?: boolean } = {},
): Promise<{ transactionId: number | null; postedDate: string; nextDueDate: string }> {
  const [bills] = await pool.query<RowDataPacket[]>('SELECT * FROM recurring_bills WHERE id = ? AND user_id = ?', [
    billId,
    userId,
  ]);
  const bill = bills[0];
  if (!bill) throw notFound('Recurring bill');

  const amount = opts.amount ?? toCents(bill.amount);
  // Rate lookup can hit the network, so do it before taking the row lock.
  const conversion = opts.skip ? null : await toBase(userId, bill.currency, amount);

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [locked] = await conn.query<RowDataPacket[]>(
      'SELECT next_due_date, active FROM recurring_bills WHERE id = ? FOR UPDATE',
      [billId],
    );
    const due = locked[0]?.next_due_date as string | undefined;
    if (!due || !locked[0]?.active || (opts.expectedDue && due !== opts.expectedDue)) {
      throw conflict('This bill was already updated; refresh and try again');
    }

    let transactionId: number | null = null;
    const postedDate = opts.date ?? due;
    if (conversion) {
      const [tx] = await conn.query<ResultSetHeader>(
        `INSERT INTO transactions
           (user_id, category_id, type, amount, currency, fx_rate, base_amount, description, date, recurring_bill_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          userId, bill.category_id, bill.type, centsToDecimal(amount), conversion.currency, conversion.fxRate,
          centsToDecimal(conversion.baseCents), bill.name, postedDate, billId,
        ],
      );
      transactionId = tx.insertId;
    }

    const nextDueDate = nextOccurrence(due, bill.frequency, bill.anchor_day);
    await conn.query('UPDATE recurring_bills SET next_due_date = ? WHERE id = ?', [nextDueDate, billId]);
    await conn.commit();

    if (conversion && bill.type === 'expense') await checkBudgetAlerts(userId, postedDate);
    return { transactionId, postedDate, nextDueDate };
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}

/** Posts every overdue auto-pay occurrence (for one user, or everyone when omitted). */
export async function processAutoPay(userId?: number): Promise<number> {
  const [bills] = await pool.query<RowDataPacket[]>(
    `SELECT id, user_id, name, next_due_date FROM recurring_bills
     WHERE active = TRUE AND auto_pay = TRUE AND next_due_date <= ? ${userId ? 'AND user_id = ?' : ''}`,
    userId ? [today(), userId] : [today()],
  );

  let posted = 0;
  for (const bill of bills) {
    let due = bill.next_due_date as string;
    for (let i = 0; i < MAX_CATCH_UP && due <= today(); i++) {
      try {
        const r = await postOccurrence(bill.user_id, bill.id, { expectedDue: due });
        posted++;
        due = r.nextDueDate;
      } catch (err) {
        // Another worker got there first, or the rate is unavailable: retry next run.
        if ((err as { status?: number }).status !== 409) console.warn(`Auto-pay failed for bill ${bill.id}:`, (err as Error).message);
        break;
      }
    }
    if (due !== bill.next_due_date) {
      await notify(bill.user_id, {
        type: 'bill',
        severity: 'info',
        title: `${bill.name} recorded`,
        message: `Automatic payment posted. Next due ${due}.`,
        link: '/recurring',
        dedupeKey: `bill-auto:${bill.id}:${bill.next_due_date}`,
      });
    }
  }
  return posted;
}

/** Reminders for bills due within their reminder window, and overdue manual bills. */
export async function remindUpcomingBills(userId?: number): Promise<void> {
  const now = today();
  const [bills] = await pool.query<RowDataPacket[]>(
    `SELECT id, user_id, name, type, amount, currency, next_due_date, reminder_days, auto_pay
     FROM recurring_bills
     WHERE active = TRUE AND type = 'expense' AND next_due_date <= ? ${userId ? 'AND user_id = ?' : ''}`,
    userId ? [addDays(now, 31), userId] : [addDays(now, 31)],
  );

  for (const bill of bills) {
    const days = daysBetween(now, bill.next_due_date);
    const amount = formatMoney(toCents(bill.amount), bill.currency);
    if (days < 0 && !bill.auto_pay) {
      await notify(bill.user_id, {
        type: 'bill',
        severity: 'error',
        title: `${bill.name} is overdue`,
        message: `${amount} was due on ${bill.next_due_date}. Mark it paid or skip it.`,
        link: '/recurring',
        dedupeKey: `bill-overdue:${bill.id}:${bill.next_due_date}`,
      });
    } else if (days >= 0 && days <= bill.reminder_days) {
      await notify(bill.user_id, {
        type: 'bill',
        severity: 'warning',
        title: days === 0 ? `${bill.name} is due today` : `${bill.name} due in ${days} day${days === 1 ? '' : 's'}`,
        message: `${amount} on ${bill.next_due_date}${bill.auto_pay ? ' (will be recorded automatically)' : ''}.`,
        link: '/recurring',
        dedupeKey: `bill-due:${bill.id}:${bill.next_due_date}`,
      });
    }
  }
}

/** Monthly-equivalent totals of active recurring items, in base currency. */
export async function recurringMonthlyTotals(userId: number): Promise<{ income: Cents; expense: Cents }> {
  const [bills] = await pool.query<RowDataPacket[]>(
    'SELECT type, amount, currency, frequency FROM recurring_bills WHERE user_id = ? AND active = TRUE',
    [userId],
  );
  const totals = { income: 0, expense: 0 };
  for (const b of bills) {
    const baseCents = await billBaseCents(userId, b);
    totals[b.type as 'income' | 'expense'] += monthlyEquivalent(baseCents, b.frequency);
  }
  return totals;
}

/**
 * A bill's amount in base currency at today's rate. Used for estimates only
 * (forecast, totals), so if no rate was ever available it degrades to the raw
 * amount rather than failing the whole page.
 */
export async function billBaseCents(userId: number, bill: RowDataPacket): Promise<Cents> {
  try {
    return (await toBase(userId, bill.currency, toCents(bill.amount))).baseCents;
  } catch {
    return toCents(bill.amount);
  }
}
