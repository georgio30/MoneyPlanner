// Seeds a demo account with ~5 months of realistic data through the public API.
// Usage: start the backend, then `npm run seed:demo` (API_URL defaults to localhost:3000).
const B = `${process.env.API_URL ?? 'http://localhost:3000'}/api`;
const email = `demo_${Date.now()}@test.local`;
const password = process.env.DEMO_PASSWORD ?? 'demo-password-1';
let token = '';

async function call(method, path, body) {
  const res = await fetch(B + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

const pad = (n) => String(n).padStart(2, '0');
const d = (offsetDays) => {
  const x = new Date();
  x.setDate(x.getDate() + offsetDays);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
};
const monthDay = (monthsAgo, day) => {
  const x = new Date();
  x.setDate(1);
  x.setMonth(x.getMonth() - monthsAgo);
  x.setDate(day);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
};

await call('POST', '/auth/register', { name: 'Demo User', email, password, base_currency: 'USD' });
token = (await call('POST', '/auth/login', { email, password })).token;

const cat = {};
for (const [name, type] of [['Salary', 'income'], ['Freelance', 'income'], ['Groceries', 'expense'], ['Dining', 'expense'], ['Transport', 'expense'], ['Rent', 'expense'], ['Subscriptions', 'expense'], ['Shopping', 'expense'], ['Utilities', 'expense']]) {
  cat[name] = (await call('POST', '/categories', { name, type })).id;
}

const today = new Date().getDate();
for (let m = 4; m >= 0; m--) {
  const lastDay = m === 0 ? today : 28;
  await call('POST', '/transactions', { type: 'income', amount: 4200, date: monthDay(m, 1), category_id: cat.Salary, description: 'Monthly salary' });
  await call('POST', '/transactions', { type: 'expense', amount: 1450, date: monthDay(m, 2), category_id: cat.Rent, description: 'Rent' });
  if (m > 0) await call('POST', '/transactions', { type: 'income', amount: 350 + m * 40, date: monthDay(m, 18), category_id: cat.Freelance, description: 'Design gig' });
  await call('POST', '/transactions', { type: 'expense', amount: 15.99, date: monthDay(m, 5), category_id: cat.Subscriptions, description: 'Netflix' });
  for (let day = 3; day <= lastDay; day += 4) {
    await call('POST', '/transactions', { type: 'expense', amount: 48 + ((day * 7 + m * 13) % 40), date: monthDay(m, day), category_id: cat.Groceries, description: 'Supermarket' });
  }
  // Dining spikes this month.
  const diningVisits = m === 0 ? 6 : 3;
  for (let i = 0; i < diningVisits; i++) {
    const day = Math.min(lastDay, 4 + i * 4);
    await call('POST', '/transactions', { type: 'expense', amount: 32 + i * 9, date: monthDay(m, day), category_id: cat.Dining, description: 'Restaurant' });
  }
  for (let day = 6; day <= lastDay; day += 7) {
    await call('POST', '/transactions', { type: 'expense', amount: 22.5, date: monthDay(m, day), category_id: cat.Transport, description: 'Transit pass top-up' });
  }
}
// A foreign-currency expense and one uncategorized.
await call('POST', '/transactions', { type: 'expense', amount: 89, currency: 'EUR', date: d(-3), category_id: cat.Shopping, description: 'Online order (EU shop)' });
await call('POST', '/transactions', { type: 'expense', amount: 12.4, date: d(-1), description: 'Coffee beans' });

await call('POST', '/recurring-bills', { name: 'Salary', type: 'income', amount: 4200, next_due_date: monthDay(-1, 1), category_id: cat.Salary });
await call('POST', '/recurring-bills', { name: 'Rent', amount: 1450, next_due_date: monthDay(-1, 2), category_id: cat.Rent, reminder_days: 5 });
await call('POST', '/recurring-bills', { name: 'Electricity', amount: 85, next_due_date: d(2), category_id: cat.Utilities });
await call('POST', '/recurring-bills', { name: 'Spotify', amount: 10.99, next_due_date: d(6), category_id: cat.Subscriptions, auto_pay: true });
await call('POST', '/recurring-bills', { name: 'Cloud storage', amount: 99, currency: 'EUR', frequency: 'yearly', next_due_date: d(40), category_id: cat.Subscriptions });

await call('POST', '/budgets', { amount: 3200 });
await call('POST', '/budgets', { category_id: cat.Groceries, amount: 450 });
await call('POST', '/budgets', { category_id: cat.Dining, amount: 160, alert_threshold: 75 });
await call('POST', '/budgets', { category_id: cat.Transport, amount: 120 });

const fund = await call('POST', '/goals', { name: 'Emergency fund', target_amount: 6000 });
for (const [amt, off] of [[800, -80], [600, -50], [500, -20]]) await call('POST', `/goals/${fund.id}/contributions`, { amount: amt, date: d(off) });
const trip = await call('POST', '/goals', { name: 'Japan trip', target_amount: 3500, target_date: d(240) });
await call('POST', `/goals/${trip.id}/contributions`, { amount: 400, date: d(-30) });

const laptop = await call('POST', '/planned-purchases', { name: 'Laptop', estimated_cost: 1600, target_price: 1400, priority: 'high', category_id: cat.Shopping, target_date: d(45) });
await call('POST', `/planned-purchases/${laptop.id}/quotes`, { store: 'TechMart', price: 1549, observed_on: d(-10), url: 'https://example.com/techmart' });
await call('POST', `/planned-purchases/${laptop.id}/quotes`, { store: 'TechMart', price: 1499, observed_on: d(-2), url: 'https://example.com/techmart' });
await call('POST', `/planned-purchases/${laptop.id}/quotes`, { store: 'EuroElectro', price: 1290, shipping: 25, currency: 'EUR', observed_on: d(-1), url: 'https://example.com/euro' });
await call('POST', `/planned-purchases/${laptop.id}/quotes`, { store: 'BigBox', price: 1579, shipping: 0, observed_on: d(0) });
await call('POST', '/planned-purchases', { name: 'Running shoes', estimated_cost: 140, priority: 'medium', category_id: cat.Shopping });
await call('POST', '/planned-purchases', { name: 'Standing desk', estimated_cost: 520, priority: 'low', category_id: cat.Shopping });

console.log(`Demo account created: ${email} (password from DEMO_PASSWORD or the default in this script)`);
