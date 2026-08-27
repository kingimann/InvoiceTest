import { useMemo, useState } from 'react'
import { newId } from '../lib/id'
import { formatMoney, formatPercent, marginPct, parseNumber, priceFromCost, round2 } from '../lib/money'
import { quoteSkus, SupplierApiError } from '../lib/supplierApi'
import type { Item, ItemType } from '../lib/types'
import { useApp } from '../store/AppStore'
import { usePriceFeed } from '../store/PriceFeed'
import {
  Badge,
  Banner,
  Card,
  Checkbox,
  EmptyState,
  Modal,
  PageHead,
  SearchInput,
  SelectField,
  Stat,
  TextField,
} from '../components/ui'

const TYPES: Array<{ value: ItemType; label: string }> = [
  { value: 'inventory', label: 'Inventory — a physical good you resell' },
  { value: 'noninventory', label: 'Non-inventory — bought per job' },
  { value: 'service', label: 'Service — labour or a fee' },
]

const emptyItem = (markupPct: number): Item => ({
  id: newId('itm'),
  sku: '',
  name: '',
  description: '',
  type: 'inventory',
  unitPrice: 0,
  cost: 0,
  taxable: true,
  markupPct,
  autoPrice: false,
  supplier: null,
  createdAt: new Date().toISOString(),
})

function relativeTime(iso: string | null): string {
  if (!iso) return 'never'
  const seconds = Math.round((Date.now() - new Date(iso).getTime()) / 1000)
  if (seconds < 60) return `${seconds}s ago`
  if (seconds < 3600) return `${Math.round(seconds / 60)}m ago`
  if (seconds < 86400) return `${Math.round(seconds / 3600)}h ago`
  return `${Math.round(seconds / 86400)}d ago`
}

