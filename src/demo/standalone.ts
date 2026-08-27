import { demoProducts, demoStyles } from '../../shared/demo-catalog.js'
import { buildComparison } from '../../shared/compare.js'
import { SHOP_A, SHOP_B, storefrontRows } from '../../shared/demo-storefronts.js'

/**
 * The hosted demo build.
 *
 * There is no Node process behind a static page, so this stands in for the
 * supplier proxy: it answers the same routes with the same shapes, using the
 * same demo catalogue and the same comparison matcher the server uses. What it
 * deliberately does not do is scrape anything — a browser page can't reach
 * other origins, and simulating a crawl would teach you nothing true about how
 * the real one behaves.
 *
 * Everything above this layer — every page, every calculation, the whole
 * accounting engine — is the identical code that runs against the real server.
 */

const CURRENCY = 'CAD'
const SUPPLIER_ID = 'ssactivewear'
const WATCH_INTERVAL_SECONDS = 20

interface DemoProduct {
  sku: string
  cost: number
  qty: number
  brand: string
  styleName: string
  color: string
  size: string
  [key: string]: unknown
}

const productsForSkus = (skus: string[]): DemoProduct[] =>
  demoProducts({ skus, region: 'CA' }) as DemoProduct[]

const supplierStatus = () => ({
  id: SUPPLIER_ID,
  name: 'S&S Activewear',
  live: false,
  region: 'CA',
  currency: CURRENCY,
  mode: 'demo' as const,
  cachedEntries: 0,
  rateLimit: {
    perMinute: 55,
    usedLastMinute: 0,
    remainingLocal: 55,
    remainingReportedBySupplier: null,
  },
})

const sourceStatuses = () =>
  [SHOP_A, SHOP_B].map((shop) => ({
    id: shop.id,
    name: shop.name,
    origin: 'https://demo.local',
    currency: CURRENCY,
    strategy: shop.id === SHOP_A.id ? ('shopify' as const) : ('pages' as const),
    enabled: true,
    mode: 'scrape' as const,
    priceKind: 'list' as const,
    file: `${shop.id}.json`,
  }))

const crawlerStatus = () => ({
  userAgent: 'LedgerlineBot/0.1 (hosted demo — no outbound requests)',
  cachedPages: 0,
  hostsSeen: 2,
  blockedHosts: [] as Array<{ host: string; reason: string }>,
})

/** Account-level rows: your real cost, as the S&S adapter would report it. */
function accountRows(query: string) {
  const styles = demoStyles(query) as Array<{ styleId: number; title: string }>
  const style = styles[0]
  if (!style) return []
  return (demoProducts({ styleId: style.styleId }) as DemoProduct[]).map((product) => ({
    sourceId: SUPPLIER_ID,
    sourceName: 'S&S Activewear (demo)',
    sku: product.sku,
    brand: product.brand,
    styleName: product.styleName,
    title: style.title,
    color: product.color,
    size: product.size,
    price: product.cost,
    currency: CURRENCY,
    priceKind: 'account' as const,
    inStock: product.qty > 0,
    url: '',
    image: null,
    fetchedAt: Date.now(),
  }))
}

function route(url: URL, method: string, body: unknown): unknown {
  const path = url.pathname
  const q = url.searchParams

  if (path === '/api/health') return { ok: true, uptimeSeconds: 0, mode: 'standalone-demo' }

  if (path === '/api/suppliers') return { suppliers: [supplierStatus()] }

  if (path === `/api/suppliers/${SUPPLIER_ID}/styles`) {
    return {
      supplier: SUPPLIER_ID,
      currency: CURRENCY,
      mode: 'demo',
      styles: demoStyles(q.get('q') ?? ''),
      cache: 'miss',
      fetchedAt: Date.now(),
    }
  }

  if (path === `/api/suppliers/${SUPPLIER_ID}/products`) {
    const skus = (q.get('skus') ?? '').split(',').map((s) => s.trim()).filter(Boolean)
    const products = skus.length
      ? productsForSkus(skus)
      : demoProducts({ styleId: q.get('style'), region: 'CA' })
    return {
      supplier: SUPPLIER_ID,
      currency: CURRENCY,
      mode: 'demo',
      products,
      cache: 'miss',
      fetchedAt: Date.now(),
    }
  }

  if (path === `/api/suppliers/${SUPPLIER_ID}/quote` && method === 'POST') {
    const skus = Array.isArray((body as { skus?: string[] })?.skus)
      ? (body as { skus: string[] }).skus
      : []
    const products = productsForSkus(skus)
    return {
      supplier: SUPPLIER_ID,
      currency: CURRENCY,
      mode: 'demo',
      fetchedAt: Date.now(),
      quotes: products.map((p) => ({
        sku: p.sku,
        cost: p.cost,
        piecePrice: p.piecePrice,
        casePrice: p.casePrice,
        salePrice: p.salePrice,
        saleEndsAt: p.saleEndsAt,
        qty: p.qty,
        warehouses: p.warehouses,
        brand: p.brand,
        styleName: p.styleName,
        color: p.color,
        size: p.size,
      })),
      missing: skus.filter(
        (sku) => !products.some((p) => p.sku.toUpperCase() === sku.toUpperCase()),
      ),
    }
  }

  if (path === '/api/sources') {
    return { sources: sourceStatuses(), problems: [], crawler: crawlerStatus() }
  }

  if (path === '/api/compare') {
    const query = (q.get('q') ?? '').trim()
    const rows = [
      ...storefrontRows(SHOP_A, query),
      ...storefrontRows(SHOP_B, query),
      ...accountRows(query),
    ]
    const notes = rows.length
      ? []
      : [
          {
            source: 'demo',
            level: 'warn' as const,
            message: `Neither demo storefront carries anything matching “${query}”. Try “gildan”, “3001C”, “SS4500” or “polo”.`,
          },
        ]
    return {
      query,
      groups: buildComparison(rows),
      offerCount: rows.length,
      sourcesQueried: sourceStatuses(),
      notes,
      crawler: crawlerStatus(),
    }
  }

  return null
}

