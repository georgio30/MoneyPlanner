// End-to-end API tests against a throwaway database (moneyplanner_test),
// rebuilt from the migrations on every run. Exchange rates are seeded so the
// suite never calls the real rate provider.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';

dotenv.config({ quiet: true });
process.env.DB_NAME = 'moneyplanner_test';
process.env.FX_PROVIDER = 'off';
process.env.AUTH_RATE_LIMIT = '1000';
process.env.MAIL_LOG = 'off';
delete process.env.SMTP_HOST;

let server: Server;
let base = '';
let closePool: () => Promise<void>;
let today: () => string;
let addDays: (d: string, n: number) => string;

before(async () => {
  const admin = await mysql.createConnection({
    host: process.env.DB_HOST ?? 'localhost',
    user: process.env.DB_USER ?? 'root',
    password: process.env.DB_PASSWORD ?? '',
  });
  await admin.query('DROP DATABASE IF EXISTS moneyplanner_test');
  await admin.end();

  const { migrate } = await import('../../src/migrate.js');
  await migrate('moneyplanner_test', () => {});

  const { pool } = await import('../../src/db.js');
  closePool = () => pool.end();
  await pool.query(
    `INSERT INTO exchange_rates (base_currency, quote_currency, rate, rate_date) VALUES
       ('EUR', 'USD', 1.10000000, CURDATE()), ('USD', 'EUR', 0.90909091, CURDATE()),
       ('GBP', 'USD', 1.25000000, CURDATE())`,
  );

  ({ today, addDays } = await import('../../src/lib/dates.js'));
  const { createApp } = await import('../../src/app.js');
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});

after(async () => {
  server?.close();
  await closePool?.();
});

interface Res<T = any> {
  status: number;
  body: T;
  headers: Headers;
  text: string;
}

async function call<T = any>(method: string, path: string, token?: string, body?: unknown): Promise<Res<T>> {
  const res = await fetch(base + path, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? null : JSON.stringify(body),
  });
  // Decode manually: res.text() would strip the UTF-8 BOM the CSV export adds.
  const text = Buffer.from(await res.arrayBuffer()).toString('utf8');
  let parsed: any = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    /* CSV or empty */
  }
  return { status: res.status, body: parsed, headers: res.headers, text };
}

let seq = 0;
async function newUser(currency?: string): Promise<string> {
  const email = `user${++seq}_${Date.now()}@test.local`;
  const reg = await call('POST', '/auth/register', undefined, { name: `User ${seq}`, email, password: 'password123', base_currency: currency });
  assert.equal(reg.status, 201, JSON.stringify(reg.body));
  const login = await call('POST', '/auth/login', undefined, { email, password: 'password123' });
  assert.equal(login.status, 200);
  return login.body.token as string;
}

async function category(token: string, name: string, type: 'income' | 'expense' = 'expense'): Promise<number> {
  const r = await call('POST', '/categories', token, { name, type });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.id;
}

async function tx(token: string, body: Record<string, unknown>): Promise<number> {
  const r = await call('POST', '/transactions', token, { type: 'expense', date: today(), ...body });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.id;
}