export default function Items() {
  const { state, actions } = useApp()
  const { syncNow, syncing, supplier } = usePriceFeed()
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<Item | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busySku, setBusySku] = useState<string | null>(null)
  const currency = state.settings.currency
  const supplierId = state.settings.defaultSupplierId

  const rows = useMemo(() => {
    const term = query.trim().toLowerCase()
    return state.items
      .filter((item) =>
        term
          ? [item.sku, item.name, item.description, item.supplier?.sku ?? '']
              .join(' ')
              .toLowerCase()
              .includes(term)
          : true,
      )
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [state.items, query])

  const linkedCount = state.items.filter((i) => i.supplier?.sku).length
  const thinMargin = state.items.filter(
    (i) => i.type !== 'service' && i.unitPrice > 0 && marginPct(i.unitPrice, i.cost) < 25,
  ).length

  const syncAll = async () => {
    setError(null)
    setMessage(null)
    try {
      const result = await syncNow()
      setMessage(
        `Re-quoted ${linkedCount} linked ${linkedCount === 1 ? 'item' : 'items'} — ${result.updated} cost${result.updated === 1 ? '' : 's'} moved, ${result.unchanged} unchanged${
          result.missing.length ? `, ${result.missing.length} SKU(s) not found` : ''
        }.`,
      )
    } catch (err) {
      setError(err instanceof SupplierApiError ? err.message : 'Cost sync failed.')
    }
  }

  const syncOne = async (item: Item) => {
    if (!item.supplier?.sku) return
    setBusySku(item.supplier.sku)
    setError(null)
    setMessage(null)
    try {
      const result = await quoteSkus(item.supplier.supplierId, [item.supplier.sku])
      const quote = result.quotes[0]
      if (!quote) {
        setError(`${item.supplier.sku} was not found at ${supplier?.name ?? 'the supplier'}.`)
        return
      }
      actions.applySupplierCost(item.id, {
        cost: quote.cost,
        currency: result.currency,
        qtyAvailable: quote.qty,
      })
      setMessage(
        `${item.name}: cost now ${formatMoney(quote.cost, result.currency)} · ${quote.qty} on hand at the supplier.`,
      )
    } catch (err) {
      setError(err instanceof SupplierApiError ? err.message : 'Price check failed.')
    } finally {
      setBusySku(null)
    }
  }

  return (
    <>
      <PageHead
        title="Products & services"
        subtitle="Your price list. Items linked to a supplier SKU keep their cost — and optionally their price — current from the live feed."
        actions={
          <>
            <button type="button" className="btn" disabled={syncing || !linkedCount} onClick={syncAll}>
              {syncing ? 'Syncing…' : 'Sync all costs'}
            </button>
            <button
              type="button"
              className="btn primary"
              onClick={() => setEditing(emptyItem(state.settings.defaultMarkupPct))}
            >
              New item
            </button>
          </>
        }
      />

      {message && <Banner tone="info">{message}</Banner>}
      {error && <Banner tone="danger">{error}</Banner>}

      <div className="grid cols-3">
        <Stat label="Items" value={state.items.length} />
        <Stat
          label="Linked to a supplier"
          value={linkedCount}
          note={supplier ? `${supplier.name} · ${supplier.mode} mode` : 'Supplier service offline'}
        />
        <Stat
          label="Under 25% margin"
          value={thinMargin}
          tone={thinMargin ? 'neg' : undefined}
          note="Worth re-pricing when supplier costs climb"
        />
      </div>

      <Card bodyClass="tight">
        <div className="toolbar" style={{ padding: '6px 0 12px' }}>
          <SearchInput value={query} onChange={setQuery} placeholder="Search items or supplier SKUs…" />
        </div>
        <div className="table-wrap">
          <table className="grid-table">
            <thead>
              <tr>
                <th>Item</th>
                <th>Supplier SKU</th>
                <th className="num">Cost</th>
                <th className="num">Price</th>
                <th className="num">Margin</th>
                <th>Availability</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((item) => {
                const margin = marginPct(item.unitPrice, item.cost)
                const isService = item.type === 'service'
                return (
                  <tr key={item.id}>
                    <td>
                      <div className="strong">{item.name || <span className="faint">Untitled</span>}</div>
                      <div className="tiny muted mono">{item.sku}</div>
                    </td>
                    <td>
                      {item.supplier ? (
                        <div>
                          <div className="mono tiny">{item.supplier.sku}</div>
                          <div className="tiny faint">
                            synced {relativeTime(item.supplier.syncedAt)}
                            {item.autoPrice ? ' · auto-priced' : ''}
                          </div>
                        </div>
                      ) : (
                        <span className="tiny faint">—</span>
                      )}
                    </td>
                    <td className="num">{formatMoney(item.cost, currency)}</td>
                    <td className="num">{formatMoney(item.unitPrice, currency)}</td>
                    <td className="num">
                      {isService ? (
                        <span className="faint">—</span>
                      ) : (
                        <span style={margin < 25 ? { color: 'var(--danger)' } : undefined}>
                          {formatPercent(margin)}
                        </span>
                      )}
                    </td>
                    <td>
                      {item.supplier?.qtyAvailable == null ? (
                        <span className="tiny faint">—</span>
                      ) : (
                        <Badge tone={item.supplier.qtyAvailable > 100 ? 'ok' : 'warn'}>
                          {item.supplier.qtyAvailable.toLocaleString()} available
                        </Badge>
                      )}
                    </td>
                    <td className="num nowrap">
                      {item.supplier && (
                        <button
                          type="button"
                          className="btn sm"
                          disabled={busySku === item.supplier.sku}
                          onClick={() => void syncOne(item)}
                        >
                          {busySku === item.supplier.sku ? '…' : 'Check price'}
                        </button>
                      )}{' '}
                      <button type="button" className="btn sm" onClick={() => setEditing(item)}>
                        Edit
                      </button>
                    </td>
                  </tr>
                )
              })}
              {!rows.length && (
                <tr>
                  <td colSpan={7}>
                    <EmptyState title="No items yet">
                      Add one by hand, or pull blanks straight from the supplier catalogue under
                      Supplier pricing.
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
          title={state.items.some((i) => i.id === editing.id) ? 'Edit item' : 'New item'}
          onClose={() => setEditing(null)}
          footer={
            <>
              {state.items.some((i) => i.id === editing.id) && (
                <button
                  type="button"
                  className="btn danger"
                  onClick={() => {
                    actions.deleteItem(editing.id)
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
                  actions.saveItem({
                    ...editing,
                    cost: round2(editing.cost),
                    unitPrice: round2(editing.unitPrice),
                  })
                  setEditing(null)
                }}
              >
                Save item
              </button>
            </>
          }
        >
          <div className="field-row">
            <TextField
              label="Name"
              value={editing.name}
              onChange={(name) => setEditing({ ...editing, name })}
            />
            <TextField
              label="Your SKU"
              value={editing.sku}
              onChange={(sku) => setEditing({ ...editing, sku })}
            />
          </div>
          <SelectField
            label="Type"
            value={editing.type}
            onChange={(type) => setEditing({ ...editing, type })}
            options={TYPES}
          />
          <div className="field">
            <label>Description</label>
            <textarea
              value={editing.description}
              onChange={(e) => setEditing({ ...editing, description: e.target.value })}
            />
          </div>
          <div className="field-row">
            <TextField
              label="Unit cost"
              type="number"
              step="0.01"
              value={editing.cost}
              onChange={(value) => {
                const cost = parseNumber(value)
                setEditing({
                  ...editing,
                  cost,
                  unitPrice: editing.autoPrice
                    ? priceFromCost(cost, editing.markupPct)
                    : editing.unitPrice,
                })
              }}
            />
            <TextField
              label="Markup %"
              type="number"
              step="1"
              value={editing.markupPct}
              onChange={(value) => {
                const markupPct = parseNumber(value)
                setEditing({
                  ...editing,
                  markupPct,
                  unitPrice: editing.autoPrice
                    ? priceFromCost(editing.cost, markupPct)
                    : editing.unitPrice,
                })
              }}
            />
            <TextField
              label="Sell price"
              type="number"
              step="0.01"
              value={editing.unitPrice}
              disabled={editing.autoPrice}
              onChange={(value) => setEditing({ ...editing, unitPrice: parseNumber(value) })}
              hint={
                editing.unitPrice > 0
                  ? `${formatPercent(marginPct(editing.unitPrice, editing.cost))} margin`
                  : undefined
              }
            />
          </div>
          <Checkbox
            label="Re-price automatically from cost + markup whenever the supplier cost changes"
            checked={editing.autoPrice}
            onChange={(autoPrice) =>
              setEditing({
                ...editing,
                autoPrice,
                unitPrice: autoPrice
                  ? priceFromCost(editing.cost, editing.markupPct)
                  : editing.unitPrice,
              })
            }
          />
          <Checkbox
            label={`Charge ${state.settings.taxLabel} on this item`}
            checked={editing.taxable}
            onChange={(taxable) => setEditing({ ...editing, taxable })}
          />

          <Card title="Supplier link" bodyClass="tight">
            <div className="field-row" style={{ paddingTop: 10 }}>
              <TextField
                label="Supplier SKU"
                value={editing.supplier?.sku ?? ''}
                onChange={(sku) =>
                  setEditing({
                    ...editing,
                    supplier: sku
                      ? {
                          supplierId: editing.supplier?.supplierId ?? supplierId,
                          sku,
                          cost: editing.supplier?.cost ?? editing.cost,
                          currency: editing.supplier?.currency ?? currency,
                          syncedAt: editing.supplier?.syncedAt ?? null,
                          qtyAvailable: editing.supplier?.qtyAvailable ?? null,
                        }
                      : null,
                  })
                }
                hint={`Linked items are watched by the live feed at ${supplier?.name ?? 'the configured supplier'}.`}
              />
            </div>
            <div style={{ padding: '0 0 12px' }}>
              <button
                type="button"
                className="btn sm"
                disabled={!editing.supplier?.sku || busySku === editing.supplier.sku}
                onClick={async () => {
                  if (!editing.supplier?.sku) return
                  setBusySku(editing.supplier.sku)
                  setError(null)
                  try {
                    const result = await quoteSkus(editing.supplier.supplierId, [
                      editing.supplier.sku,
                    ])
                    const quote = result.quotes[0]
                    if (!quote) {
                      setError(`${editing.supplier.sku} was not found at the supplier.`)
                      return
                    }
                    setEditing((current) =>
                      current && current.supplier
                        ? {
                            ...current,
                            cost: quote.cost,
                            unitPrice: current.autoPrice
                              ? priceFromCost(quote.cost, current.markupPct)
                              : current.unitPrice,
                            supplier: {
                              ...current.supplier,
                              cost: quote.cost,
                              currency: result.currency,
                              qtyAvailable: quote.qty,
                              syncedAt: new Date().toISOString(),
                            },
                          }
                        : current,
                    )
                  } catch (err) {
                    setError(err instanceof SupplierApiError ? err.message : 'Price check failed.')
                  } finally {
                    setBusySku(null)
                  }
                }}
              >
                Fetch current cost
              </button>
            </div>
          </Card>
        </Modal>
      )}
    </>
  )
}