class DemoEventSource implements EventTarget {
  private listeners = new Map<string, Set<EventListener>>()
  private timer: ReturnType<typeof setInterval> | null = null
  private lastCost = new Map<string, number>()
  private skus: string[]
  readonly url: string
  readyState = 0

  constructor(url: string) {
    this.url = url
    this.skus = (new URL(url, location.origin).searchParams.get('skus') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)

    // Let the caller attach handlers before anything fires.
    setTimeout(() => {
      this.readyState = 1
      this.emit('ready', {
        supplier: SUPPLIER_ID,
        mode: 'demo',
        currency: CURRENCY,
        intervalSeconds: WATCH_INTERVAL_SECONDS,
        watching: this.skus,
      })
      this.poll()
      this.timer = setInterval(() => this.poll(), WATCH_INTERVAL_SECONDS * 1000)
    }, 40)
  }

  private poll() {
    const products = productsForSkus(this.skus)
    const changes = []
    for (const product of products) {
      const previous = this.lastCost.get(product.sku)
      if (previous == null || Math.abs(previous - product.cost) >= 0.005) {
        changes.push({
          sku: product.sku,
          previousCost: previous ?? null,
          cost: product.cost,
          salePrice: product.salePrice ?? null,
          qty: product.qty,
          brand: product.brand,
          styleName: product.styleName,
          color: product.color,
          size: product.size,
        })
        this.lastCost.set(product.sku, product.cost)
      }
    }
    if (changes.length) this.emit('prices', { fetchedAt: Date.now(), currency: CURRENCY, changes })
    else this.emit('heartbeat', { fetchedAt: Date.now(), watching: this.skus.length })
  }

  private emit(type: string, data: unknown) {
    const event = new MessageEvent(type, { data: JSON.stringify(data) })
    for (const listener of this.listeners.get(type) ?? []) listener(event)
  }

  addEventListener(type: string, listener: EventListener | null) {
    if (!listener) return
    const set = this.listeners.get(type) ?? new Set<EventListener>()
    set.add(listener)
    this.listeners.set(type, set)
  }

  removeEventListener(type: string, listener: EventListener | null) {
    if (listener) this.listeners.get(type)?.delete(listener)
  }

  dispatchEvent(): boolean {
    return true
  }

  close() {
    this.readyState = 2
    if (this.timer) clearInterval(this.timer)
    this.listeners.clear()
  }
}

/** Swap the network for the in-page stand-in. Called once, before React mounts. */
export function installStandaloneDemo() {
  const realFetch = window.fetch.bind(window)

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const url = new URL(href, location.origin)
    if (!url.pathname.startsWith('/api/')) return realFetch(input as RequestInfo, init)

    const method = (init?.method ?? 'GET').toUpperCase()
    let body: unknown = null
    if (typeof init?.body === 'string') {
      try {
        body = JSON.parse(init.body)
      } catch {
        body = null
      }
    }

    // A touch of latency, so loading states are visible rather than skipped.
    await new Promise((resolve) => setTimeout(resolve, 180))

    const payload = route(url, method, body)
    if (payload == null) {
      return new Response(JSON.stringify({ error: `No demo handler for ${url.pathname}` }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  window.EventSource = DemoEventSource as unknown as typeof EventSource
}
