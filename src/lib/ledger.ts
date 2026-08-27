import { ACCOUNTS, CHART_OF_ACCOUNTS, accountByCode, accountName } from './accounts'
import type { AccountType } from './accounts'
import { invoiceTotals, lineAmount, lineCost } from './calc'
import { round2 } from './money'
import type { AppState, ISODate } from './types'

export interface Posting {
  id: string
  date: ISODate
  account: string
  debit: number
  credit: number
  memo: string
  source: 'invoice' | 'payment' | 'expense'
  sourceId: string
}

/**
 * Documents are the source of truth; the ledger is derived from them on every
 * read. That keeps entry simple (you never hand-write a journal line) while the
 * reports stay double-entry — every posting set below balances to zero.
 */
export function buildLedger(state: AppState): Posting[] {
  const postings: Posting[] = []
  const customerById = new Map(state.customers.map((c) => [c.id, c]))
  const itemById = new Map(state.items.map((i) => [i.id, i]))
  let seq = 0
  const push = (p: Omit<Posting, 'id'>) => {
    seq += 1
    postings.push({ ...p, id: `p${seq}` })
  }

  // Opening balances: what you already had in the bank and on the shelf on the
  // day the book starts, balanced against opening equity.
  const opening = state.settings.openingBalances
  if (opening && (opening.bank !== 0 || opening.inventory !== 0)) {
    const memo = 'Opening balance'
    if (opening.bank !== 0) {
      push({
        date: opening.date,
        account: ACCOUNTS.bank,
        debit: round2(opening.bank),
        credit: 0,
        memo,
        source: 'expense',
        sourceId: 'opening',
      })
    }
    if (opening.inventory !== 0) {
      push({
        date: opening.date,
        account: ACCOUNTS.inventory,
        debit: round2(opening.inventory),
        credit: 0,
        memo,
        source: 'expense',
        sourceId: 'opening',
      })
    }
    push({
      date: opening.date,
      account: ACCOUNTS.equity,
      debit: 0,
      credit: round2(opening.bank + opening.inventory),
      memo,
      source: 'expense',
      sourceId: 'opening',
    })
  }

  for (const invoice of state.invoices) {
    if (invoice.draft || invoice.void) continue
    const customer = customerById.get(invoice.customerId)
    const totals = invoiceTotals(invoice, customer)
    const memo = `${invoice.number} · ${customer?.name ?? 'Customer'}`

    push({
      date: invoice.issueDate,
      account: ACCOUNTS.receivable,
      debit: totals.total,
      credit: 0,
      memo,
      source: 'invoice',
      sourceId: invoice.id,
    })

    // Revenue splits between goods and services, and the document-level
    // discount is spread across lines proportionally so income isn't overstated.
    const discountFactor = totals.subtotal > 0 ? (totals.subtotal - totals.discount) / totals.subtotal : 1
    let goods = 0
    let services = 0
    for (const line of invoice.lines) {
      const net = lineAmount(line) * discountFactor
      const item = line.itemId ? itemById.get(line.itemId) : undefined
      if (item?.type === 'service') services += net
      else goods += net
    }
    if (round2(goods) !== 0) {
      push({
        date: invoice.issueDate,
        account: ACCOUNTS.salesIncome,
        debit: 0,
        credit: round2(goods),
        memo,
        source: 'invoice',
        sourceId: invoice.id,
      })
    }
    if (round2(services) !== 0) {
      push({
        date: invoice.issueDate,
        account: ACCOUNTS.serviceIncome,
        debit: 0,
        credit: round2(services),
        memo,
        source: 'invoice',
        sourceId: invoice.id,
      })
    }
    if (totals.tax !== 0) {
      push({
        date: invoice.issueDate,
        account: ACCOUNTS.salesTax,
        debit: 0,
        credit: totals.tax,
        memo: `${memo} · tax collected`,
        source: 'invoice',
        sourceId: invoice.id,
      })
    }

    // Cost of goods relieves inventory for anything with a known unit cost.
    const cogs = round2(
      invoice.lines
        .filter((l) => {
          const item = l.itemId ? itemById.get(l.itemId) : undefined
          return item?.type !== 'service' && l.cost > 0
        })
        .reduce((sum, l) => sum + lineCost(l), 0),
    )
    if (cogs > 0) {
      push({
        date: invoice.issueDate,
        account: ACCOUNTS.cogs,
        debit: cogs,
        credit: 0,
        memo: `${memo} · cost of goods`,
        source: 'invoice',
        sourceId: invoice.id,
      })
      push({
        date: invoice.issueDate,
        account: ACCOUNTS.inventory,
        debit: 0,
        credit: cogs,
        memo: `${memo} · inventory relieved`,
        source: 'invoice',
        sourceId: invoice.id,
      })
    }
  }

  for (const payment of state.payments) {
    const invoice = state.invoices.find((i) => i.id === payment.invoiceId)
    if (!invoice || invoice.void) continue
    const customer = customerById.get(invoice.customerId)
    const memo = `${invoice.number} · payment from ${customer?.name ?? 'customer'}`
    push({
      date: payment.date,
      account: ACCOUNTS.bank,
      debit: payment.amount,
      credit: 0,
      memo,
      source: 'payment',
      sourceId: payment.id,
    })
    push({
      date: payment.date,
      account: ACCOUNTS.receivable,
      debit: 0,
      credit: payment.amount,
      memo,
      source: 'payment',
      sourceId: payment.id,
    })
  }

  for (const expense of state.expenses) {
    const vendor = state.vendors.find((v) => v.id === expense.vendorId)
    const memo = `${vendor?.name ?? 'Expense'} · ${expense.description || accountName(expense.account)}`
    // Purchases for resale land in Inventory as an asset; everything else is an
    // expense the moment it's spent.
    const target = expense.account === ACCOUNTS.inventoryPurchases ? ACCOUNTS.inventory : expense.account
    const net = round2(expense.amount)
    push({
      date: expense.date,
      account: target,
      debit: net,
      credit: 0,
      memo,
      source: 'expense',
      sourceId: expense.id,
    })
    if (expense.taxAmount > 0) {
      // Input tax credit — reduces what's owed on the sales-tax account.
      push({
        date: expense.date,
        account: ACCOUNTS.salesTax,
        debit: round2(expense.taxAmount),
        credit: 0,
        memo: `${memo} · tax paid`,
        source: 'expense',
        sourceId: expense.id,
      })
    }
    push({
      date: expense.date,
      account: ACCOUNTS.bank,
      debit: 0,
      credit: round2(net + expense.taxAmount),
      memo,
      source: 'expense',
      sourceId: expense.id,
    })
  }

  return postings.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
}