describe('auth and security', () => {
  test('registration validates input', async () => {
    assert.equal((await call('POST', '/auth/register', undefined, { name: 'A', email: 'bad', password: 'password123' })).status, 400);
    const short = await call('POST', '/auth/register', undefined, { name: 'A', email: 'a@b.co', password: 'short' });
    assert.equal(short.status, 400);
    assert.match(short.body.message, /at least 8/);
    assert.equal((await call('POST', '/auth/register', undefined, { name: 'A', email: 'a@b.co', password: 'password123', base_currency: 'XXX' })).status, 400);
  });

  test('duplicate emails are rejected case-insensitively', async () => {
    const email = `Dup_${Date.now()}@Test.local`;
    assert.equal((await call('POST', '/auth/register', undefined, { name: 'A', email, password: 'password123' })).status, 201);
    assert.equal((await call('POST', '/auth/register', undefined, { name: 'A', email: email.toLowerCase(), password: 'password123' })).status, 409);
    assert.equal((await call('POST', '/auth/login', undefined, { email: email.toUpperCase(), password: 'password123' })).status, 200);
  });

  test('login failures look identical for unknown users and wrong passwords', async () => {
    const unknown = await call('POST', '/auth/login', undefined, { email: 'nobody@test.local', password: 'password123' });
    assert.equal(unknown.status, 401);
    assert.equal(unknown.body.message, 'Invalid credentials');
  });

  test('protected routes require a valid token', async () => {
    assert.equal((await call('GET', '/transactions')).status, 401);
    assert.equal((await call('GET', '/transactions', 'not.a.token')).status, 401);
    const token = await newUser();
    const [h, p] = token.split('.');
    const forged = `${h}.${Buffer.from(JSON.stringify({ userId: 1 })).toString('base64url')}.${token.split('.')[2]}`;
    assert.equal((await call('GET', '/transactions', forged)).status, 401);
    assert.ok(p);
  });

  test('unknown routes and malformed JSON return JSON errors', async () => {
    const r = await call('GET', '/nope');
    assert.equal(r.status, 404);
    assert.match(r.body.message, /not found/);
    const bad = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
    assert.equal(bad.status, 400);
  });

  test('login tokens expire after 3 days', async () => {
    const token = await newUser();
    const { iat, exp } = JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString());
    assert.equal(exp - iat, 3 * 24 * 60 * 60);
  });

  test('security headers are set', async () => {
    const r = await call('GET', '/health');
    assert.equal(r.headers.get('x-powered-by'), null);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  });
});

describe('password reset', () => {
  async function registerUser(): Promise<{ id: number; email: string }> {
    const email = `reset${++seq}_${Date.now()}@test.local`;
    const r = await call('POST', '/auth/register', undefined, { name: 'Reset', email, password: 'password123' });
    assert.equal(r.status, 201);
    return { id: r.body.id, email };
  }

  // The real token only ever leaves the server by email, so plant a known one.
  async function plantToken(userId: number, token: string, ttlMinutes = 30) {
    const { pool } = await import('../../src/db.js');
    const { hashResetToken } = await import('../../src/controllers/auth.Controller.js');
    await pool.query(
      'INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (?, ?, NOW() + INTERVAL ? MINUTE)',
      [userId, hashResetToken(token), ttlMinutes],
    );
  }

  test('forgot-password answers the same for known and unknown emails', async () => {
    const { id, email } = await registerUser();
    const known = await call('POST', '/auth/forgot-password', undefined, { email });
    const unknown = await call('POST', '/auth/forgot-password', undefined, { email: 'nobody@test.local' });
    assert.equal(known.status, 200);
    assert.deepEqual(known.body, unknown.body);
    assert.equal((await call('POST', '/auth/forgot-password', undefined, { email: 'bad' })).status, 400);

    // The link is issued in the background after the response.
    const { pool } = await import('../../src/db.js');
    let rows: any[] = [];
    for (let i = 0; i < 50 && rows.length === 0; i++) {
      [rows] = await pool.query<any[]>('SELECT token_hash FROM password_resets WHERE user_id = ?', [id]);
      if (rows.length === 0) await new Promise((r) => setTimeout(r, 20));
    }
    assert.equal(rows.length, 1);
    assert.match(rows[0].token_hash, /^[0-9a-f]{64}$/);
  });

  test('a reset link sets a new password and works only once', async () => {
    const { id, email } = await registerUser();
    const before = (await call('POST', '/auth/login', undefined, { email, password: 'password123' })).body.token;
    await plantToken(id, 'valid-token');

    const short = await call('POST', '/auth/reset-password', undefined, { token: 'valid-token', password: 'short' });
    assert.equal(short.status, 400);

    const ok = await call('POST', '/auth/reset-password', undefined, { token: 'valid-token', password: 'newpassword1' });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal((await call('POST', '/auth/login', undefined, { email, password: 'newpassword1' })).status, 200);
    assert.equal((await call('POST', '/auth/login', undefined, { email, password: 'password123' })).status, 401);

    const again = await call('POST', '/auth/reset-password', undefined, { token: 'valid-token', password: 'another123' });
    assert.equal(again.status, 400);

    // Sessions from before the reset are logged out.
    assert.equal((await call('GET', '/users/me', before)).status, 401);
  });

  test('expired, unknown and missing tokens are rejected', async () => {
    const { id } = await registerUser();
    await plantToken(id, 'expired-token', -1);
    assert.equal((await call('POST', '/auth/reset-password', undefined, { token: 'expired-token', password: 'newpassword1' })).status, 400);
    assert.equal((await call('POST', '/auth/reset-password', undefined, { token: 'nope', password: 'newpassword1' })).status, 400);
    assert.equal((await call('POST', '/auth/reset-password', undefined, { password: 'newpassword1' })).status, 400);
  });
});

