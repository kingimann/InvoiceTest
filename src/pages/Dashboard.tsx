import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import StatusBadge from '../components/StatusBadge'
import { agingBucket, AGING_BUCKETS, balanceDue, invoiceStatus, invoiceTotals, isOverdue } from '../lib/calc'
import { formatDate, today } from '../lib/id'
import { formatMoney, formatPercent, marginPct } from '../lib/money'
import { buildLedger, profitAndLoss } from '../lib/ledger'
import { useApp } from '../store/AppStore'
import { usePriceFeed } from '../store/PriceFeed'
import { Badge, Banner, Card, EmptyState, PageHead, Stat } from '../components/ui'

export default function Dashboard() {
  const { state } = useApp()
  const { events, status, statusMessage, watchedSkus } = usePriceFeed()
  const currency = state.settings.currency
  const day = today()
  const yearStart = `${day.slice(0, 4)}-01-01`
  const monthStart = `${day.slice(0, 7)}-01`

  const ledger = useMemo(() => buildLedger(state), [state])
  const ytd = useMemo(
    () => profitAndLoss(ledger, { from: yearStart, to: day }),
    [ledger, yearStart, day],
  )
  const mtd = useMemo(
    () => profitAndLoss(ledger, { from: monthStart, to: day }),
    [ledger, monthStart, day],
  )

  const receivables = useMemo(() => {
    const rows = state.invoices
      .map((invoice) => {
        const customer = state.customers.find((c) => c.id === invoice.customerId)
        return {
          invoice,
          customer,
          status: invoiceStatus(invoice, state.payments, customer),
          balance: balanceDue(invoice, state.payments, customer),
          overdue: isOverdue(invoice, state.payments, customer),
        }
      })
      .filter((row) => !['draft', 'void', 'paid'].includes(row.status))

    const buckets = new Map<string, number>(AGING_BUCKETS.map((b) => [b, 0]))
    for (const row of rows) {
      buckets.set(
        agingBucket(row.invoice.dueDate),
        (buckets.get(agingBucket(row.invoice.dueDate)) ?? 0) + row.balance,
      )
    }
    return {
      rows,
      total: rows.reduce((sum, row) => sum + row.balance, 0),
      overdue: rows.filter((row) => row.overdue).reduce((sum, row) => sum + row.balance, 0),
      buckets,
    }
  }, [state.invoices, state.customers, state.payments])

  const recent = useMemo(
    () =>
      state.invoices
        .slice()
        .sort((a, b) => (a.issueDate < b.issueDate ? 1 : -1))
        .slice(0, 6)
        .map((invoice) => {
          const customer = state.customers.find((c) => c.id === invoice.customerId)
          return {
            invoice,
            customer,
            status: invoiceStatus(invoice, state.payments, customer),
            total: invoiceTotals(invoice, customer).total,
          }
        }),
    [state.invoices, state.customers, state.payments],
  )

  // Items whose supplier cost has eaten into the margin they were priced at.
  const squeezed = useMemo(
    () =>
      state.items
        .filter((item) => item.type !== 'service' && item.supplier && item.unitPrice > 0)
        .map((item) => ({ item, margin: marginPct(item.unitPrice, item.cost) }))
        .filter((row) => row.margin < 30)
        .sort((a, b) => a.margin - b.margin)
        .slice(0, 5),
    [state.items],
  )

  const maxBucket = Math.max(1, ...AGING_BUCKETS.map((b) => receivables.buckets.get(b) ?? 0))

  return (
    <>
      <PageHead
        title="Dashboard"
        subtitle={`${state.settings.company.name} · books as of ${formatDate(day)}`}
        actions={
          <>
            <Link className="btn" to="/supplier-pricing">
              Check supplier prices
            </Link>
            <Link className="btn primary" to="/invoices/new">
              New invoice
            </Link>
          </>
        }
      />

      {status === 'error' && (
        <Banner tone="warn">
          Live pricing is unavailable — {statusMessage} Invoicing and reports are unaffected.
        </Banner>
      )}

      <div className="grid cols-4">
        <Stat
          label="Outstanding"
          value={formatMoney(receivables.total, currency)}
          note={`${receivables.rows.length} unpaid invoice${receivables.rows.length === 1 ? '' : 's'}`}
        />
        <Stat
          label="Overdue"
          value={formatMoney(receivables.overdue, currency)}
          tone={receivables.overdue > 0 ? 'neg' : undefined}
          note="Past the due date"
        />
        <Stat
          label="Income this month"
          value={formatMoney(mtd.totalIncome, currency)}
          note={`Gross profit ${formatMoney(mtd.grossProfit, currency)}`}
        />
        <Stat
          label="Net income YTD"
          value={formatMoney(ytd.netIncome, currency)}
          tone={ytd.netIncome >= 0 ? 'pos' : 'neg'}
          note={`Revenue ${formatMoney(ytd.totalIncome, currency)} · expenses ${formatMoney(
            ytd.totalExpenses + ytd.totalCogs,
            currency,
          )}`}
        />
      </div>

      <div className="grid side">
        <Card
          title="Recent invoices"
          actions={
            <Link className="btn sm" to="/invoices">
              View all
            </Link>
          }
          bodyClass="tight"
        >
          <div className="table-wrap">
            <table className="grid-table">
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Customer</th>
                  <th>Issued</th>
                  <th>Status</th>
                  <th className="num">Total</th>
                </tr>
              </thead>
              <tbody>
                {recent.map(({ invoice, customer, status: rowStatus, total }) => (
                  <tr key={invoice.id}>
                    <td>
                      <Link to={`/invoices/${invoice.id}`}>{invoice.number}</Link>
                    </td>
                    <td>{customer?.company || customer?.name || '—'}</td>
                    <td className="nowrap">{formatDate(invoice.issueDate)}</td>
                    <td>
                      <StatusBadge status={rowStatus} />
                    </td>
                    <td className="num">{formatMoney(total, currency)}</td>
                  </tr>
                ))}
                {!recent.length && (
                  <tr>
                    <td colSpan={5}>
                      <EmptyState title="No invoices yet">
                        <Link to="/invoices/new">Create your first invoice</Link>
                      </EmptyState>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="stack">
          <Card title="A/R aging" bodyClass="tight">
            <div className="stack sm" style={{ padding: '12px 0' }}>
              {AGING_BUCKETS.map((bucket) => {
                const value = receivables.buckets.get(bucket) ?? 0
                return (
                  <div key={bucket}>
                    <div className="split tiny">
                      <span className="muted">{bucket}</span>
                      <span className="right strong">{formatMoney(value, currency)}</span>
                    </div>
                    <div className="bar" style={{ marginTop: 4 }}>
                      <span
                        style={{
                          width: `${(value / maxBucket) * 100}%`,
                          background: bucket === 'Current' ? 'var(--brand)' : 'var(--danger)',
                        }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          </Card>

          <Card
            title="Live supplier feed"
            subtitle={statusMessage}
            actions={
              <Badge tone={status === 'live' ? 'ok' : status === 'error' ? 'danger' : 'warn'} dot>
                {watchedSkus.length} SKUs
              </Badge>
            }
            bodyClass="tight"
          >
            <div className="feed-log" style={{ padding: '10px 0 14px' }}>
              {events.slice(0, 6).map((event, index) => {
                const delta = event.previousCost == null ? null : event.cost - event.previousCost
                return (
                  <div className="entry" key={`${event.sku}-${event.at}-${index}`}>
                    <time>{new Date(event.at).toLocaleTimeString()}</time>
                    <div>
                      <span className="mono tiny">{event.sku}</span>{' '}
                      {delta != null && (
                        <span className={delta > 0 ? 'price-up' : 'price-down'}>
                          {delta > 0 ? '▲' : '▼'} {formatMoney(Math.abs(delta), currency)}
                        </span>
                      )}{' '}
                      → <strong>{formatMoney(event.cost, currency)}</strong>
                      <div className="tiny muted">{event.itemName ?? event.styleName}</div>
                    </div>
                  </div>
                )
              })}
              {!events.length && (
                <div className="tiny faint">
                  Watching {watchedSkus.length} linked SKUs. Changes show up here as they land.
                </div>
              )}
            </div>
          </Card>

          {squeezed.length > 0 && (
            <Card title="Margin watch" subtitle="Priced below 30% after the latest costs" bodyClass="tight">
              <div className="table-wrap">
                <table className="grid-table">
                  <tbody>
                    {squeezed.map(({ item, margin }) => (
                      <tr key={item.id}>
                        <td>
                          <div className="tiny strong">{item.name}</div>
                          <div className="tiny faint mono">{item.supplier?.sku}</div>
                        </td>
                        <td className="num" style={{ color: 'var(--danger)' }}>
                          {formatPercent(margin)}
                        </td>
                        <td className="num tiny muted">
                          {formatMoney(item.cost, currency)} → {formatMoney(item.unitPrice, currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      </div>
    </>
  )
}