export interface DateRange {
  from: ISODate
  to: ISODate
}

export const inRange = (date: ISODate, range?: DateRange): boolean =>
  !range || (date >= range.from && date <= range.to)

export interface AccountBalance {
  code: string
  name: string
  type: AccountType
  debit: number
  credit: number
  /** Signed by the account's normal side: positive means a normal balance. */
  balance: number
}

export function accountBalances(postings: Posting[], range?: DateRange): AccountBalance[] {
  const totals = new Map<string, { debit: number; credit: number }>()
  for (const p of postings) {
    if (!inRange(p.date, range)) continue
    const current = totals.get(p.account) ?? { debit: 0, credit: 0 }
    current.debit += p.debit
    current.credit += p.credit
    totals.set(p.account, current)
  }
  return CHART_OF_ACCOUNTS.map((account) => {
    const t = totals.get(account.code) ?? { debit: 0, credit: 0 }
    const balance =
      account.normal === 'debit' ? round2(t.debit - t.credit) : round2(t.credit - t.debit)
    return {
      code: account.code,
      name: account.name,
      type: account.type,
      debit: round2(t.debit),
      credit: round2(t.credit),
      balance,
    }
  })
}

export interface ProfitAndLoss {
  income: AccountBalance[]
  totalIncome: number
  cogs: AccountBalance[]
  totalCogs: number
  grossProfit: number
  expenses: AccountBalance[]
  totalExpenses: number
  netIncome: number
}

export function profitAndLoss(postings: Posting[], range?: DateRange): ProfitAndLoss {
  const balances = accountBalances(postings, range)
  const income = balances.filter((b) => b.type === 'income' && b.balance !== 0)
  const cogs = balances.filter(
    (b) => b.type === 'expense' && b.code === ACCOUNTS.cogs && b.balance !== 0,
  )
  const expenses = balances.filter(
    (b) => b.type === 'expense' && b.code !== ACCOUNTS.cogs && b.balance !== 0,
  )
  const totalIncome = round2(income.reduce((sum, b) => sum + b.balance, 0))
  const totalCogs = round2(cogs.reduce((sum, b) => sum + b.balance, 0))
  const totalExpenses = round2(expenses.reduce((sum, b) => sum + b.balance, 0))
  return {
    income,
    totalIncome,
    cogs,
    totalCogs,
    grossProfit: round2(totalIncome - totalCogs),
    expenses,
    totalExpenses,
    netIncome: round2(totalIncome - totalCogs - totalExpenses),
  }
}

export interface BalanceSheet {
  assets: AccountBalance[]
  totalAssets: number
  liabilities: AccountBalance[]
  totalLiabilities: number
  equity: AccountBalance[]
  retainedEarnings: number
  totalEquity: number
  /** Assets − (liabilities + equity). Non-zero means something is off. */
  difference: number
}

export function balanceSheet(postings: Posting[], asOf: ISODate): BalanceSheet {
  const range: DateRange = { from: '0000-01-01', to: asOf }
  const balances = accountBalances(postings, range)
  const assets = balances.filter((b) => b.type === 'asset' && b.balance !== 0)
  const liabilities = balances.filter((b) => b.type === 'liability' && b.balance !== 0)
  const equity = balances.filter((b) => b.type === 'equity' && b.balance !== 0)
  const pl = profitAndLoss(postings, range)
  const totalAssets = round2(assets.reduce((sum, b) => sum + b.balance, 0))
  const totalLiabilities = round2(liabilities.reduce((sum, b) => sum + b.balance, 0))
  const totalEquity = round2(equity.reduce((sum, b) => sum + b.balance, 0) + pl.netIncome)
  return {
    assets,
    totalAssets,
    liabilities,
    totalLiabilities,
    equity,
    retainedEarnings: pl.netIncome,
    totalEquity,
    difference: round2(totalAssets - totalLiabilities - totalEquity),
  }
}

export function trialBalance(postings: Posting[], range?: DateRange) {
  const rows = accountBalances(postings, range).filter((b) => b.debit !== 0 || b.credit !== 0)
  return {
    rows,
    totalDebit: round2(rows.reduce((sum, r) => sum + r.debit, 0)),
    totalCredit: round2(rows.reduce((sum, r) => sum + r.credit, 0)),
  }
}

export { accountByCode }