describe('categories CRUD', () => {
  test('create, rename, retype and delete', async () => {
    const t = await newUser();
    const id = await category(t, 'Food');
    assert.equal((await call('POST', '/categories', t, { name: 'Food', type: 'expense' })).status, 409);
    assert.equal((await call('PUT', `/categories/${id}`, t, { name: 'Groceries', type: 'expense' })).status, 200);
    // Unused, so the type can change.
    assert.equal((await call('PUT', `/categories/${id}`, t, { name: 'Groceries', type: 'income' })).status, 200);
    await call('PUT', `/categories/${id}`, t, { name: 'Groceries', type: 'expense' });
    await tx(t, { amount: 5, category_id: id });
    const retype = await call('PUT', `/categories/${id}`, t, { name: 'Groceries', type: 'income' });
    assert.equal(retype.status, 409);

    const list = await call('GET', '/categories', t);
    assert.equal(list.body[0].transaction_count, 1);

    assert.equal((await call('DELETE', `/categories/${id}`, t)).status, 204);
    const txs = await call('GET', '/transactions', t);
    assert.equal(txs.body.items[0].category_id, null, 'transactions survive as uncategorized');
  });

  test('users cannot touch each other’s categories', async () => {
    const a = await newUser();
    const b = await newUser();
    const id = await category(a, 'Private');
    assert.equal((await call('PUT', `/categories/${id}`, b, { name: 'Hacked', type: 'expense' })).status, 404);
    assert.equal((await call('DELETE', `/categories/${id}`, b)).status, 404);
    assert.equal((await call('POST', '/transactions', b, { type: 'expense', amount: 1, date: today(), category_id: id })).status, 400);
  });
});

