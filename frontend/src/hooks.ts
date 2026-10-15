import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './api'
import type { Category, Currency, User } from './types'

export function useMe() {
  return useQuery({
    queryKey: ['me'],
    queryFn: async () => (await api.get<User>('/users/me')).data,
    staleTime: 5 * 60_000,
  })
}

export function useCategories() {
  return useQuery({
    queryKey: ['categories'],
    queryFn: async () => (await api.get<Category[]>('/categories')).data,
  })
}

export function useCurrencies() {
  return useQuery({
    queryKey: ['currencies'],
    queryFn: async () => (await api.get<Currency[]>('/users/currencies')).data,
    staleTime: Infinity,
  })
}

/** Formats amounts in the user's base currency (or an explicit one). */
export function useMoney() {
  const { data: me } = useMe()
  const base = me?.base_currency ?? 'USD'
  return {
    base,
    money: (n: number, currency = base) => formatMoney(n, currency),
  }
}

export function formatMoney(n: number, currency = 'USD') {
  return n.toLocaleString(undefined, { style: 'currency', currency })
}

export function currencySymbol(currency: string) {
  return (
    new Intl.NumberFormat(undefined, { style: 'currency', currency })
      .formatToParts(0)
      .find((p) => p.type === 'currency')?.value ?? currency
  )
}

/**
 * Money moved: almost every screen derives from transactions, so refresh all
 * financial queries together rather than tracking fine-grained dependencies.
 */
export function useInvalidateFinance() {
  const queryClient = useQueryClient()
  return () =>
    Promise.all(
      [
        'transactions', 'balance', 'analytics', 'budgets', 'goals', 'recurring', 'planned-purchases',
        'notifications', 'categories', 'me',
      ].map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
    )
}
