# Money Planner

A personal finance and shopping assistant: transactions, monthly budgets with alerts, recurring bills,
savings goals, balance forecasting, smart insights, store price comparison with affordability checks,
CSV reports, in-app notifications and multi-currency support.

**Stack:** Express 5 · TypeScript · MySQL · JWT — React 19 · React Query · Axios · Ant Design · Recharts

## Getting started

```bash
# backend
cd backend
cp .env.example .env        # fill in DB credentials and a long random JWT_SECRET
npm install
npm run migrate             # creates the database if needed and applies db/migrations/*.sql
npm run dev                 # http://localhost:3000

# frontend
cd frontend
npm install
npm run dev                 # http://localhost:5173
```

Optional: `npm run seed:demo` (backend, with the server running) creates a demo account with five months
of realistic data.

## Scripts (backend)

| Script | What it does |
| --- | --- |
| `npm run dev` | API with hot reload |
| `npm run migrate` | Applies pending migrations, tracked in `schema_migrations` |
| `npm test` | Unit + integration tests (integration uses a throwaway `moneyplanner_test` database) |
| `npm run typecheck` | TypeScript check of `src/` and `test/` |
| `npm run seed:demo` | Demo account via the public API |

Schema changes go in a new numbered file in `backend/db/migrations/`; never edit one that has been applied.

## Architecture

```
backend/src
  app.ts              Express app: security middleware, routes, JSON 404 + error handler
  index.ts            Starts the server and the hourly scheduler
  migrate.ts          Migration runner
  routes/             URL → controller wiring (all non-auth routes require a JWT)
  controllers/        HTTP layer: validate input, call services, shape responses
  services/           Business logic (budgets, forecast, insights, recurring, goals, fx, notifications…)
  lib/                money (integer cents), dates (UTC string dates), validate, csv, http errors
frontend/src
  pages/              One screen per route (lazy-loaded)
  components/         Layout, notification bell, transaction form, charts
  hooks.ts            Shared queries, money formatting, finance-wide cache invalidation
```

### Financial correctness

- All arithmetic is done in **integer cents**; DECIMAL values are parsed digit-by-digit, never via floats.
  Currency conversion uses BigInt with half-up rounding.
- Each transaction stores its **original amount + currency, the exchange rate used, and the base-currency
  amount**. Totals always sum the stored base amount, so history never shifts when rates move. The base
  currency locks once financial data exists.
- Exchange rates: ECB reference rates (frankfurter.dev), cached 12h in `exchange_rates`, with stale-cache
  fallback; users can enter a manual rate.
- Dates are `YYYY-MM-DD` strings computed in UTC; monthly schedules keep their anchor day (Jan 31 → Feb 28 → Mar 31).
- Money-moving operations (buying a planned item, posting a recurring bill, goal withdrawals) run in DB
  transactions with row locks, so double clicks or concurrent requests can't double-post.

### Security

- bcrypt (cost 12), 8+ character passwords, constant-time login failure for unknown emails.
- JWT pinned to HS256; every query is scoped by `user_id`; foreign ids (categories, quotes) are ownership-checked.
- helmet, CORS allow-list (`CORS_ORIGIN`), 100 kB body limit, rate-limited auth endpoints.
- Store links accept only http(s) URLs; CSV exports neutralize spreadsheet formulas.

### How the smart features work

- **Budget alerts:** after any expense change, budgets for the current month are evaluated; warning and
  exceeded notifications are deduplicated per budget/month/limit.
- **Month-end projection:** spent so far + the user's average spending in the remainder of the month over
  the previous 3 months (falls back to a straight line for new accounts), so rent on the 1st isn't extrapolated.
- **Forecast:** current balance + recurring income/bills on their dates + dated planned purchases (best store
  price if known) − average daily discretionary spending (90-day history, excluding bills and planned buys).
- **Affordability:** simulates a purchase in the forecast and judges the lowest *free-to-spend* balance
  (balance − savings-goal money): negative = unsafe, less than one month of outflows = tight.
- **Insights:** rule-based: category trends vs 3-month average, budgets on pace to overrun, saving rate,
  untracked subscriptions (same merchant + amount about once a month), unusual large expenses, uncategorized share.
- **Notifications:** generated on events (budgets, price targets, goal completion) and by time-based checks
  (bill reminders, overdue bills, auto-pay, goal deadlines) that run hourly and when notifications are fetched.

## API overview

All under `/api`; JSON; `Authorization: Bearer <token>` except auth and the currency list.

| Area | Endpoints |
| --- | --- |
| Auth & profile | `POST /auth/register`, `POST /auth/login`, `GET/PUT /users/me`, `PUT /users/me/password`, `GET /users/currencies` |
| Categories | `GET/POST /categories`, `PUT/DELETE /categories/:id` |
| Transactions | `GET /transactions?month\|from&to&type&category_id&q&page&pageSize`, `GET /transactions/balance`, `GET/PUT/DELETE /transactions/:id`, `POST /transactions` |
| Budgets | `GET /budgets?month`, `POST /budgets`, `PUT/DELETE /budgets/:id` |
| Recurring | `GET/POST /recurring-bills`, `PUT/DELETE /recurring-bills/:id`, `POST /recurring-bills/:id/pay\|skip` |
| Goals | `GET/POST /goals`, `PUT/DELETE /goals/:id`, `GET/POST /goals/:id/contributions`, `DELETE /goals/:id/contributions/:cid` |
| Shopping | `GET/POST /planned-purchases`, `GET/PUT/PATCH/DELETE /planned-purchases/:id`, `POST /planned-purchases/:id/buy`, `POST/DELETE /planned-purchases/:id/quotes[/:quoteId]` |
| Analytics | `GET /analytics/overview\|trend\|daily\|forecast\|insights\|affordability` |
| Reports (CSV) | `GET /reports/transactions.csv`, `/reports/categories.csv`, `/reports/monthly-summary.csv` |
| Notifications | `GET /notifications`, `POST /notifications/:id/read`, `POST /notifications/read-all`, `DELETE /notifications/:id` |