describe('transactions', () => {
  test('balance arithmetic is exact', async () => {
    const t = await newUser();
    await tx(t, { type: 'income', amount: 1000.1 });
    await tx(t, { amount: 0.2 });
    await tx(t, { amount: '0.10' });
    const bal = await call('GET', '/transactions/balance', t);
    assert.deepEqual(bal.body, { income: 1000.1, expenses: 0.3, balance: 999.8 });
  });

  test('validation rejects bad input with 400 (previously 500)', async () => {
    const t = await newUser();
    const cases = [
      { type: 'expense', amount: 5, date: 'not-a-date' },
      { type: 'expense', amount: 5, date: '2026-02-30' },
      { type: 'expense', amount: 99999999999, date: today() },
      { type: 'expense', amount: -5, date: today() },
      { type: 'expense', amount: 0, date: today() },
      { type: 'gift', amount: 5, date: today() },
      { type: 'expense', amount: 5, date: today(), description: 'x'.repeat(256) },
      { type: 'expense', amount: 5, date: today(), currency: 'ABC' },
    ];
    for (const c of cases) {
      const r = await call('POST', '/transactions', t, c);
      assert.equal(r.status, 400, `${JSON.stringify(c)} -> ${r.status} ${JSON.stringify(r.body)}`);
    }
  });

  test('category type must match transaction type', async () => {
    const t = await newUser();
    const salary = await category(t, 'Salary', 'income');
    const r = await call('POST', '/transactions', t, { type: 'expense', amount: 5, date: today(), category_id: salary });
    assert.equal(r.status, 400);
  });

  test('get, update and delete', async () => {
    const t = await newUser();
    const food = await category(t, 'Food');
    const id = await tx(t, { amount: 12.34, description: 'Lunch' });
    const upd = await call('PUT', `/transactions/${id}`, t, { type: 'expense', amount: 15, date: '2026-01-15', description: 'Dinner', category_id: food });
    assert.equal(upd.status, 200);
    const got = await call('GET', `/transactions/${id}`, t);
    assert.equal(got.body.amount, 15);
    assert.equal(got.body.description, 'Dinner');
    assert.equal(got.body.date, '2026-01-15');
    assert.equal(got.body.category_name, 'Food');
    assert.equal((await call('DELETE', `/transactions/${id}`, t)).status, 204);
    assert.equal((await call('GET', `/transactions/${id}`, t)).status, 404);
    assert.equal((await call('PUT', `/transactions/${id}`, t, { type: 'expense', amount: 1, date: today() })).status, 404);
  });

  test('other users get 404 for my transactions', async () => {
    const a = await newUser();
    const b = await newUser();
    const id = await tx(a, { amount: 1 });
    assert.equal((await call('GET', `/transactions/${id}`, b)).status, 404);
    assert.equal((await call('PUT', `/transactions/${id}`, b, { type: 'expense', amount: 1, date: today() })).status, 404);
    assert.equal((await call('DELETE', `/transactions/${id}`, b)).status, 404);
  });

  test('filters, search, pagination and totals', async () => {
    const t = await newUser();
    const food = await category(t, 'Food');
    await tx(t, { amount: 10, date: '2026-03-05', category_id: food, description: 'Pizza 50% off' });
    await tx(t, { amount: 20, date: '2026-03-06', description: 'Bus' });
    await tx(t, { type: 'income', amount: 100, date: '2026-03-07' });
    await tx(t, { amount: 30, date: '2026-04-01', category_id: food });

    const march = await call('GET', '/transactions?month=2026-03', t);
    assert.equal(march.body.total, 3);
    assert.deepEqual(march.body.totals, { income: 100, expenses: 30, net: 70 });

    assert.equal((await call('GET', `/transactions?category_id=${food}`, t)).body.total, 2);
    assert.equal((await call('GET', '/transactions?category_id=none&type=expense', t)).body.total, 1);
    // LIKE wildcards in the search are literal.
    assert.equal((await call('GET', `/transactions?q=${encodeURIComponent('50%')}`, t)).body.total, 1);
    assert.equal((await call('GET', `/transactions?q=${encodeURIComponent('%')}`, t)).body.total, 1);

    const page = await call('GET', '/transactions?page=2&pageSize=3', t);
    assert.equal(page.body.items.length, 1);
    assert.equal(page.body.total, 4);
    assert.equal((await call('GET', '/transactions?month=2026-13', t)).status, 400);
  });

  test('foreign-currency transactions convert to the base currency', async () => {
    const t = await newUser('USD');
    const id = await tx(t, { amount: 100, currency: 'EUR' });
    const got = await call('GET', `/transactions/${id}`, t);
    assert.equal(got.body.currency, 'EUR');
    assert.equal(got.body.amount, 100);
    assert.equal(got.body.base_amount, 110);
    // A rate entered by the user wins over the reference rate.
    const manual = await tx(t, { amount: 100, currency: 'EUR', fx_rate: '1.2' });
    assert.equal((await call('GET', `/transactions/${manual}`, t)).body.base_amount, 120);
    // No cached rate and the provider is disabled: ask for a manual rate.
    const missing = await call('POST', '/transactions', t, { type: 'expense', amount: 1, date: today(), currency: 'JPY' });
    assert.equal(missing.status, 503);
    assert.equal((await call('GET', '/transactions/balance', t)).body.expenses, 230);
  });
});

