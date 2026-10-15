import type { Response } from 'express';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import type { AuthRequest } from '../middleware/auth.middleware.js';
import { uid } from '../middleware/auth.middleware.js';
import { notFound } from '../lib/http.js';
import { centsToDecimal, formatMoney, fromCents, toCents } from '../lib/money.js';
import { today } from '../lib/dates.js';
import {
  body, currency, idParam, optionalDate, optionalRate, optionalUrl, requiredAmount, requiredString,
} from '../lib/validate.js';
import { toBase } from '../services/fx.service.js';
import { getBaseCurrency } from '../services/users.service.js';
import { latestQuotesByPurchase } from '../services/priceQuotes.service.js';
import { notify } from '../services/notifications.service.js';

export const addQuote = async (req: AuthRequest, res: Response) => {
  const userId = uid(req);
  const purchaseId = idParam(req);
  const b = body(req);
  const store = requiredString(b, 'store', 100);
  const price = requiredAmount(b, 'price');
  const shipping = b.shipping === undefined || b.shipping === null || b.shipping === '' ? 0 : requiredAmount(b, 'shipping', { allowZero: true });
  const base = await getBaseCurrency(userId);
  const cur = currency(b, 'currency', base);
  const url = optionalUrl(b, 'url');
  const observedOn = optionalDate(b, 'observed_on') ?? today();

  const [purchases] = await pool.query<RowDataPacket[]>(
    'SELECT name, target_price, status FROM planned_purchases WHERE id = ? AND user_id = ?',
    [purchaseId, userId],
  );
  const purchase = purchases[0];
  if (!purchase) throw notFound('Planned purchase');

  const { baseCents } = await toBase(userId, cur, price + shipping, optionalRate(b, 'fx_rate'));
  const previousBest = (await latestQuotesByPurchase(userId, purchaseId)).get(purchaseId)?.[0];

  const [result] = await pool.query<ResultSetHeader>(
    `INSERT INTO price_quotes (user_id, planned_purchase_id, store, price, shipping, currency, base_total, url, observed_on)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [userId, purchaseId, store, centsToDecimal(price), centsToDecimal(shipping), cur, centsToDecimal(baseCents), url, observedOn],
  );

  if (purchase.status === 'planned') {
    const target = purchase.target_price === null ? null : toCents(purchase.target_price);
    const fmt = (c: number) => formatMoney(c, base);
    if (target !== null && baseCents <= target) {
      await notify(userId, {
        type: 'price',
        severity: 'success',
        title: `${purchase.name} hit your target price`,
        message: `${store} has it for ${fmt(baseCents)}, at or below your target of ${fmt(target)}.`,
        link: '/purchases',
        dedupeKey: `price-target:${purchaseId}:${store}:${baseCents}`,
      });
    } else if (previousBest && baseCents < toCents(previousBest.base_total)) {
      await notify(userId, {
        type: 'price',
        severity: 'info',
        title: `New lowest price for ${purchase.name}`,
        message: `${store}: ${fmt(baseCents)} (previous best ${fmt(toCents(previousBest.base_total))} at ${previousBest.store}).`,
        link: '/purchases',
        dedupeKey: `price-low:${purchaseId}:${baseCents}`,
      });
    }
  }

  return res.status(201).json({ id: result.insertId, base_total: fromCents(baseCents) });
};

export const deleteQuote = async (req: AuthRequest, res: Response) => {
  const [result] = await pool.query<ResultSetHeader>(
    'DELETE FROM price_quotes WHERE id = ? AND planned_purchase_id = ? AND user_id = ?',
    [idParam(req, 'quoteId'), idParam(req), uid(req)],
  );
  if (result.affectedRows === 0) throw notFound('Price quote');
  return res.status(204).send();
};
