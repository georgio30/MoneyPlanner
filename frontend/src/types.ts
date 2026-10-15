export type TxType = 'income' | 'expense'

export interface User {
  id: number
  name: string
  email: string
  base_currency: string
  can_change_currency: boolean
}

export interface Currency {
  code: string
  name: string
}

export interface Category {
  id: number
  name: string
  type: TxType
  transaction_count: number
}

export interface Transaction {
  id: number
  type: TxType
  amount: number
  currency: string
  fx_rate: number
  base_amount: number
  description: string | null
  date: string
  category_id: number | null
  category_name: string | null
  recurring_bill_id: number | null
}

export interface TransactionPage {
  items: Transaction[]
  total: number
  page: number
  pageSize: number
  totals: { income: number; expenses: number; net: number }
}

export type PurchaseStatus = 'planned' | 'bought' | 'cancelled'
export type Priority = 'low' | 'medium' | 'high'

export interface PriceQuote {
  id: number
  planned_purchase_id: number
  store: string
  price: number
  shipping: number
  currency: string
  base_total: number
  url: string | null
  observed_on: string
}

export interface PlannedPurchase {
  id: number
  name: string
  estimated_cost: number
  target_price: number | null
  target_date: string | null
  status: PurchaseStatus
  priority: Priority
  notes: string | null
  category_id: number | null
  category_name: string | null
  transaction_id: number | null
  store_count: number
  best_quote: PriceQuote | null
  potential_savings: number | null
}

export interface PlannedPurchaseDetail extends Omit<PlannedPurchase, 'store_count' | 'best_quote' | 'potential_savings'> {
  quotes: PriceQuote[]
  latest_quotes: PriceQuote[]
}

export type BudgetState = 'ok' | 'warning' | 'exceeded'

export interface Budget {
  id: number
  category_id: number | null
  category_name: string | null
  amount: number
  alert_threshold: number
  spent: number
  remaining: number
  percent: number
  projected: number | null
  state: BudgetState
}

export interface BudgetList {
  month: string
  budgets: Budget[]
  summary: { allocated: number; exceeded: number; warning: number }
}

export type Frequency = 'weekly' | 'monthly' | 'quarterly' | 'yearly'

export interface RecurringBill {
  id: number
  name: string
  type: TxType
  amount: number
  currency: string
  category_id: number | null
  category_name: string | null
  frequency: Frequency
  next_due_date: string
  auto_pay: boolean
  reminder_days: number
  active: boolean
}

export interface RecurringList {
  items: RecurringBill[]
  monthly: { income: number; expense: number; net: number }
}

export interface Goal {
  id: number
  name: string
  target_amount: number
  target_date: string | null
  status: 'active' | 'completed' | 'archived'
  saved: number
  remaining: number
  percent: number
  months_left: number | null
  monthly_needed: number | null
  avg_monthly: number
  projected_date: string | null
  on_track: boolean | null
}

export interface GoalContribution {
  id: number
  amount: number
  date: string
  note: string | null
}

export interface AppNotification {
  id: number
  type: 'budget' | 'bill' | 'goal' | 'price' | 'insight' | 'system'
  severity: 'info' | 'success' | 'warning' | 'error'
  title: string
  message: string
  link: string | null
  read_at: string | null
  created_at: string
}

export interface MonthSummary {
  month: string
  income: number
  expense: number
  net: number
  savings_rate: number | null
}

export interface CategoryTotal {
  category_id: number | null
  name: string
  total: number
  count: number
  percent: number
}

export interface Overview extends MonthSummary {
  previous: MonthSummary
  change: { income: number | null; expense: number | null }
  avg_daily_expense: number
  expense_categories: CategoryTotal[]
  income_categories: CategoryTotal[]
}

export interface DailySeries {
  month: string
  previous_month: string
  points: { day: number; current: number | null; previous: number | null }[]
}

export interface Forecast {
  start: string
  days: number
  start_balance: number
  goal_savings: number
  daily_discretionary: number
  monthly_outflow: number
  end_balance: number
  lowest: { date: string; balance: number }
  totals: { income: number; bills: number; discretionary: number; purchases: number }
  points: { date: string; balance: number }[]
  events: { date: string; name: string; kind: 'income' | 'bill' | 'purchase'; amount: number }[]
}

export interface Insight {
  key: string
  severity: 'info' | 'success' | 'warning'
  title: string
  message: string
  link?: string
}

export interface Affordability {
  amount: number
  date: string
  verdict: 'safe' | 'tight' | 'unsafe'
  reasons: string[]
  balance_now: number
  goal_savings: number
  lowest_without: { date: string; balance: number }
  lowest_with: { date: string; balance: number }
  lowest_free_with: number
  monthly_outflow: number
  budget: { category_name: string; limit: number; spent_after: number; exceeds: boolean } | null
}