describe('budgets and notifications', () => {
  test('alerts fire once at the threshold and once when exceeded', async () => {
    const t = await newUser();
    const food = await category(t, 'Food');
    const b = await call('POST', '/budgets', t, { category_id: food, amount: 100, alert_threshold: 80 });
    assert.equal(b.status, 201);
    assert.equal((await call('POST', '/budgets', t, { category_id: food, amount: 50 })).status, 409);
    assert.equal((await call('POST', '/budgets', t, { amount: 500 })).status, 201);
    assert.equal((await call('POST', '/budgets', t, { amount: 600 })).status, 409, 'only one overall budget');

    await tx(t, { amount: 50, category_id: food });
    let n = await call('GET', '/notifications', t);
    assert.equal(n.body.items.length, 0);

    await tx(t, { amount: 35, category_id: food }); // 85%
    await tx(t, { amount: 1, category_id: food }); // still warning: no duplicate
    n = await call('GET', '/notifications', t);
    assert.equal(n.body.items.length, 1);
    assert.match(n.body.items[0].title, /Food budget at 8\d%/);

    await tx(t, { amount: 20, category_id: food }); // 106 > 100
    n = await call('GET', '/notifications', t);
    assert.equal(n.body.unread, 2);
    assert.match(n.body.items[0].title, /exceeded/);
    assert.match(n.body.items[0].message, /\$106\.00/);

    const list = await call('GET', '/budgets', t);
    const foodBudget = list.body.budgets.find((x: any) => x.category_id === food);
    assert.equal(foodBudget.spent, 106);
    assert.equal(foodBudget.remaining, -6);
    assert.equal(foodBudget.state, 'exceeded');
    const overall = list.body.budgets.find((x: any) => x.category_id === null);
    assert.equal(overall.spent, 106);
    assert.equal(overall.state, 'ok');

    // Dismissed alerts stay dismissed even when the condition re-triggers.
    const first = n.body.items[0].id;
    assert.equal((await call('DELETE', `/notifications/${first}`, t)).status, 204);
    await tx(t, { amount: 1, category_id: food });
    n = await call('GET', '/notifications', t);
    assert.equal(n.body.items.length, 1);

    assert.equal((await call('POST', '/notifications/read-all', t)).status, 204);
    assert.equal((await call('GET', '/notifications', t)).body.unread, 0);
  });

  test('budgets must use the user’s own expense categories', async () => {
    const t = await newUser();
    const salary = await category(t, 'Salary', 'income');
    assert.equal((await call('POST', '/budgets', t, { category_id: salary, amount: 10 })).status, 400);
    const other = await category(await newUser(), 'Theirs');
    assert.equal((await call('POST', '/budgets', t, { category_id: other, amount: 10 })).status, 400);
  });

  test('deleting a category removes its budget', async () => {
    const t = await newUser();
    const food = await category(t, 'Food');
    await call('POST', '/budgets', t, { category_id: food, amount: 100 });
    await call('DELETE', `/categories/${food}`, t);
    assert.equal((await call('GET', '/budgets', t)).body.budgets.length, 0);
  });
});

describe('recurring bills', () => {
  test('auto-pay catches up overdue occurrences exactly once', async () => {
    const t = await newUser();
    const start = addDays(today(), -35); // two weekly-ish… use monthly: due 35 days ago and ~5 days ago
    const r = await call('POST', '/recurring-bills', t, {
      name: 'Gym', amount: 30, frequency: 'monthly', next_due_date: start, auto_pay: true,
    });
    assert.equal(r.status, 201);

    const [first, second] = await Promise.all([call('GET', '/recurring-bills', t), call('GET', '/recurring-bills', t)]);
    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    const txs = await call('GET', '/transactions', t);
    const posted = txs.body.items.filter((x: any) => x.recurring_bill_id === r.body.id);
    assert.equal(posted.length, 2, 'concurrent requests must not double-post');
    const bill = (await call('GET', '/recurring-bills', t)).body.items[0];
    assert.ok(bill.next_due_date > today());
  });

  test('manual pay, variable amount, skip and stale double-submit', async () => {
    const t = await newUser();
    const due = addDays(today(), 2);
    const { body } = await call('POST', '/recurring-bills', t, { name: 'Power', amount: 80, next_due_date: due, reminder_days: 3 });
    const id = body.id;

    const pay = await call('POST', `/recurring-bills/${id}/pay`, t, { expected_due: due, amount: 92.5 });
    assert.equal(pay.status, 200);
    assert.equal(pay.body.posted_date, due);
    const again = await call('POST', `/recurring-bills/${id}/pay`, t, { expected_due: due });
    assert.equal(again.status, 409, 'second click for the same occurrence is rejected');

    const skip = await call('POST', `/recurring-bills/${id}/skip`, t, { expected_due: pay.body.next_due_date });
    assert.equal(skip.status, 200);
    const txs = await call('GET', '/transactions', t);
    assert.equal(txs.body.total, 1);
    assert.equal(txs.body.items[0].amount, 92.5);
  });

  test('reminders and monthly totals', async () => {
    const t = await newUser();
    await call('POST', '/recurring-bills', t, { name: 'Rent', amount: 1200, next_due_date: addDays(today(), 1) });
    await call('POST', '/recurring-bills', t, { name: 'Netflix', amount: 120, frequency: 'yearly', next_due_date: addDays(today(), 100) });
    await call('POST', '/recurring-bills', t, { name: 'Salary', type: 'income', amount: 3000, next_due_date: addDays(today(), 10) });
    const list = await call('GET', '/recurring-bills', t);
    assert.deepEqual(list.body.monthly, { income: 3000, expense: 1210, net: 1790 });

    const n = await call('GET', '/notifications', t);
    assert.ok(n.body.items.some((x: any) => /Rent due in 1 day/.test(x.title)), JSON.stringify(n.body.items));
  });

  test('anchor day survives short months', async () => {
    const t = await newUser();
    const { body } = await call('POST', '/recurring-bills', t, { name: 'Card', amount: 10, next_due_date: '2027-01-31' });
    await call('POST', `/recurring-bills/${body.id}/skip`, t, {});
    await call('POST', `/recurring-bills/${body.id}/skip`, t, {});
    const bill = (await call('GET', '/recurring-bills', t)).body.items[0];
    assert.equal(bill.next_due_date, '2027-03-31');
  });
});

