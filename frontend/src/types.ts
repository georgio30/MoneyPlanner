export type TxType = 'income' | 'expense'

export interface Category {
  id: number
  name: string
  type: TxType
}

export interface Transaction {
  id: number
  type: TxType
  amount: string
  description: string | null
  date: string
  category_id: number | null
  category_name: string | null
}
