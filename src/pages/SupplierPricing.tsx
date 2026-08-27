import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { formatMoney, formatPercent, marginPct, parseNumber, priceFromCost } from '../lib/money'
import {
  fetchStyleProducts,
  searchStyles,
  SupplierApiError,
} from '../lib/supplierApi'
import type { SupplierProduct, SupplierStyle } from '../lib/types'
import { useApp } from '../store/AppStore'
import { usePriceFeed } from '../store/PriceFeed'
import {
  Badge,
  Banner,
  Card,
  EmptyState,
  PageHead,
  Stat,
  TextField,
} from '../components/ui'

interface BasketLine {
  product: SupplierProduct
  qty: number
}

const cacheLabel: Record<string, string> = {
  fresh: 'from cache',
  stale: 'stale — supplier unreachable',
  miss: 'fetched now',
  bypass: 'fetched now',
}

function warehouseTone(qty: number): string {
  if (qty === 0) return 'wh out'
  if (qty < 48) return 'wh low'
  return 'wh'
}

export default function SupplierPricing() {
  const { state, actions } = useApp()
  const navigate = useNavigate()
  const { supplier, status, statusMessage, events, enabled, setEnabled, watchedSkus, syncNow, syncing } =
    usePriceFeed()

  const [query, setQuery] = useState('')
  const [styles, setStyles] = useState<SupplierStyle[]>([])
  const [searching, setSearching] = useState(false)
  const [selected, setSelected] = useState<SupplierStyle | null>(null)
  const [products, setProducts] = useState<SupplierProduct[]>([])
  const [loadingProducts, setLoadingProducts] = useState(false)
  const [fetchNote, setFetchNote] = useState<string>('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [colorFilter, setColorFilter] = useState<string>('')
  const [markup, setMarkup] = useState(state.settings.defaultMarkupPct)
  const [basket, setBasket] = useState<BasketLine[]>([])

  const supplierId = state.settings.defaultSupplierId
  const currency = supplier?.currency ?? state.settings.currency
  const linkedSkus = useMemo(
    () => new Set(state.items.map((item) => item.supplier?.sku).filter(Boolean) as string[]),
    [state.items],
  )

  // Load the default catalogue view once the supplier service answers.
  useEffect(() => {
    let cancelled = false
    const run = async () => {
      setSearching(true)
      setError(null)
      try {
        const result = await searchStyles(supplierId, query)
        if (cancelled) return
        setStyles(result.styles)
        if (result.warning) setError(result.warning)
      } catch (err) {
        if (!cancelled) {
          setStyles([])
          setError(err instanceof SupplierApiError ? err.message : 'Catalogue search failed.')
        }
      } finally {
        if (!cancelled) setSearching(false)
      }
    }
    const timer = setTimeout(run, query ? 350 : 0)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [query, supplierId])

  const openStyle = async (style: SupplierStyle, force = false) => {
    setSelected(style)
    setColorFilter('')
    setLoadingProducts(true)
    setError(null)
    try {
      const result = await fetchStyleProducts(supplierId, style.styleId ?? style.styleName, force)
      setProducts(result.products)
      setFetchNote(
        `${result.products.length} SKUs · ${cacheLabel[result.cache] ?? result.cache} · ${new Date(
          result.fetchedAt,
        ).toLocaleTimeString()}`,
      )
    } catch (err) {
      setProducts([])
      setError(err instanceof SupplierApiError ? err.message : 'Could not load this style.')
    } finally {
      setLoadingProducts(false)
    }
  }

  const colors = useMemo(
    () => Array.from(new Set(products.map((p) => p.color))).sort(),
    [products],
  )
  const visibleProducts = useMemo(
    () => (colorFilter ? products.filter((p) => p.color === colorFilter) : products),
    [products, colorFilter],
  )

  const addToPriceList = (product: SupplierProduct) => {
    const existing = state.items.find((item) => item.supplier?.sku === product.sku)
    if (existing) {
      actions.applySupplierCost(existing.id, {
        cost: product.cost,
        currency,
        qtyAvailable: product.qty,
      })
      setNotice(`Updated “${existing.name}” — cost is now ${formatMoney(product.cost, currency)}.`)
      return
    }
    const item = actions.itemFromSupplierProduct(product, supplierId, currency)
    actions.saveItem({
      ...item,
      markupPct: markup,
      unitPrice: priceFromCost(product.cost, markup),
      autoPrice: true,
    })
    setNotice(
      `Added “${item.name}” to your price list at ${formatMoney(priceFromCost(product.cost, markup), currency)}.`,
    )
  }

  const addToBasket = (product: SupplierProduct) => {
    setBasket((current) => {
      const found = current.find((line) => line.product.sku === product.sku)
      if (found) {
        return current.map((line) =>
          line.product.sku === product.sku ? { ...line, qty: line.qty + 12 } : line,
        )
      }
      return [...current, { product, qty: 12 }]
    })
  }

  const basketTotals = useMemo(() => {
    const cost = basket.reduce((sum, line) => sum + line.qty * line.product.cost, 0)
    const revenue = basket.reduce(
      (sum, line) => sum + line.qty * priceFromCost(line.product.cost, markup),
      0,
    )
    return { cost, revenue, profit: revenue - cost }
  }, [basket, markup])

  const buildInvoice = () => {
    navigate('/invoices/new', {
      state: {
        supplierLines: basket.map((line) => ({
          description: [line.product.brand, line.product.styleName, line.product.color, line.product.size]
            .filter(Boolean)
            .join(' · '),
          qty: line.qty,
          unitPrice: priceFromCost(line.product.cost, markup),
          cost: line.product.cost,
          supplierSku: line.product.sku,
        })),
      },
    })
  }

  const feedTone =
    status === 'live' ? 'ok' : status === 'error' ? 'danger' : status === 'off' ? 'default' : 'warn'

  return (
    <>
      <PageHead
        title="Supplier pricing"
        subtitle="Search the distributor catalogue, see the cost and stock you'd actually pay today, and push it straight into your price list or an invoice."
        actions={
          <>
            <button
              type="button"
              className="btn"
              disabled={syncing || !watchedSkus.length}
              onClick={() => {
                void syncNow().then((result) =>
                  setNotice(
                    `Re-quoted ${watchedSkus.length} watched SKUs — ${result.updated} changed.`,
                  ),
                )
              }}
            >
              {syncing ? 'Syncing…' : 'Sync linked items'}
            </button>
            <button type="button" className="btn" onClick={() => setEnabled(!enabled)}>
              {enabled ? 'Pause live feed' : 'Resume live feed'}
            </button>
          </>
        }
      />

      {supplier && !supplier.live && (
        <Banner tone="warn">
          <div>
            <strong>{supplier.name} is running on the bundled demo catalogue.</strong> Add
            <code> SS_ACCOUNT_NUMBER</code> and <code>SS_API_KEY</code> to <code>.env</code> and restart
            the server to hit the real API — everything else on this page works the same way.
          </div>
        </Banner>
      )}
      {error && <Banner tone="danger">{error}</Banner>}
      {notice && <Banner tone="info">{notice}</Banner>}

      <div className="grid cols-4">
        <Stat
          label="Supplier"
          value={supplier?.name ?? '—'}
          note={supplier ? `${supplier.mode} mode · ${supplier.currency}` : 'service unreachable'}
        />
        <Stat
          label="Live feed"
          value={<Badge tone={feedTone} dot>{status}</Badge>}
          note={statusMessage}
        />
        <Stat label="SKUs watched" value={watchedSkus.length} note="Every linked item on your price list" />
        <Stat
          label="Requests left this minute"
          value={
            supplier
              ? (supplier.rateLimit.remainingReportedBySupplier ?? supplier.rateLimit.remainingLocal)
              : '—'
          }
          note={`Supplier cap is ${supplier?.rateLimit.perMinute ?? 60}/min`}
        />
      </div>

      <div className="grid side">
        <div className="stack">
          <Card
            title={selected ? `${selected.brand} ${selected.styleName}` : 'Pick a style'}
            subtitle={selected ? selected.title : 'Search on the right, then choose a style to price it out.'}
            actions={
              selected && (
                <button
                  type="button"
                  className="btn sm"
                  disabled={loadingProducts}
                  onClick={() => void openStyle(selected, true)}
                >
                  {loadingProducts ? 'Refreshing…' : 'Refresh prices'}
                </button>
              )
            }
            bodyClass="tight"
          >
            {!selected && (
              <EmptyState title="Nothing selected">
                Try “Gildan”, “hoodie”, or a part number.
              </EmptyState>
            )}

            {selected && (
              <>
                <div className="toolbar" style={{ padding: '10px 0' }}>
                  <span className="tiny faint">{fetchNote}</span>
                  <div className="right" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <span className="tiny muted">Markup</span>
                    <div style={{ width: 92 }}>
                      <input
                        type="number"
                        step="5"
                        value={markup}
                        onChange={(e) => setMarkup(parseNumber(e.target.value))}
                      />
                    </div>
                  </div>
                </div>

                {colors.length > 1 && (
                  <div className="chip-row" style={{ paddingBottom: 12 }}>
                    <button
                      type="button"
                      className={`chip ${colorFilter === '' ? 'active' : ''}`}
                      onClick={() => setColorFilter('')}
                    >
                      All colours
                    </button>
                    {colors.map((color) => (
                      <button
                        key={color}
                        type="button"
                        className={`chip ${colorFilter === color ? 'active' : ''}`}
                        onClick={() => setColorFilter(color)}
                      >
                        {color}
                      </button>
                    ))}
                  </div>
                )}

                <div className="table-wrap">
                  <table className="grid-table">
                    <thead>
                      <tr>
                        <th>SKU</th>
                        <th>Colour / size</th>
                        <th className="num">Your cost</th>
                        <th className="num">Sell @ {markup}%</th>
                        <th className="num">Margin</th>
                        <th>Stock by warehouse</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {visibleProducts.map((product) => {
                        const sell = priceFromCost(product.cost, markup)
                        return (
                          <tr key={product.sku}>
                            <td className="mono tiny">
                              {product.sku}
                              {linkedSkus.has(product.sku) && (
                                <div>
                                  <Badge tone="brand">on price list</Badge>
                                </div>
                              )}
                            </td>
                            <td>
                              <div>{product.color}</div>
                              <div className="tiny muted">{product.size}</div>
                            </td>
                            <td className="num">
                              <div className="strong">{formatMoney(product.cost, currency)}</div>
                              {product.casePrice ? (
                                <div className="tiny faint nowrap">
                                  {formatMoney(product.casePrice, currency)}/ea in{' '}
                                  {product.caseQty ?? '—'}s
                                </div>
                              ) : null}
                              {product.salePrice && (
                                <div className="tiny" style={{ color: 'var(--ok)' }}>
                                  on sale to {product.saleEndsAt}
                                </div>
                              )}
                            </td>
                            <td className="num">{formatMoney(sell, currency)}</td>
                            <td className="num">{formatPercent(marginPct(sell, product.cost))}</td>
                            <td>
                              <div className="wh-list">
                                {product.warehouses.length ? (
                                  product.warehouses.map((w) => (
                                    <span
                                      key={w.code}
                                      className={warehouseTone(w.qty)}
                                      title={
                                        w.expectedInventory
                                          ? `${w.expectedInventory} inbound`
                                          : undefined
                                      }
                                    >
                                      {w.code} {w.qty}
                                    </span>
                                  ))
                                ) : (
                                  <span className="tiny faint">—</span>
                                )}
                              </div>
                              <div className="tiny faint">{product.qty.toLocaleString()} total</div>
                            </td>
                            <td className="num nowrap">
                              <div className="stack sm" style={{ alignItems: 'flex-end', gap: 4 }}>
                                <button
                                  type="button"
                                  className="btn sm"
                                  onClick={() => addToPriceList(product)}
                                >
                                  {linkedSkus.has(product.sku) ? 'Update cost' : 'Add to list'}
                                </button>
                                <button
                                  type="button"
                                  className="btn sm"
                                  onClick={() => addToBasket(product)}
                                >
                                  Add to quote
                                </button>
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                      {!visibleProducts.length && !loadingProducts && (
                        <tr>
                          <td colSpan={7}>
                            <EmptyState title="No SKUs returned for this style" />
                          </td>
                        </tr>
                      )}
                      {loadingProducts && (
                        <tr>
                          <td colSpan={7}>
                            <div className="empty pulse">Fetching live pricing…</div>
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Card>

          {basket.length > 0 && (
            <Card
              title="Quote builder"
              subtitle={`${basket.length} SKU${basket.length === 1 ? '' : 's'} · sell prices at ${markup}% markup`}
              actions={
                <>
                  <button type="button" className="btn" onClick={() => setBasket([])}>
                    Clear
                  </button>
                  <button type="button" className="btn primary" onClick={buildInvoice}>
                    Create invoice
                  </button>
                </>
              }
              bodyClass="tight"
            >
              <div className="table-wrap">
                <table className="grid-table">
                  <thead>
                    <tr>
                      <th>SKU</th>
                      <th>Description</th>
                      <th className="num" style={{ width: 90 }}>Qty</th>
                      <th className="num">Cost</th>
                      <th className="num">Sell</th>
                      <th className="num">Line profit</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {basket.map((line) => {
                      const sell = priceFromCost(line.product.cost, markup)
                      return (
                        <tr key={line.product.sku}>
                          <td className="mono tiny">{line.product.sku}</td>
                          <td>
                            {line.product.brand} {line.product.styleName} · {line.product.color} ·{' '}
                            {line.product.size}
                          </td>
                          <td className="num">
                            <input
                              type="number"
                              min="1"
                              value={line.qty}
                              onChange={(e) =>
                                setBasket((current) =>
                                  current.map((l) =>
                                    l.product.sku === line.product.sku
                                      ? { ...l, qty: Math.max(1, parseNumber(e.target.value)) }
                                      : l,
                                  ),
                                )
                              }
                            />
                          </td>
                          <td className="num">{formatMoney(line.qty * line.product.cost, currency)}</td>
                          <td className="num">{formatMoney(line.qty * sell, currency)}</td>
                          <td className="num strong">
                            {formatMoney(line.qty * (sell - line.product.cost), currency)}
                          </td>
                          <td className="num">
                            <button
                              type="button"
                              className="btn sm ghost"
                              onClick={() =>
                                setBasket((current) =>
                                  current.filter((l) => l.product.sku !== line.product.sku),
                                )
                              }
                            >
                              ✕
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={3} className="strong">
                        Totals
                      </td>
                      <td className="num">{formatMoney(basketTotals.cost, currency)}</td>
                      <td className="num">{formatMoney(basketTotals.revenue, currency)}</td>
                      <td className="num strong">{formatMoney(basketTotals.profit, currency)}</td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            </Card>
          )}
        </div>

        <div className="stack">
          <Card title="Catalogue search" bodyClass="tight">
            <div style={{ padding: '10px 0' }}>
              <TextField
                label={supplier ? `Search ${supplier.name}` : 'Search catalogue'}
                value={query}
                onChange={setQuery}
                placeholder="Brand, style, part number…"
              />
            </div>
            {searching && <div className="empty pulse tiny">Searching…</div>}
            <div className="style-list" style={{ paddingBottom: 12 }}>
              {styles.map((style) => (
                <button
                  key={`${style.styleId}-${style.partNumber}`}
                  type="button"
                  className={`style-card ${selected?.styleId === style.styleId ? 'selected' : ''}`}
                  style={{ textAlign: 'left', cursor: 'pointer' }}
                  onClick={() => void openStyle(style)}
                >
                  <div
                    className="thumb"
                    style={style.image ? { backgroundImage: `url(${style.image})` } : undefined}
                  >
                    {!style.image && style.brand.slice(0, 3).toUpperCase()}
                  </div>
                  <div className="body">
                    <div className="title">
                      {style.brand} {style.styleName}
                    </div>
                    <div className="sub">{style.title}</div>
                    <div className="tiny faint">
                      {style.category}
                      {style.partNumber ? ` · part ${style.partNumber}` : ''}
                    </div>
                  </div>
                </button>
              ))}
              {!styles.length && !searching && (
                <EmptyState title="No styles matched" >Try a broader term.</EmptyState>
              )}
            </div>
          </Card>

          <Card
            title="Price change feed"
            subtitle={statusMessage}
            actions={
              <Badge tone={feedTone} dot>
                {status}
              </Badge>
            }
            bodyClass="tight"
          >
            <div className="feed-log" style={{ padding: '10px 0 14px' }}>
              {events.map((event, index) => {
                const delta =
                  event.previousCost == null ? null : event.cost - event.previousCost
                return (
                  <div className="entry" key={`${event.sku}-${event.at}-${index}`}>
                    <time>{new Date(event.at).toLocaleTimeString()}</time>
                    <div>
                      <div>
                        <span className="mono tiny">{event.sku}</span>{' '}
                        {delta == null ? (
                          <Badge>first quote</Badge>
                        ) : (
                          <span className={delta > 0 ? 'price-up' : 'price-down'}>
                            {delta > 0 ? '▲' : '▼'} {formatMoney(Math.abs(delta), currency)}
                          </span>
                        )}{' '}
                        → <strong>{formatMoney(event.cost, currency)}</strong>
                      </div>
                      <div className="tiny muted">
                        {event.itemName ?? `${event.brand} ${event.styleName} ${event.color} ${event.size}`}
                        {event.unitPrice
                          ? ` · margin now ${formatPercent(marginPct(event.unitPrice, event.cost))}`
                          : ''}
                      </div>
                    </div>
                  </div>
                )
              })}
              {!events.length && (
                <div className="tiny faint">
                  No movement yet. The feed pushes an entry whenever a watched SKU's cost changes.
                </div>
              )}
            </div>
          </Card>
        </div>
      </div>
    </>
  )
}