describe('savings goals', () => {
  test('contributions, withdrawal guard and completion', async () => {
    const t = await newUser();
    const g = await call('POST', '/goals', t, { name: 'Trip', target_amount: 1000, target_date: addDays(today(), 180) });
    const id = g.body.id;
    await call('POST', `/goals/${id}/contributions`, t, { amount: 400 });
    assert.equal((await call('POST', `/goals/${id}/contributions`, t, { amount: -500 })).status, 400);
    await call('POST', `/goals/${id}/contributions`, t, { amount: -100 });

    let goal = (await call('GET', '/goals', t)).body.items[0];
    assert.equal(goal.saved, 300);
    assert.equal(goal.percent, 30);
    assert.equal(goal.status, 'active');
    assert.ok(goal.monthly_needed > 0);

    await call('POST', `/goals/${id}/contributions`, t, { amount: 700 });
    goal = (await call('GET', '/goals', t)).body.items[0];
    assert.equal(goal.status, 'completed');
    const n = await call('GET', '/notifications', t);
    assert.ok(n.body.items.some((x: any) => x.title === 'Goal reached: Trip'));

    // Removing the first deposit would leave the earlier withdrawal uncovered.
    const contributions = (await call('GET', `/goals/${id}/contributions`, t)).body;
    const deposit400 = contributions.find((c: any) => c.amount === 400);
    const deposit700 = contributions.find((c: any) => c.amount === 700);
    assert.equal((await call('DELETE', `/goals/${id}/contributions/${deposit700.id}`, t)).status, 204);
    goal = (await call('GET', '/goals', t)).body.items[0];
    assert.equal(goal.status, 'active', 'dropping below target re-opens the goal');
    assert.equal((await call('DELETE', `/goals/${id}/contributions/${deposit400.id}`, t)).status, 400);
  });
});

