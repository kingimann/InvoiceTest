import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { agingBucket, AGING_BUCKETS, balanceDue, invoiceStatus, invoiceTotals, lineCost, lineAmount } from '../lib/calc'
import { formatDate, today } from '../lib/id'
import { formatMoney, formatPercent, marginPct, round2 } from '../lib/money'
import { balanceSheet, buildLedger, profitAndLoss, trialBalance } from '../lib/ledger'
import { useApp } from '../store/AppStore'
import { Banner, Card, EmptyState, PageHead } from '../components/ui'

type ReportKey = 'pl' | 'balance' | 'aging' | 'customers' | 'items' | 'journal' | 'trial'

const REPORTS: Array<{ key: ReportKey; label: string }> = [
  { key: 'pl', label: 'Profit & loss' },
  { key: 'balance', label: 'Balance sheet' },
  { key: 'aging', label: 'A/R aging' },
  { key: 'customers', label: 'Sales by customer' },
  { key: 'items', label: 'Item profitability' },
  { key: 'trial', label: 'Trial balance' },
  { key: 'journal', label: 'Journal' },
]

export default function Reports() {
  const { state } = useApp()
  const currency = state.settings.currency
  const day = today()
  const [report, setReport] = useState<ReportKey>('pl')
  const [from, setFrom] = useState(`${day.slice(0, 4)}-01-01`)
  const [to, setTo] = useState(day)

  const ledger = useMemo(() => buildLedger(state), [state])
  const range = useMemo(() => ({ from, to }), [from, to])
  const pl = useMemo(() => profitAndLoss(ledger, range), [ledger, range])
  const bs = useMemo(() => balanceSheet(ledger, to), [ledger, to])
  const tb = useMemo(() => trialBalance(ledger, range), [ledger, range])

  const inRangeInvoices = useMemo(
    () =>
      state.invoices.filter(
        (invoice) =>
          !invoice.draft && !invoice.void && invoice.issueDate >= from && invoice.issueDate <= to,
      ),
    [state.invoices, from, to],
  )

  const byCustomer = useMemo(() => {
    const rows = new Map<string, { name: string; revenue: number; cost: number; invoices: number }>()
    for (const invoice of inRangeInvoices) {
      const customer = state.customers.find((c) => c.id === invoice.customerId)
      const totals = invoiceTotals(invoice, customer)
      const key = customer?.id ?? 'unknown'
      const current = rows.get(key) ?? {
        name: customer?.company || customer?.name || 'Unknown customer',
        revenue: 0,
        cost: 0,
        invoices: 0,
      }
      current.revenue += totals.subtotal - totals.discount
      current.cost += totals.cost
      current.invoices += 1
      rows.set(key, current)
    }
    return Array.from(rows.values()).sort((a, b) => b.revenue - a.revenue)
  }, [inRangeInvoices, state.customers])

  const byItem = useMemo(() => {
    const rows = new Map<string, { name: string; qty: number; revenue: number; cost: number }>()
    for (const invoice of inRangeInvoices) {
      for (const line of invoice.lines) {
        const key = line.itemId ?? line.supplierSku ?? (line.description || 'misc')
        const name =
          state.items.find((i) => i.id === line.itemId)?.name ?? (line.description || 'Custom line')
        const current = rows.get(key) ?? { name, qty: 0, revenue: 0, cost: 0 }
        current.qty += line.qty
        current.revenue += lineAmount(line)
        current.cost += lineCost(line)
        rows.set(key, current)
      }
    }
    return Array.from(rows.values()).sort((a, b) => b.revenue - a.revenue)
  }, [inRangeInvoices, state.items])

  const aging = useMemo(() => {
    const rows = state.invoices
      .map((invoice) => {
        const customer = state.customers.find((c) => c.id === invoice.customerId)
        return {
          invoice,
          customerName: customer?.company || customer?.name || '—',
          status: invoiceStatus(invoice, state.payments, customer),
          balance: balanceDue(invoice, state.payments, customer),
        }
      })
      .filter((row) => !['draft', 'void', 'paid'].includes(row.status) && row.balance > 0.005)

    const totals = new Map<string, number>(AGING_BUCKETS.map((b) => [b, 0]))
    for (const row of rows) {
      const bucket = agingBucket(row.invoice.dueDate)
      totals.set(bucket, round2((totals.get(bucket) ?? 0) + row.balance))
    }
    return { rows: rows.sort((a, b) => (a.invoice.dueDate < b.invoice.dueDate ? -1 : 1)), totals }
  }, [state.invoices, state.customers, state.payments])

  const journal = useMemo(
    () => ledger.filter((posting) => posting.date >= from && posting.date <= to),
    [ledger, from, to],
  )

  return (
    <>
      <PageHead
        title="Reports"
        subtitle="Everything below is derived from your invoices, payments and expenses — no separate bookkeeping step."
        actions={
          <button type="button" className="btn" onClick={() => window.print()}>
            Print
          </button>
        }
      />

      <Card bodyClass="tight">
        <div className="toolbar" style={{ padding: '10px 0' }}>
          <div className="chip-row">
            {REPORTS.map((option) => (
              <button
                key={option.key}
                type="button"
                className={`chip ${report === option.key ? 'active' : ''}`}
                onClick={() => setReport(option.key)}
              >
                {option.label}
              </button>
            ))}
          </div>
          <div className="right split">
            <span className="tiny muted">From</span>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ width: 150 }} />
            <span className="tiny muted">to</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} style={{ width: 150 }} />
          </div>
        </div>
      </Card>

      {report === 'pl' && (
        <Card title="Profit & loss" subtitle={`${formatDate(from)} — ${formatDate(to)}`} bodyClass="tight">
          <div className="table-wrap">
            <table className="grid-table">
              <tbody>
                <tr>
                  <th colSpan={2} style={{ background: 'transparent' }}>Income</th>
                </tr>
                {pl.income.map((row) => (
                  <tr key={row.code}>
                    <td>
                      <span className="mono tiny faint">{row.code}</span> {row.name}
                    </td>
                    <td className="num">{formatMoney(row.balance, currency)}</td>
                  </tr>
                ))}
                <tr>
                  <td className="strong">Total income</td>
                  <td className="num strong">{formatMoney(pl.totalIncome, currency)}</td>
                </tr>

                <tr>
                  <th colSpan={2} style={{ background: 'transparent' }}>Cost of goods sold</th>
                </tr>
                {pl.cogs.map((row) => (
                  <tr key={row.code}>
                    <td>
                      <span className="mono tiny faint">{row.code}</span> {row.name}
                    </td>
                    <td className="num">{formatMoney(row.balance, currency)}</td>
                  </tr>
                ))}
                <tr>
                  <td className="strong">Gross profit</td>
                  <td className="num strong">
                    {formatMoney(pl.grossProfit, currency)}{' '}
                    <span className="tiny muted">
                      ({formatPercent(marginPct(pl.totalIncome, pl.totalCogs))})
                    </span>
                  </td>
                </tr>

                <tr>
                  <th colSpan={2} style={{ background: 'transparent' }}>Operating expenses</th>
                </tr>
                {pl.expenses.map((row) => (
                  <tr key={row.code}>
                    <td>
                      <span className="mono tiny faint">{row.code}</span> {row.name}
                    </td>
                    <td className="num">{formatMoney(row.balance, currency)}</td>
                  </tr>
                ))}
                <tr>
                  <td className="strong">Total expenses</td>
                  <td className="num strong">{formatMoney(pl.totalExpenses, currency)}</td>
                </tr>
                <tr>
                  <td className="strong" style={{ fontSize: 15 }}>Net income</td>
                  <td
                    className="num strong"
                    style={{ fontSize: 15, color: pl.netIncome >= 0 ? 'var(--ok)' : 'var(--danger)' }}
                  >
                    {formatMoney(pl.netIncome, currency)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {report === 'balance' && (
        <Card title="Balance sheet" subtitle={`As of ${formatDate(to)}`} bodyClass="tight">
          {Math.abs(bs.difference) > 0.01 && (
            <div style={{ padding: '12px 0' }}>
              <Banner tone="danger">
                Out of balance by {formatMoney(bs.difference, currency)} — this should never happen;
                check for a hand-edited record.
              </Banner>
            </div>
          )}
          <div className="table-wrap">
            <table className="grid-table">
              <tbody>
                <tr>
                  <th colSpan={2} style={{ background: 'transparent' }}>Assets</th>
                </tr>
                {bs.assets.map((row) => (
                  <tr key={row.code}>
                    <td>
                      <span className="mono tiny faint">{row.code}</span> {row.name}
                    </td>
                    <td className="num">{formatMoney(row.balance, currency)}</td>
                  </tr>
                ))}
                <tr>
                  <td className="strong">Total assets</td>
                  <td className="num strong">{formatMoney(bs.totalAssets, currency)}</td>
                </tr>
                <tr>
                  <th colSpan={2} style={{ background: 'transparent' }}>Liabilities</th>
                </tr>
                {bs.liabilities.map((row) => (
                  <tr key={row.code}>
                    <td>
                      <span className="mono tiny faint">{row.code}</span> {row.name}
                    </td>
                    <td className="num">{formatMoney(row.balance, currency)}</td>
                  </tr>
                ))}
                <tr>
                  <td className="strong">Total liabilities</td>
                  <td className="num strong">{formatMoney(bs.totalLiabilities, currency)}</td>
                </tr>
                <tr>
                  <th colSpan={2} style={{ background: 'transparent' }}>Equity</th>
                </tr>
                {bs.equity.map((row) => (
                  <tr key={row.code}>
                    <td>
                      <span className="mono tiny faint">{row.code}</span> {row.name}
                    </td>
                    <td className="num">{formatMoney(row.balance, currency)}</td>
                  </tr>
                ))}
                <tr>
                  <td>Retained earnings (net income to date)</td>
                  <td className="num">{formatMoney(bs.retainedEarnings, currency)}</td>
                </tr>
                <tr>
                  <td className="strong">Total liabilities & equity</td>
                  <td className="num strong">
                    {formatMoney(bs.totalLiabilities + bs.totalEquity, currency)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {report === 'aging' && (
        <Card title="A/R aging" subtitle={`As of ${formatDate(day)}`} bodyClass="tight">
          <div className="grid cols-4" style={{ padding: '12px 0' }}>
            {AGING_BUCKETS.map((bucket) => (
              <div key={bucket} className="card stat">
                <div className="k">{bucket}</div>
                <div className="v" style={{ fontSize: 18 }}>
                  {formatMoney(aging.totals.get(bucket) ?? 0, currency)}
                </div>
              </div>
            ))}
          </div>
          <div className="table-wrap">
            <table className="grid-table">
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Customer</th>
                  <th>Due</th>
                  <th>Bucket</th>
                  <th className="num">Balance</th>
                </tr>
              </thead>
              <tbody>
                {aging.rows.map((row) => (
                  <tr key={row.invoice.id}>
                    <td>
                      <Link to={`/invoices/${row.invoice.id}`}>{row.invoice.number}</Link>
                    </td>
                    <td>{row.customerName}</td>
                    <td className="nowrap">{formatDate(row.invoice.dueDate)}</td>
                    <td>{agingBucket(row.invoice.dueDate)}</td>
                    <td className="num strong">{formatMoney(row.balance, currency)}</td>
                  </tr>
                ))}
                {!aging.rows.length && (
                  <tr>
                    <td colSpan={5}>
                      <EmptyState title="Nothing outstanding" />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {report === 'customers' && (
        <Card title="Sales by customer" subtitle={`${formatDate(from)} — ${formatDate(to)}`} bodyClass="tight">
          <div className="table-wrap">
            <table className="grid-table">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th className="num">Invoices</th>
                  <th className="num">Revenue</th>
                  <th className="num">Cost</th>
                  <th className="num">Gross profit</th>
                  <th className="num">Margin</th>
                </tr>
              </thead>
              <tbody>
                {byCustomer.map((row) => (
                  <tr key={row.name}>
                    <td>{row.name}</td>
                    <td className="num">{row.invoices}</td>
                    <td className="num">{formatMoney(row.revenue, currency)}</td>
                    <td className="num muted">{formatMoney(row.cost, currency)}</td>
                    <td className="num strong">{formatMoney(row.revenue - row.cost, currency)}</td>
                    <td className="num">{formatPercent(marginPct(row.revenue, row.cost))}</td>
                  </tr>
                ))}
                {!byCustomer.length && (
                  <tr>
                    <td colSpan={6}>
                      <EmptyState title="No invoices in this period" />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {report === 'items' && (
        <Card
          title="Item profitability"
          subtitle="Revenue against the cost snapshot each line was written with"
          bodyClass="tight"
        >
          <div className="table-wrap">
            <table className="grid-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="num">Qty sold</th>
                  <th className="num">Revenue</th>
                  <th className="num">Cost</th>
                  <th className="num">Gross profit</th>
                  <th className="num">Margin</th>
                </tr>
              </thead>
              <tbody>
                {byItem.map((row) => (
                  <tr key={row.name}>
                    <td>{row.name}</td>
                    <td className="num">{row.qty}</td>
                    <td className="num">{formatMoney(row.revenue, currency)}</td>
                    <td className="num muted">{formatMoney(row.cost, currency)}</td>
                    <td className="num strong">{formatMoney(row.revenue - row.cost, currency)}</td>
                    <td className="num">{formatPercent(marginPct(row.revenue, row.cost))}</td>
                  </tr>
                ))}
                {!byItem.length && (
                  <tr>
                    <td colSpan={6}>
                      <EmptyState title="No lines in this period" />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {report === 'trial' && (
        <Card title="Trial balance" subtitle={`${formatDate(from)} — ${formatDate(to)}`} bodyClass="tight">
          <div className="table-wrap">
            <table className="grid-table">
              <thead>
                <tr>
                  <th>Account</th>
                  <th className="num">Debit</th>
                  <th className="num">Credit</th>
                </tr>
              </thead>
              <tbody>
                {tb.rows.map((row) => (
                  <tr key={row.code}>
                    <td>
                      <span className="mono tiny faint">{row.code}</span> {row.name}
                    </td>
                    <td className="num">{row.debit ? formatMoney(row.debit, currency) : ''}</td>
                    <td className="num">{row.credit ? formatMoney(row.credit, currency) : ''}</td>
                  </tr>
                ))}
                <tr>
                  <td className="strong">Totals</td>
                  <td className="num strong">{formatMoney(tb.totalDebit, currency)}</td>
                  <td className="num strong">{formatMoney(tb.totalCredit, currency)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {report === 'journal' && (
        <Card
          title="Journal"
          subtitle={`${journal.length} postings · ${formatDate(from)} — ${formatDate(to)}`}
          bodyClass="tight"
        >
          <div className="table-wrap">
            <table className="grid-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Account</th>
                  <th>Memo</th>
                  <th>Source</th>
                  <th className="num">Debit</th>
                  <th className="num">Credit</th>
                </tr>
              </thead>
              <tbody>
                {journal.map((posting) => (
                  <tr key={posting.id}>
                    <td className="nowrap">{formatDate(posting.date)}</td>
                    <td className="mono tiny">{posting.account}</td>
                    <td className="tiny">{posting.memo}</td>
                    <td className="tiny muted">{posting.source}</td>
                    <td className="num">{posting.debit ? formatMoney(posting.debit, currency) : ''}</td>
                    <td className="num">{posting.credit ? formatMoney(posting.credit, currency) : ''}</td>
                  </tr>
                ))}
                {!journal.length && (
                  <tr>
                    <td colSpan={6}>
                      <EmptyState title="No postings in this period" />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  )
}
