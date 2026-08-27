import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { invoiceTotals, lineAmount } from '../lib/calc'
import { dueDateFromTerms, newId } from '../lib/id'
import { formatMoney, formatPercent, parseNumber, round2 } from '../lib/money'
import { quoteSkus, SupplierApiError } from '../lib/supplierApi'
import type { Invoice, InvoiceLine } from '../lib/types'
import { blankInvoice, useApp } from '../store/AppStore'
import { Banner, Card, Checkbox, PageHead, TextField } from '../components/ui'

interface SupplierLineSeed {
  description: string
  qty: number
  unitPrice: number
  cost: number
  supplierSku: string
}

const emptyLine = (): InvoiceLine => ({
  id: newId('lin'),
  itemId: null,
  description: '',
  qty: 1,
  unitPrice: 0,
  cost: 0,
  taxable: true,
  supplierSku: null,
})

export default function InvoiceEditor() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const { state, actions } = useApp()
  const currency = state.settings.currency

  const [invoice, setInvoice] = useState<Invoice>(() => {
    const existing = id ? state.invoices.find((i) => i.id === id) : undefined
    if (existing) return structuredClone(existing)

    const seeded = blankInvoice(state, searchParams.get('customer') ?? '')
    const seeds = (location.state as { supplierLines?: SupplierLineSeed[] } | null)?.supplierLines
    if (seeds?.length) {
      seeded.lines = seeds.map((seed) => ({
        id: newId('lin'),
        itemId: null,
        description: seed.description,
        qty: seed.qty,
        unitPrice: seed.unitPrice,
        cost: seed.cost,
        taxable: true,
        supplierSku: seed.supplierSku,
      }))
    }
    seeded.dueDate = dueDateFromTerms(seeded.issueDate, seeded.terms)
    return seeded
  })
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  const isNew = !id
  const customer = state.customers.find((c) => c.id === invoice.customerId)
  const totals = useMemo(() => invoiceTotals(invoice, customer), [invoice, customer])

  useEffect(() => {
    if (!invoice.lines.length) {
      setInvoice((current) => ({ ...current, lines: [emptyLine()] }))
    }
    // Only ever seeds the very first empty row.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const patchLine = (lineId: string, patch: Partial<InvoiceLine>) =>
    setInvoice((current) => ({
      ...current,
      lines: current.lines.map((line) => (line.id === lineId ? { ...line, ...patch } : line)),
    }))

  const pickItem = (lineId: string, itemId: string) => {
    const item = state.items.find((i) => i.id === itemId)
    if (!item) {
      patchLine(lineId, { itemId: null })
      return
    }
    patchLine(lineId, {
      itemId: item.id,
      description: item.name,
      unitPrice: item.unitPrice,
      cost: item.cost,
      taxable: item.taxable,
      supplierSku: item.supplier?.sku ?? null,
    })
  }

  /** Re-quote every line that carries a supplier SKU, so margins reflect today. */
  const refreshCosts = async () => {
    const skus = Array.from(
      new Set(invoice.lines.map((line) => line.supplierSku).filter(Boolean) as string[]),
    )
    if (!skus.length) return
    setRefreshing(true)
    setError(null)
    setNotice(null)
    try {
      const result = await quoteSkus(state.settings.defaultSupplierId, skus)
      const bySku = new Map(result.quotes.map((quote) => [quote.sku.toUpperCase(), quote]))
      let moved = 0
      setInvoice((current) => ({
        ...current,
        lines: current.lines.map((line) => {
          if (!line.supplierSku) return line
          const quote = bySku.get(line.supplierSku.toUpperCase())
          if (!quote) return line
          if (Math.abs(quote.cost - line.cost) >= 0.005) moved += 1
          return { ...line, cost: quote.cost }
        }),
      }))
      setNotice(
        moved
          ? `${moved} line cost${moved === 1 ? '' : 's'} updated from the supplier — check the margin before you send.`
          : 'Supplier costs are unchanged.',
      )
    } catch (err) {
      setError(err instanceof SupplierApiError ? err.message : 'Could not refresh supplier costs.')
    } finally {
      setRefreshing(false)
    }
  }

  const save = (issue: boolean) => {
    if (!invoice.customerId) {
      setError('Pick a customer before saving.')
      return
    }
    const cleaned: Invoice = {
      ...invoice,
      lines: invoice.lines
        .filter((line) => line.description.trim() || line.qty !== 1 || line.unitPrice !== 0)
        .map((line) => ({
          ...line,
          qty: round2(line.qty),
          unitPrice: round2(line.unitPrice),
          cost: round2(line.cost),
        })),
      draft: issue ? false : invoice.draft,
    }
    if (!cleaned.lines.length) {
      setError('An invoice needs at least one line.')
      return
    }
    // A new invoice only consumes a number once it stops being a draft.
    if (isNew && issue) cleaned.number = actions.reserveInvoiceNumber()
    actions.saveInvoice(cleaned)
    navigate(`/invoices/${cleaned.id}`)
  }

  return (
    <>
      <PageHead
        title={isNew ? 'New invoice' : `Edit ${invoice.number}`}
        subtitle="Line costs are snapshots — refresh them from the supplier before you commit to a price."
        actions={
          <>
            <button type="button" className="btn" onClick={() => navigate(-1)}>
              Cancel
            </button>
            <button type="button" className="btn" onClick={() => save(false)}>
              Save draft
            </button>
            <button type="button" className="btn primary" onClick={() => save(true)}>
              {invoice.draft ? 'Save & issue' : 'Save invoice'}
            </button>
          </>
        }
      />

      {error && <Banner tone="danger">{error}</Banner>}
      {notice && <Banner tone="info">{notice}</Banner>}

      <Card title="Details" bodyClass="tight">
        <div className="field-row" style={{ padding: '12px 0' }}>
          <div className="field">
            <label>Customer</label>
            <select
              value={invoice.customerId}
              onChange={(e) => setInvoice({ ...invoice, customerId: e.target.value })}
            >
              <option value="">Select a customer…</option>
              {state.customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.company ? `${c.name} — ${c.company}` : c.name}
                </option>
              ))}
            </select>
            {customer?.taxExempt && (
              <div className="hint">This customer is tax exempt — no {state.settings.taxLabel} will be charged.</div>
            )}
          </div>
          <TextField
            label="Invoice #"
            value={invoice.number}
            onChange={(number) => setInvoice({ ...invoice, number })}
            hint={isNew ? 'Assigned when you issue it' : undefined}
          />
          <TextField
            label="PO number"
            value={invoice.poNumber}
            onChange={(poNumber) => setInvoice({ ...invoice, poNumber })}
          />
        </div>
        <div className="field-row" style={{ padding: '0 0 14px' }}>
          <TextField
            label="Issue date"
            type="date"
            value={invoice.issueDate}
            onChange={(issueDate) =>
              setInvoice({
                ...invoice,
                issueDate,
                dueDate: dueDateFromTerms(issueDate, invoice.terms),
              })
            }
          />
          <div className="field">
            <label>Terms</label>
            <select
              value={invoice.terms}
              onChange={(e) =>
                setInvoice({
                  ...invoice,
                  terms: e.target.value,
                  dueDate: dueDateFromTerms(invoice.issueDate, e.target.value),
                })
              }
            >
              {['Due on receipt', 'Net 15', 'Net 30', 'Net 45', 'Net 60'].map((term) => (
                <option key={term} value={term}>
                  {term}
                </option>
              ))}
            </select>
          </div>
          <TextField
            label="Due date"
            type="date"
            value={invoice.dueDate}
            onChange={(dueDate) => setInvoice({ ...invoice, dueDate })}
          />
        </div>
      </Card>

      <Card
        title="Lines"
        actions={
          <>
            <button
              type="button"
              className="btn sm"
              disabled={refreshing || !invoice.lines.some((l) => l.supplierSku)}
              onClick={() => void refreshCosts()}
            >
              {refreshing ? 'Checking…' : 'Refresh supplier costs'}
            </button>
            <button
              type="button"
              className="btn sm"
              onClick={() => setInvoice({ ...invoice, lines: [...invoice.lines, emptyLine()] })}
            >
              Add line
            </button>
          </>
        }
        bodyClass="tight"
      >
        <div className="table-wrap">
          <table className="grid-table line-table">
            <thead>
              <tr>
                <th style={{ minWidth: 200 }}>Item</th>
                <th style={{ minWidth: 220 }}>Description</th>
                <th className="num" style={{ width: 90 }}>Qty</th>
                <th className="num" style={{ width: 110 }}>Price</th>
                <th className="num" style={{ width: 110 }}>Unit cost</th>
                <th className="num" style={{ width: 90 }}>Margin</th>
                <th className="num" style={{ width: 110 }}>Amount</th>
                <th style={{ width: 60 }}>Tax</th>
                <th style={{ width: 40 }} />
              </tr>
            </thead>
            <tbody>
              {invoice.lines.map((line) => {
                const amount = lineAmount(line)
                const margin = line.unitPrice > 0 ? ((line.unitPrice - line.cost) / line.unitPrice) * 100 : 0
                return (
                  <tr key={line.id}>
                    <td>
                      <select
                        value={line.itemId ?? ''}
                        onChange={(e) => pickItem(line.id, e.target.value)}
                      >
                        <option value="">Custom line</option>
                        {state.items.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name}
                          </option>
                        ))}
                      </select>
                      {line.supplierSku && (
                        <div className="tiny faint mono">{line.supplierSku}</div>
                      )}
                    </td>
                    <td>
                      <input
                        value={line.description}
                        placeholder="What are you billing for?"
                        onChange={(e) => patchLine(line.id, { description: e.target.value })}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        step="1"
                        min="0"
                        value={line.qty}
                        onChange={(e) => patchLine(line.id, { qty: parseNumber(e.target.value) })}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        step="0.01"
                        value={line.unitPrice}
                        onChange={(e) =>
                          patchLine(line.id, { unitPrice: parseNumber(e.target.value) })
                        }
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        step="0.01"
                        value={line.cost}
                        onChange={(e) => patchLine(line.id, { cost: parseNumber(e.target.value) })}
                      />
                    </td>
                    <td
                      className="num tiny"
                      style={margin < 20 && line.unitPrice > 0 ? { color: 'var(--danger)' } : undefined}
                    >
                      {line.unitPrice > 0 ? formatPercent(margin, 0) : '—'}
                    </td>
                    <td className="num strong">{formatMoney(amount, currency)}</td>
                    <td>
                      <input
                        type="checkbox"
                        checked={line.taxable}
                        onChange={(e) => patchLine(line.id, { taxable: e.target.checked })}
                      />
                    </td>
                    <td className="num">
                      <button
                        type="button"
                        className="btn sm ghost"
                        onClick={() =>
                          setInvoice({
                            ...invoice,
                            lines: invoice.lines.filter((l) => l.id !== line.id),
                          })
                        }
                      >
                        ✕
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid side">
        <Card title="Notes" bodyClass="tight">
          <div className="stack sm" style={{ padding: '12px 0' }}>
            <div className="field">
              <label>Notes shown on the invoice</label>
              <textarea
                value={invoice.notes}
                onChange={(e) => setInvoice({ ...invoice, notes: e.target.value })}
              />
            </div>
            <div className="field">
              <label>Internal memo (never printed)</label>
              <textarea
                value={invoice.memo}
                onChange={(e) => setInvoice({ ...invoice, memo: e.target.value })}
              />
            </div>
          </div>
        </Card>

        <Card title="Totals" bodyClass="tight">
          <div className="stack sm" style={{ padding: '12px 0' }}>
            <div className="field-row">
              <TextField
                label="Discount %"
                type="number"
                step="0.5"
                value={invoice.discountPct}
                onChange={(value) => setInvoice({ ...invoice, discountPct: parseNumber(value) })}
              />
              <TextField
                label={`${state.settings.taxLabel} %`}
                type="number"
                step="0.5"
                value={invoice.taxRate}
                onChange={(value) => setInvoice({ ...invoice, taxRate: parseNumber(value) })}
              />
            </div>
            <div className="totals">
              <div className="row">
                <span>Subtotal</span>
                <span className="num">{formatMoney(totals.subtotal, currency)}</span>
              </div>
              {totals.discount > 0 && (
                <div className="row">
                  <span>Discount</span>
                  <span className="num">−{formatMoney(totals.discount, currency)}</span>
                </div>
              )}
              <div className="row">
                <span>
                  {state.settings.taxLabel} on {formatMoney(totals.taxableBase, currency)}
                </span>
                <span className="num">{formatMoney(totals.tax, currency)}</span>
              </div>
              <div className="row grand">
                <span>Total</span>
                <span className="num">{formatMoney(totals.total, currency)}</span>
              </div>
              <div className="row muted tiny">
                <span>Cost of goods</span>
                <span className="num">{formatMoney(totals.cost, currency)}</span>
              </div>
              <div className="row tiny">
                <span className="muted">Gross profit</span>
                <span
                  className="num strong"
                  style={totals.marginPct < 20 ? { color: 'var(--danger)' } : undefined}
                >
                  {formatMoney(totals.grossProfit, currency)} · {formatPercent(totals.marginPct)}
                </span>
              </div>
            </div>
            <Checkbox
              label="Keep as draft (not counted in the books yet)"
              checked={invoice.draft}
              onChange={(draft) => setInvoice({ ...invoice, draft })}
            />
          </div>
        </Card>
      </div>
    </>
  )
}