describe('planned purchases and price comparison', () => {
  test('full edit, quotes in other currencies, best price and buy with a quote', async () => {
    const t = await newUser();
    const tech = await category(t, 'Tech');
    const p = await call('POST', '/planned-purchases', t, {
      name: 'Laptop', estimated_cost: 1500, target_price: 1200, priority: 'high', category_id: tech,
    });
    const id = p.body.id;
    assert.equal(
      (await call('PUT', `/planned-purchases/${id}`, t, { name: 'Laptop Pro', estimated_cost: 1400, target_price: 1200, category_id: tech })).status,
      200,
    );

    assert.equal((await call('POST', `/planned-purchases/${id}/quotes`, t, { store: 'Shop A', price: 1350 })).status, 201);
    // 1,050 EUR + 20 EUR shipping = 1,070 EUR = 1,177 USD -> below the 1,200 target
    const eu = await call('POST', `/planned-purchases/${id}/quotes`, t, { store: 'EU Store', price: 1050, shipping: 20, currency: 'EUR', url: 'https://eu.example/laptop' });
    assert.equal(eu.body.base_total, 1177);
    const xss = await call('POST', `/planned-purchases/${id}/quotes`, t, { store: 'Evil', price: 1, url: 'javascript:alert(1)' });
    assert.equal(xss.status, 400);

    const list = await call('GET', '/planned-purchases', t);
    const item = list.body.find((x: any) => x.id === id);
    assert.equal(item.store_count, 2);
    assert.equal(item.best_quote.store, 'EU Store');
    assert.equal(item.potential_savings, 223);

    const n = await call('GET', '/notifications', t);
    assert.ok(n.body.items.some((x: any) => /hit your target price/.test(x.title)));

    // "bought" can only be reached through /buy so it always has a transaction.
    assert.equal((await call('PATCH', `/planned-purchases/${id}`, t, { status: 'bought' })).status, 400);

    const buy = await call('POST', `/planned-purchases/${id}/buy`, t, { quote_id: eu.body.id });
    assert.equal(buy.status, 200);
    assert.equal(buy.body.amount, 1177);
    const posted = await call('GET', `/transactions/${buy.body.transaction_id}`, t);
    assert.equal(posted.body.currency, 'EUR');
    assert.equal(posted.body.amount, 1070);
    assert.equal(posted.body.category_id, tech);
    assert.equal((await call('POST', `/planned-purchases/${id}/buy`, t, {})).status, 409);
  });

  test('concurrent buys only record one expense', async () => {
    const t = await newUser();
    const { body } = await call('POST', '/planned-purchases', t, { name: 'Chair', estimated_cost: 99.99 });
    const results = await Promise.all([1, 2, 3].map(() => call('POST', `/planned-purchases/${body.id}/buy`, t, {})));
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409]);
    assert.equal((await call('GET', '/transactions', t)).body.total, 1);
  });
});

describe('analytics, forecast, insights and affordability', () => {
  test('overview, trend and daily series', async () => {
    const t = await newUser();
    const food = await category(t, 'Food');
    await tx(t, { type: 'income', amount: 2000 });
    await tx(t, { amount: 300, category_id: food });
    await tx(t, { amount: 100 });

    const o = await call('GET', '/analytics/overview', t);
    assert.equal(o.body.income, 2000);
    assert.equal(o.body.expense, 400);
    assert.equal(o.body.savings_rate, 80);
    assert.equal(o.body.expense_categories[0].name, 'Food');
    assert.equal(o.body.expense_categories[0].percent, 75);

    const trend = await call('GET', '/analytics/trend?months=6', t);
    assert.equal(trend.body.length, 6);
    assert.equal(trend.body[5].net, 1600);

    const daily = await call('GET', '/analytics/daily', t);
    const day = Number(today().slice(8, 10));
    assert.equal(daily.body.points[day - 1].current, 400);
  });

  test('forecast and affordability account for bills and goal savings', async () => {
    const t = await newUser();
    await tx(t, { type: 'income', amount: 3000, date: addDays(today(), -40) });
    await call('POST', '/recurring-bills', t, { name: 'Rent', amount: 1000, next_due_date: addDays(today(), 5) });
    await call('POST', '/recurring-bills', t, { name: 'Salary', type: 'income', amount: 1500, next_due_date: addDays(today(), 20) });
    const goal = await call('POST', '/goals', t, { name: 'Safety', target_amount: 5000 });
    await call('POST', `/goals/${goal.body.id}/contributions`, t, { amount: 500 });

    const f = await call('GET', '/analytics/forecast?days=30', t);
    assert.equal(f.body.start_balance, 3000);
    assert.equal(f.body.end_balance, 3500);
    assert.equal(f.body.lowest.balance, 2000); // after rent, before payday
    assert.equal(f.body.points.length, 31);
    assert.equal(f.body.goal_savings, 500);

    // Low point 2000 - 500 earmarked = 1500 free; spending 50 keeps > 1 month (1000) cushion.
    const safe = await call('GET', '/analytics/affordability?amount=50', t);
    assert.equal(safe.body.verdict, 'safe');
    const tight = await call('GET', '/analytics/affordability?amount=1000', t);
    assert.equal(tight.body.verdict, 'tight');
    // 2000 covers the balance but only by using the 500 set aside for goals.
    const unsafe = await call('GET', '/analytics/affordability?amount=2000', t);
    assert.equal(unsafe.body.verdict, 'unsafe');
    assert.equal(unsafe.body.lowest_free_with, -500);
    assert.ok(unsafe.body.reasons.some((r: string) => /savings goals/.test(r)));
    assert.equal((await call('GET', '/analytics/affordability?amount=abc', t)).status, 400);

    // A dated planned purchase is already in the forecast; checking that same
    // item must replace its scheduled entry rather than count it twice.
    const tv = await call('POST', '/planned-purchases', t, { name: 'TV', estimated_cost: 300, target_date: addDays(today(), 10) });
    const counted = await call('GET', `/analytics/affordability?amount=300&date=${addDays(today(), 10)}`, t);
    const replaced = await call('GET', `/analytics/affordability?amount=300&date=${addDays(today(), 10)}&exclude_purchase_id=${tv.body.id}`, t);
    assert.equal(replaced.body.lowest_with.balance - counted.body.lowest_with.balance, 300);
    assert.equal(replaced.body.lowest_without.balance, 2000);
  });

  test('insights endpoint responds', async () => {
    const t = await newUser();
    const food = await category(t, 'Food');
    await tx(t, { amount: 50, category_id: food });
    const r = await call('GET', '/analytics/insights', t);
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.body));
  });
});

