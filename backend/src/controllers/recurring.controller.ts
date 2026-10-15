import type { Response } from 'express';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import type { AuthRequest } from '../middleware/auth.middleware.js';
import { uid } from '../middleware/auth.middleware.js';
import { notFound } from '../lib/http.js';
import { centsToDecimal, fromCents } from '../lib/money.js';
import { FREQUENCIES } from '../lib/dates.js';
import {
  body, currency, idParam, optionalAmount, optionalBoolean, optionalDate, optionalEnum, optionalId, optionalInt,
  requiredAmount, requiredDate, requiredString,
} from '../lib/validate.js';
import { assertCategory } from '../services/categories.service.js';
import { getBaseCurrency } from '../services/users.service.js';
import {
  postOccurrence, processAutoPay, recurringMonthlyTotals, serializeBill,
} from '../services/recurring.service.js';

const SELECT = `SELECT r.*, c.name AS category_name
                FROM recurring_bills r
                LEFT JOIN categories c ON c.id = r.category_id`;

async function parseBill(req: AuthRequest) {
  const b = body(req);
  const userId = uid(req);
  const type = optionalEnum(b, 'type', ['income', 'expense'] as const, 'expense');
  const nextDue = requiredDate(b, 'next_due_date');
  const bill = {
    name: requiredString(b, 'name', 150),
    type,
    amount: requiredAmount(b, 'amount'),
    currency: currency(b, 'currency', await getBaseCurrency(userId)),
    categoryId: optionalId(b, 'category_id'),
    frequency: optionalEnum(b, 'frequency', FREQUENCIES, 'monthly'),
    nextDue,
    anchorDay: Number(nextDue.slice(8, 10)),
    autoPay: optionalBoolean(b, 'auto_pay', false),
    reminderDays: optionalInt(b, 'reminder_days', 0, 30, 3),
    active: optionalBoolean(b, 'active', true),
  };
  await assertCategory(userId, bill.categoryId, type);
  return bill;
}

export const listBills = async (req: AuthRequest, res: Response) => {
  const userId = uid(req);
  await processAutoPay(userId);
  const [[rows], monthly] = await Promise.all([
    pool.query<RowDataPacket[]>(`${SELECT} WHERE r.user_id = ? ORDER BY r.active DESC, r.next_due_date, r.name`, [userId]),
    recurringMonthlyTotals(userId),
  ]);
  return res.json({
    items: rows.map(serializeBill),
    monthly: {
      income: fromCents(monthly.income),
      expense: fromCents(monthly.expense),
      net: fromCents(monthly.income - monthly.expense),
    },
  });
};

export const createBill = async (req: AuthRequest, res: Response) => {
  const b = await parseBill(req);
  const [result] = await pool.query<ResultSetHeader>(
    `INSERT INTO recurring_bills
       (user_id, name, type, amount, currency, category_id, frequency, anchor_day, next_due_date, auto_pay, reminder_days, active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      uid(req), b.name, b.type, centsToDecimal(b.amount), b.currency, b.categoryId, b.frequency, b.anchorDay, b.nextDue,
      b.autoPay, b.reminderDays, b.active,
    ],
  );
  return res.status(201).json({ id: result.insertId });
};

export const updateBill = async (req: AuthRequest, res: Response) => {
  const id = idParam(req);
  const b = await parseBill(req);
  const [result] = await pool.query<ResultSetHeader>(
    `UPDATE recurring_bills
     SET name = ?, type = ?, amount = ?, currency = ?, category_id = ?, frequency = ?, anchor_day = ?,
         next_due_date = ?, auto_pay = ?, reminder_days = ?, active = ?
     WHERE id = ? AND user_id = ?`,
    [
      b.name, b.type, centsToDecimal(b.amount), b.currency, b.categoryId, b.frequency, b.anchorDay, b.nextDue,
      b.autoPay, b.reminderDays, b.active, id, uid(req),
    ],
  );
  if (result.affectedRows === 0) throw notFound('Recurring bill');
  return res.json({ id });
};

/** Past transactions keep their data; they just lose the link to the bill. */
export const deleteBill = async (req: AuthRequest, res: Response) => {
  const [result] = await pool.query<ResultSetHeader>('DELETE FROM recurring_bills WHERE id = ? AND user_id = ?', [
    idParam(req),
    uid(req),
  ]);
  if (result.affectedRows === 0) throw notFound('Recurring bill');
  return res.status(204).send();
};

/** Records the current occurrence (optionally with the actual amount, e.g. a variable utility bill). */
export const payBill = async (req: AuthRequest, res: Response) => {
  const b = body(req);
  const result = await postOccurrence(uid(req), idParam(req), {
    expectedDue: optionalDate(b, 'expected_due'),
    date: optionalDate(b, 'date'),
    amount: optionalAmount(b, 'amount'),
  });
  return res.json({ transaction_id: result.transactionId, posted_date: result.postedDate, next_due_date: result.nextDueDate });
};

/** Moves to the next occurrence without recording a transaction. */
export const skipBill = async (req: AuthRequest, res: Response) => {
  const result = await postOccurrence(uid(req), idParam(req), {
    skip: true,
    expectedDue: optionalDate(body(req), 'expected_due'),
  });
  return res.json({ next_due_date: result.nextDueDate });
};
