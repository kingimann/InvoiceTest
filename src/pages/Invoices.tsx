import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import StatusBadge from '../components/StatusBadge'
import { agingBucket, AGING_BUCKETS, balanceDue, invoiceStatus, invoiceTotals, isOverdue } from '../lib/calc'
import { formatDate } from '../lib/id'
import { formatMoney } from '../lib/money'
import type { InvoiceStatus } from '../lib/types'
import { useApp } from '../store/AppStore'
import { Card, EmptyState, PageHead, SearchInput, Stat } from '../components/ui'

const FILTERS: Array<{ value: 'all' | InvoiceStatus; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'draft', label: 'Drafts' },
  { value: 'open', label: 'Open' },
  { value: 'partial', label: 'Partial' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'paid', label: 'Paid' },
]

export default function Invoices() {
  const { state } = useApp()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | InvoiceStatus>('all')
  const currency = state.settings.currency

  const rows = useMemo(() => {
    const term = query.trim().toLowerCase()
    return state.invoices
      .map((invoice) => {
        const customer = state.customers.find((c) => c.id === invoice.customerId)
        return {
          invoice,
          customer,
          status: invoiceStatus(invoice, state.payments, customer),
          total: invoiceTotals(invoice, customer).total,
          balance: balanceDue(invoice, state.payments, customer),
        }
      })
      .filter((row) => (filter === 'all' ? true : row.status === filter))
      .filter((row) =>
        term
          ? [row.invoice.number, row.customer?.name ?? '', row.customer?.company ?? '', row.invoice.poNumber]
              .join(' ')
              .toLowerCase()
              .includes(term)
          : true,
      )
      .sort((a, b) => (a.invoice.issueDate < b.invoice.issueDate ? 1 : -1))
  }, [state.invoices, state.customers, state.payments, query, filter])

  const summary = useMemo(() => {
    const live = state.invoices
      .map((invoice) => {
        const customer = state.customers.find((c) => c.id === invoice.customerId)
        return {
          status: invoiceStatus(invoice, state.payments, customer),
          balance: balanceDue(invoice, state.payments, customer),
          overdue: isOverdue(invoice, state.payments, customer),
          dueDate: invoice.dueDate,
        }
      })
      .filter((row) => row.status !== 'draft' && row.status !== 'void' && row.status !== 'paid')

    const buckets = new Map<string, number>(AGING_BUCKETS.map((b) => [b, 0]))
    for (const row of live) {
      const bucket = agingBucket(row.dueDate)
      buckets.set(bucket, (buckets.get(bucket) ?? 0) + row.balance)
    }
    return {
      outstanding: live.reduce((sum, row) => sum + row.balance, 0),
      overdue: live.filter((row) => row.overdue).reduce((sum, row) => sum + row.balance, 0),
      buckets,
    }
  }, [state.invoices, state.customers, state.payments])

  return (
    <>
      <PageHead
        title="Invoices"
        subtitle="Every sale, what's been collected, and what's late."
        actions={
          <Link className="btn primary" to="/invoices/new">
            New invoice
          </Link>
        }
      />

      <div className="grid cols-3">
        <Stat label="Outstanding" value={formatMoney(summary.outstanding, currency)} />
        <Stat
          label="Overdue"
          value={formatMoney(summary.overdue, currency)}
          tone={summary.overdue > 0 ? 'neg' : undefined}
        />
        <Stat
          label="Aging"
          value={
            <span style={{ fontSize: 15 }}>
              {AGING_BUCKETS.map((bucket) => (
                <span key={bucket} style={{ marginRight: 12 }}>
                  <span className="faint tiny">{bucket} </span>
                  {formatMoney(summary.buckets.get(bucket) ?? 0, currency)}
                </span>
              ))}
            </span>
          }
        />
      </div>

      <Card bodyClass="tight">
        <div className="toolbar" style={{ padding: '6px 0 12px' }}>
          <SearchInput value={query} onChange={setQuery} placeholder="Search invoice #, customer or PO…" />
          <div className="chip-row">
            {FILTERS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={`chip ${filter === option.value ? 'active' : ''}`}
                onClick={() => setFilter(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
        <div className="table-wrap">
          <table className="grid-table">
            <thead>
              <tr>
                <th>Invoice</th>
                <th>Customer</th>
                <th>Issued</th>
                <th>Due</th>
                <th>Status</th>
                <th className="num">Total</th>
                <th className="num">Balance</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ invoice, customer, status, total, balance }) => (
                <tr
                  key={invoice.id}
                  className="clickable"
                  onClick={() => navigate(`/invoices/${invoice.id}`)}
                >
                  <td className="strong">{invoice.number}</td>
                  <td>
                    <div>{customer?.name ?? '—'}</div>
                    {customer?.company && <div className="tiny muted">{customer.company}</div>}
                  </td>
                  <td className="nowrap">{formatDate(invoice.issueDate)}</td>
                  <td className="nowrap">{formatDate(invoice.dueDate)}</td>
                  <td>
                    <StatusBadge status={status} />
                  </td>
                  <td className="num">{formatMoney(total, currency)}</td>
                  <td className="num strong">{formatMoney(balance, currency)}</td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={7}>
                    <EmptyState title="No invoices match">
                      Clear the filter, or create your first invoice.
                    </EmptyState>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  )
}