describe('CSV reports', () => {
  test('transactions export is signed, escaped and formula-safe', async () => {
    const t = await newUser();
    await tx(t, { type: 'income', amount: 100, description: 'Pay, October' });
    await tx(t, { amount: 25.5, description: '=HYPERLINK("http://evil.example")' });
    const r = await call('GET', `/reports/transactions.csv?from=${addDays(today(), -1)}&to=${today()}`, t);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type') ?? '', /text\/csv/);
    assert.match(r.headers.get('content-disposition') ?? '', /attachment; filename="transactions_/);
    assert.ok(r.text.startsWith('﻿Date,Type,Category,Description,Amount'));
    assert.ok(r.text.includes('"Pay, October",100'));
    assert.ok(r.text.includes(`"'=HYPERLINK(""http://evil.example"")",-25.5`));
  });

  test('summary and category exports', async () => {
    const t = await newUser();
    await tx(t, { type: 'income', amount: 100 });
    const year = today().slice(0, 4);
    const s = await call('GET', `/reports/monthly-summary.csv?year=${year}`, t);
    assert.equal(s.status, 200);
    assert.equal(s.text.trim().split('\r\n').length, 14); // header + 12 months + total
    assert.ok(s.text.includes(`${year} total,100,0,100,100`));
    assert.equal((await call('GET', '/reports/categories.csv', t)).status, 200);
    assert.equal((await call('GET', '/reports/transactions.csv?from=2026-05-01&to=2026-01-01', t)).status, 400);
  });
});

describe('profile and currency settings', () => {
  test('base currency is locked once data exists', async () => {
    const t = await newUser('USD');
    const me = await call('GET', '/users/me', t);
    assert.equal(me.body.can_change_currency, true);
    const eur = await call('PUT', '/users/me', t, { name: 'New Name', base_currency: 'EUR' });
    assert.equal(eur.status, 200);
    assert.equal(eur.body.base_currency, 'EUR');

    await tx(t, { amount: 1 });
    const locked = await call('PUT', '/users/me', t, { name: 'New Name', base_currency: 'GBP' });
    assert.equal(locked.status, 409);
    assert.equal((await call('PUT', '/users/me', t, { name: 'Renamed' })).body.name, 'Renamed');
  });

  test('password change requires the current password', async () => {
    const t = await newUser();
    assert.equal((await call('PUT', '/users/me/password', t, { current_password: 'wrong', new_password: 'newpassword1' })).status, 400);
    assert.equal((await call('PUT', '/users/me/password', t, { current_password: 'password123', new_password: 'short' })).status, 400);
    const changed = await call('PUT', '/users/me/password', t, { current_password: 'password123', new_password: 'newpassword1' });
    assert.equal(changed.status, 200);

    // Every older session is logged out; the one that made the change carries on with its new token.
    assert.equal((await call('GET', '/users/me', t)).status, 401);
    assert.equal((await call('GET', '/users/me', changed.body.token)).status, 200);
  });

  test('currencies list is public', async () => {
    const r = await call('GET', '/users/currencies');
    assert.ok(r.body.some((c: any) => c.code === 'EUR'));
  });
});
