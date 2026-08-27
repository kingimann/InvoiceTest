export type AccountType = 'asset' | 'liability' | 'equity' | 'income' | 'expense'

export interface Account {
  code: string
  name: string
  type: AccountType
  /** Debit-normal accounts increase with debits. */
  normal: 'debit' | 'credit'
}

/**
 * A deliberately small chart of accounts. Every document in the app (invoice,
 * payment, expense) posts against these, which is what makes the reports add up
 * instead of being three unrelated sums.
 */
export const CHART_OF_ACCOUNTS: Account[] = [
  { code: '1000', name: 'Business Chequing', type: 'asset', normal: 'debit' },
  { code: '1200', name: 'Accounts Receivable', type: 'asset', normal: 'debit' },
  { code: '1300', name: 'Inventory', type: 'asset', normal: 'debit' },
  { code: '2100', name: 'Sales Tax Payable', type: 'liability', normal: 'credit' },
  { code: '3000', name: 'Owner Equity', type: 'equity', normal: 'credit' },
  { code: '4000', name: 'Sales Income', type: 'income', normal: 'credit' },
  { code: '4100', name: 'Service Income', type: 'income', normal: 'credit' },
  { code: '5000', name: 'Cost of Goods Sold', type: 'expense', normal: 'debit' },
  { code: '5100', name: 'Inventory Purchases', type: 'expense', normal: 'debit' },
  { code: '6000', name: 'Shipping & Freight', type: 'expense', normal: 'debit' },
  { code: '6100', name: 'Software & Subscriptions', type: 'expense', normal: 'debit' },
  { code: '6200', name: 'Rent', type: 'expense', normal: 'debit' },
  { code: '6300', name: 'Advertising & Marketing', type: 'expense', normal: 'debit' },
  { code: '6400', name: 'Supplies', type: 'expense', normal: 'debit' },
  { code: '6500', name: 'Contractors', type: 'expense', normal: 'debit' },
  { code: '6600', name: 'Bank & Merchant Fees', type: 'expense', normal: 'debit' },
  { code: '6900', name: 'Other Expenses', type: 'expense', normal: 'debit' },
]

const byCode = new Map(CHART_OF_ACCOUNTS.map((a) => [a.code, a]))

export const accountByCode = (code: string): Account | undefined => byCode.get(code)

export const accountName = (code: string): string => byCode.get(code)?.name ?? code

export const expenseAccounts = (): Account[] =>
  CHART_OF_ACCOUNTS.filter((a) => a.type === 'expense')

export const ACCOUNTS = {
  bank: '1000',
  receivable: '1200',
  inventory: '1300',
  salesTax: '2100',
  equity: '3000',
  salesIncome: '4000',
  serviceIncome: '4100',
  cogs: '5000',
  inventoryPurchases: '5100',
} as const
