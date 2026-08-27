import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { listSuppliers, quoteSkus, watchPrices, SupplierApiError } from '../lib/supplierApi'
import type { PriceChange, SupplierStatus } from '../lib/types'
import { useApp } from './AppStore'

const ENABLED_KEY = 'ledgerline.pricefeed.enabled'

export interface FeedEvent extends PriceChange {
  at: number
  itemId: string | null
  itemName: string | null
  /** Sell price at the moment the cost moved, for the margin warning. */
  unitPrice: number | null
}

interface PriceFeedValue {
  suppliers: SupplierStatus[]
  supplier: SupplierStatus | null
  status: 'idle' | 'connecting' | 'live' | 'error' | 'off'
  statusMessage: string
  enabled: boolean
  setEnabled: (enabled: boolean) => void
  watchedSkus: string[]
  lastEventAt: number | null
  events: FeedEvent[]
  clearEvents: () => void
  /** Re-quote every linked item now and write the costs back. Returns how many moved. */
  syncNow: () => Promise<{ updated: number; unchanged: number; missing: string[] }>
  syncing: boolean
  refreshSuppliers: () => Promise<void>
}

const PriceFeedContext = createContext<PriceFeedValue | null>(null)

export function PriceFeedProvider({ children }: { children: ReactNode }) {
  const { state, actions } = useApp()
  const [suppliers, setSuppliers] = useState<SupplierStatus[]>([])
  const [status, setStatus] = useState<PriceFeedValue['status']>('idle')
  const [statusMessage, setStatusMessage] = useState('')
  const [events, setEvents] = useState<FeedEvent[]>([])
  const [lastEventAt, setLastEventAt] = useState<number | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [enabled, setEnabledState] = useState<boolean>(() => {
    try {
      return localStorage.getItem(ENABLED_KEY) !== 'off'
    } catch {
      return true
    }
  })

  const supplierId = state.settings.defaultSupplierId
  const supplier = suppliers.find((s) => s.id === supplierId) ?? null

  // Items are the watchlist: anything linked to a supplier SKU gets tracked.
  const linkedItems = useMemo(
    () => state.items.filter((item) => item.supplier?.supplierId === supplierId && item.supplier.sku),
    [state.items, supplierId],
  )
  const watchedSkus = useMemo(
    () => Array.from(new Set(linkedItems.map((item) => item.supplier!.sku))).sort(),
    [linkedItems],
  )
  const watchKey = watchedSkus.join(',')

  // Read latest items inside the SSE callback without re-opening the stream.
  const itemsRef = useRef(linkedItems)
  itemsRef.current = linkedItems
  const applyRef = useRef(actions.applySupplierCost)
  applyRef.current = actions.applySupplierCost

  const refreshSuppliers = useCallback(async () => {
    try {
      const result = await listSuppliers()
      setSuppliers(result.suppliers)
    } catch (err) {
      setStatus('error')
      setStatusMessage(
        err instanceof SupplierApiError ? err.message : 'Supplier service unavailable.',
      )
    }
  }, [])

  useEffect(() => {
    void refreshSuppliers()
  }, [refreshSuppliers])

  const setEnabled = useCallback((next: boolean) => {
    setEnabledState(next)
    try {
      localStorage.setItem(ENABLED_KEY, next ? 'on' : 'off')
    } catch {
      // Non-fatal: the toggle just won't survive a reload.
    }
  }, [])

  const recordChanges = useCallback((changes: PriceChange[], at: number) => {
    const items = itemsRef.current
    const enriched: FeedEvent[] = changes.map((change) => {
      const item = items.find((i) => i.supplier?.sku === change.sku) ?? null
      return {
        ...change,
        at,
        itemId: item?.id ?? null,
        itemName: item?.name ?? null,
        unitPrice: item?.unitPrice ?? null,
      }
    })
    setEvents((current) => [...enriched, ...current].slice(0, 200))
    setLastEventAt(at)
  }, [])

  useEffect(() => {
    if (!enabled) {
      setStatus('off')
      setStatusMessage('Live price feed paused.')
      return
    }
    if (!watchKey) {
      setStatus('idle')
      setStatusMessage('No items are linked to a supplier SKU yet.')
      return
    }

    setStatus('connecting')
    setStatusMessage('Connecting to the price feed…')
    const skus = watchKey.split(',')

    const stop = watchPrices(supplierId, skus, {
      onOpen: (info) => {
        setStatus('live')
        setStatusMessage(
          `${info.mode === 'live' ? 'Live' : 'Demo'} feed · polling every ${info.intervalSeconds}s`,
        )
      },
      onPrices: ({ fetchedAt, changes }) => {
        setStatus('live')
        recordChanges(changes, fetchedAt)
        for (const change of changes) {
          const item = itemsRef.current.find((i) => i.supplier?.sku === change.sku)
          if (!item) continue
          applyRef.current(item.id, {
            cost: change.cost,
            currency: item.supplier?.currency ?? 'CAD',
            qtyAvailable: change.qty,
          })
        }
      },
      onHeartbeat: ({ fetchedAt }) => {
        setStatus('live')
        setLastEventAt(fetchedAt)
      },
      onError: (message) => {
        setStatus('error')
        setStatusMessage(message)
      },
    })

    return stop
  }, [enabled, watchKey, supplierId, recordChanges])

  const syncNow = useCallback(async () => {
    const items = itemsRef.current
    const skus = Array.from(new Set(items.map((i) => i.supplier!.sku)))
    if (!skus.length) return { updated: 0, unchanged: 0, missing: [] }

    setSyncing(true)
    try {
      const result = await quoteSkus(supplierId, skus)
      let updated = 0
      let unchanged = 0
      const changes: PriceChange[] = []
      for (const quote of result.quotes) {
        const matches = items.filter((i) => i.supplier?.sku === quote.sku)
        for (const item of matches) {
          const moved = Math.abs((item.supplier?.cost ?? 0) - quote.cost) >= 0.005
          applyRef.current(item.id, {
            cost: quote.cost,
            currency: result.currency,
            qtyAvailable: quote.qty,
          })
          if (moved) {
            updated += 1
            changes.push({
              sku: quote.sku,
              previousCost: item.supplier?.cost ?? null,
              cost: quote.cost,
              salePrice: quote.salePrice,
              qty: quote.qty,
              brand: quote.brand,
              styleName: quote.styleName,
              color: quote.color,
              size: quote.size,
            })
          } else {
            unchanged += 1
          }
        }
      }
      if (changes.length) recordChanges(changes, result.fetchedAt)
      else setLastEventAt(result.fetchedAt)
      return { updated, unchanged, missing: result.missing }
    } finally {
      setSyncing(false)
    }
  }, [supplierId, recordChanges])

  const value = useMemo<PriceFeedValue>(
    () => ({
      suppliers,
      supplier,
      status,
      statusMessage,
      enabled,
      setEnabled,
      watchedSkus,
      lastEventAt,
      events,
      clearEvents: () => setEvents([]),
      syncNow,
      syncing,
      refreshSuppliers,
    }),
    [
      suppliers,
      supplier,
      status,
      statusMessage,
      enabled,
      setEnabled,
      watchedSkus,
      lastEventAt,
      events,
      syncNow,
      syncing,
      refreshSuppliers,
    ],
  )

  return <PriceFeedContext.Provider value={value}>{children}</PriceFeedContext.Provider>
}

export function usePriceFeed(): PriceFeedValue {
  const ctx = useContext(PriceFeedContext)
  if (!ctx) throw new Error('usePriceFeed must be used inside <PriceFeedProvider>')
  return ctx
}
