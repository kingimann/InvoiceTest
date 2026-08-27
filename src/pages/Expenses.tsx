import { useMemo, useState } from 'react'
import { accountName, expenseAccounts } from '../lib/accounts'
import { formatDate, newId, today } from '../lib/id'
import { formatMoney, parseNumber, round2 } from '../lib/money'
import type { Expense, PaymentMethod } from '../lib/types'
import { useApp } from '../store/AppStore'
import {
  Card,
  EmptyState,
  Modal,
  PageHead,
  SearchInput,
  SelectField,
  Stat,
  TextField,
} from '../components/ui'

const METHODS: Array<{ value: PaymentMethod; label: string }> = [
  { value: 'card', label: 'Card' },
  { value: 'etransfer', label: 'e-Transfer' },
  { value: 'cheque', label: 'Cheque' },
  { value: 'cash', label: 'Cash' },
  { value: 'ach', label: 'ACH / EFT' },
  { value: 'other', label: 'Other' },
]

const emptyExpense = (account: string): Expense => ({
  id: newId('exp'),
  date: today(),
  vendorId: null,
  account,
  description: '',
  amount: 0,
  taxAmount: 0,
  method: 'card',
  reference: '',
  createdAt: new Date().toISOString(),
})

export default function Expenses() {
  const { state, actions } = useApp()
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<Expense | null>(null)
  const currency = state.settings.currency
  const accounts = expenseAccounts()

  const rows = useMemo(() => {
    const term = query.trim().toLowerCase()
    return state.expenses
      .filter((expense) => {
        if (!term) return true
        const vendor = state.vendors.find((v) => v.id === expense.vendorId)?.name ?? ''
        return [expense.description, vendor, accountName(expense.account), expense.reference]
          .join(' ')
          .toLowerCase()
          .includes(term)
      })
      .sort((a, b) => (a.date < b.date ? 1 : -1))
  }, [state.expenses, state.vendors, query])

  const totals = useMemo(() => {
    const gross = rows.reduce((sum, e) => sum + e.amount + e.taxAmount, 0)
    const taxPaid = rows.reduce((sum, e) => sum + e.taxAmount, 0)
    return { gross: round2(gross), taxPaid: round2(taxPaid) }
  }, [rows])

  return (
    <>
      <PageHead
        title="Expenses"
        subtitle="Money out. Purchases for resale post to inventory; everything else hits the P&L the day it's spent."
        actions={
          <button
            type="button"
            className="btn primary"
            onClick={() => setEditing(emptyExpense(accounts[0].code))}
          >
            Record expense
          </button>
        }
      />

      <div className="grid cols-3">
        <Stat label="Expenses shown" value={rows.length} />
        <Stat label="Total spent" value={formatMoney(totals.gross, currency)} />
        <Stat
          label={`${state.settings.taxLabel} paid`}
          value={formatMoney(totals.taxPaid, currency)}
          note="Claimable input tax credit"
        />
      </div>

      <Card bodyClass="tight">
        <div className="toolbar" style={{ padding: '6px 0 12px' }}>
          <SearchInput value={query} onChange={setQuery} placeholder="Search expenses…" />
        </div>
        <div className="table-wrap">
          <table className="grid-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Vendor</th>
                <th>Category</th>
                <th>Description</th>
                <th className="num">Amount</th>
                <th className="num">{state.settings.taxLabel}</th>
                <th className="num">Total</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((expense) => (
                <tr key={expense.id}>
                  <td className="nowrap">{formatDate(expense.date)}</td>
                  <td>{state.vendors.find((v) => v.id === expense.vendorId)?.name ?? '—'}</td>
                  <td className="tiny">{accountName(expense.account)}</td>
                  <td>{expense.description || <span className="faint">—</span>}</td>
                  <td className="num">{formatMoney(expense.amount, currency)}</td>
                  <td className="num muted">{formatMoney(expense.taxAmount, currency)}</td>
                  <td className="num strong">
                    {formatMoney(expense.amount + expense.taxAmount, currency)}
                  </td>
                  <td className="num">
                    <button type="button" className="btn sm" onClick={() => setEditing(expense)}>
                      Edit
                    </button>
                  </td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={8}>
                    <EmptyState title="Nothing recorded yet">
                      Log a bill or a card charge to see it in the P&L.
                    </EmptyState>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {editing && (
        <Modal
          title={state.expenses.some((e) => e.id === editing.id) ? 'Edit expense' : 'Record expense'}
          onClose={() => setEditing(null)}
          footer={
            <>
              {state.expenses.some((e) => e.id === editing.id) && (
                <button
                  type="button"
                  className="btn danger"
                  onClick={() => {
                    actions.deleteExpense(editing.id)
                    setEditing(null)
                  }}
                >
                  Delete
                </button>
              )}
              <button type="button" className="btn" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={() => {
                  actions.saveExpense({
                    ...editing,
                    amount: round2(editing.amount),
                    taxAmount: round2(editing.taxAmount),
                  })
                  setEditing(null)
                }}
              >
                Save expense
              </button>
            </>
          }
        >
          <div className="field-row">
            <TextField
              label="Date"
              type="date"
              value={editing.date}
              onChange={(date) => setEditing({ ...editing, date })}
            />
            <SelectField
              label="Vendor"
              value={editing.vendorId ?? ''}
              onChange={(vendorId) =>
                setEditing({ ...editing, vendorId: vendorId ? vendorId : null })
              }
              options={[
                { value: '', label: 'No vendor' },
                ...state.vendors.map((v) => ({ value: v.id, label: v.name })),
              ]}
            />
          </div>
          <SelectField
            label="Category"
            value={editing.account}
            onChange={(account) => setEditing({ ...editing, account })}
            options={accounts.map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` }))}
            hint="Inventory Purchases is capitalised as an asset until the goods are sold."
          />
          <TextField
            label="Description"
            value={editing.description}
            onChange={(description) => setEditing({ ...editing, description })}
          />
          <div className="field-row">
            <TextField
              label={`Amount (before ${state.settings.taxLabel})`}
              type="number"
              step="0.01"
              value={editing.amount}
              onChange={(value) => setEditing({ ...editing, amount: parseNumber(value) })}
            />
            <TextField
              label={`${state.settings.taxLabel} paid`}
              type="number"
              step="0.01"
              value={editing.taxAmount}
              onChange={(value) => setEditing({ ...editing, taxAmount: parseNumber(value) })}
            />
          </div>
          <div className="field-row">
            <SelectField
              label="Paid by"
              value={editing.method}
              onChange={(method) => setEditing({ ...editing, method })}
              options={METHODS}
            />
            <TextField
              label="Reference"
              value={editing.reference}
              onChange={(reference) => setEditing({ ...editing, reference })}
            />
          </div>
        </Modal>
      )}
    </>
  )
}
