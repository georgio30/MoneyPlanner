import type { BudgetState } from './types'

// Validated categorical palette (light surface), assigned in fixed order:
// slot 1 blue = income / primary series, slot 2 orange = expenses.
export const SERIES = { income: '#2a78d6', expense: '#eb6834', primary: '#2a78d6', baseline: '#a3a29d' }

// Status colors are reserved for state and always paired with an icon + label.
export const budgetStrokeColor: Record<BudgetState, string> = {
  ok: '#0ca30c',
  warning: '#fab219',
  exceeded: '#d03b3b',
}
