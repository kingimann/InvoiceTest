import type {
  ComparisonGroup,
  ComparisonNote,
  CrawlerStatus,
  PriceChange,
  SourceStatus,
  SupplierProduct,
  SupplierStatus,
  SupplierStyle,
} from './types'

/**
 * Client for the supplier proxy. Credentials never reach the browser — the
 * Node server holds them, caches responses and enforces the supplier's rate
 * limit, and this module just speaks to it.
 */

const BASE = '/api'

export class SupplierApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'SupplierApiError'
    this.status = status
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${BASE}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    })
  } catch {
    throw new SupplierApiError(
      'Could not reach the supplier service. Is it running (npm run dev:server)?',
      0,
    )
  }
  const text = await res.text()
  const body = text ? (JSON.parse(text) as unknown) : {}
  if (!res.ok) {
    const message =
      typeof body === 'object' && body && 'error' in body
        ? String((body as { error: unknown }).error)
        : `Request failed (${res.status})`
    throw new SupplierApiError(message, res.status)
  }
  return body as T
}

export interface StyleSearchResult {
  supplier: string
  currency: string
  mode: 'live' | 'demo'
  styles: SupplierStyle[]
  cache: 'fresh' | 'stale' | 'miss' | 'bypass'
  fetchedAt: number
  warning?: string
}

export interface ProductResult {
  supplier: string
  currency: string
  mode: 'live' | 'demo'
  products: SupplierProduct[]
  cache: 'fresh' | 'stale' | 'miss' | 'bypass'
  fetchedAt: number
}

export interface QuoteResult {
  supplier: string
  currency: string
  mode: 'live' | 'demo'
  fetchedAt: number
  quotes: Array<Pick<
    SupplierProduct,
    'sku' | 'cost' | 'piecePrice' | 'casePrice' | 'salePrice' | 'saleEndsAt' | 'qty' | 'warehouses' | 'brand' | 'styleName' | 'color' | 'size'
  >>
  missing: string[]
}

export const listSuppliers = (): Promise<{ suppliers: SupplierStatus[] }> =>
  request('/suppliers')

export const searchStyles = (supplierId: string, query: string): Promise<StyleSearchResult> =>
  request(`/suppliers/${supplierId}/styles?q=${encodeURIComponent(query)}`)

export const fetchStyleProducts = (
  supplierId: string,
  styleId: string | number,
  force = false,
): Promise<ProductResult> =>
  request(
    `/suppliers/${supplierId}/products?style=${encodeURIComponent(String(styleId))}${force ? '&force=1' : ''}`,
  )

export const fetchProductsBySku = (
  supplierId: string,
  skus: string[],
  force = false,
): Promise<ProductResult> =>
  request(
    `/suppliers/${supplierId}/products?skus=${encodeURIComponent(skus.join(','))}${force ? '&force=1' : ''}`,
  )

export const quoteSkus = (supplierId: string, skus: string[]): Promise<QuoteResult> =>
  request(`/suppliers/${supplierId}/quote`, {
    method: 'POST',
    body: JSON.stringify({ skus }),
  })

export interface SourceListResult {
  sources: SourceStatus[]
  problems: string[]
  crawler: CrawlerStatus
}

export interface CompareResult {
  query: string
  groups: ComparisonGroup[]
  offerCount: number
  sourcesQueried: SourceStatus[]
  notes: ComparisonNote[]
  crawler: CrawlerStatus
}

export const listSources = (): Promise<SourceListResult> => request('/sources')

export const comparePrices = (query: string, force = false): Promise<CompareResult> =>
  request(`/compare?q=${encodeURIComponent(query)}${force ? '&force=1' : ''}`)

export interface PriceStreamHandlers {
  onOpen?: (info: { mode: string; currency: string; intervalSeconds: number }) => void
  onPrices?: (payload: { fetchedAt: number; currency: string; changes: PriceChange[] }) => void
  onHeartbeat?: (payload: { fetchedAt: number; watching: number }) => void
  onError?: (message: string) => void
}

/**
 * Subscribe to the server-sent price feed for a set of SKUs. Returns an
 * unsubscribe function; the server pushes only when a cost actually moves.
 */
export function watchPrices(
  supplierId: string,
  skus: string[],
  handlers: PriceStreamHandlers,
): () => void {
  if (!skus.length) return () => {}
  const source = new EventSource(
    `${BASE}/suppliers/${supplierId}/watch?skus=${encodeURIComponent(skus.join(','))}`,
  )
  const parse = <T,>(event: Event): T | null => {
    const data = (event as MessageEvent).data
    if (typeof data !== 'string' || !data) return null
    try {
      return JSON.parse(data) as T
    } catch {
      return null
    }
  }

  source.addEventListener('ready', (event) => {
    const payload = parse<{ mode: string; currency: string; intervalSeconds: number }>(event)
    if (payload) handlers.onOpen?.(payload)
  })
  source.addEventListener('prices', (event) => {
    const payload = parse<{ fetchedAt: number; currency: string; changes: PriceChange[] }>(event)
    if (payload) handlers.onPrices?.(payload)
  })
  source.addEventListener('heartbeat', (event) => {
    const payload = parse<{ fetchedAt: number; watching: number }>(event)
    if (payload) handlers.onHeartbeat?.(payload)
  })
  // Fires both for supplier-side errors we send as data and for the browser's
  // own transport errors, which carry no payload at all.
  source.addEventListener('error', (event) => {
    const payload = parse<{ message: string }>(event)
    handlers.onError?.(payload?.message ?? 'Price feed disconnected — retrying.')
  })

  return () => source.close()
}
