import { TtlCache } from '../cache.js'
import { RequestBudget } from '../rate-limit.js'
import { demoProducts, demoStyles } from '../../shared/demo-catalog.js'

const API_BASE = 'https://api.ssactivewear.com/v2'

/**
 * S&S Activewear adapter.
 *
 * Auth is HTTP Basic with the account number as the username and the API key as
 * the password (ssactivewear.com/myaccount issues the key). The same host backs
 * en-ca.ssactivewear.com; `region` only decides how we label currency and which
 * demo warehouses we show.
 *
 * Without credentials the adapter serves the bundled demo catalogue so the rest
 * of the app is usable, and reports `live: false` so the UI can say so plainly.
 */
export function createSSActivewearAdapter(env = process.env) {
  const account = (env.SS_ACCOUNT_NUMBER ?? '').trim()
  const apiKey = (env.SS_API_KEY ?? '').trim()
  const region = (env.SS_REGION ?? 'CA').trim().toUpperCase() === 'US' ? 'US' : 'CA'
  const live = Boolean(account && apiKey)

  const cache = new TtlCache({ ttlSeconds: Number(env.SUPPLIER_CACHE_TTL ?? 120) })
  const budget = new RequestBudget({ perMinute: 55 })
  const authHeader = live
    ? `Basic ${Buffer.from(`${account}:${apiKey}`).toString('base64')}`
    : null

  async function call(path, params = {}) {
    const url = new URL(`${API_BASE}${path}`)
    for (const [key, value] of Object.entries(params)) {
      if (value != null && value !== '') url.searchParams.set(key, String(value))
    }
    url.searchParams.set('mediatype', 'json')

    await budget.take()
    const res = await fetch(url, {
      headers: { Authorization: authHeader, Accept: 'application/json' },
      signal: AbortSignal.timeout(20_000),
    })
    budget.observeResponse(res)

    if (res.status === 401 || res.status === 403) {
      throw supplierError(401, 'S&S rejected the credentials. Check SS_ACCOUNT_NUMBER and SS_API_KEY.')
    }
    if (res.status === 429) {
      throw supplierError(429, 'S&S rate limit hit (60 requests/minute). Try again shortly.')
    }
    if (!res.ok) {
      throw supplierError(res.status, `S&S returned ${res.status} ${res.statusText}`)
    }
    const body = await res.json()
    // Error payloads come back as an object rather than the usual array.
    if (!Array.isArray(body) && body?.error) {
      throw supplierError(502, String(body.error))
    }
    return Array.isArray(body) ? body : [body]
  }

  function supplierError(status, message) {
    const err = new Error(message)
    err.status = status
    err.supplier = 'ssactivewear'
    return err
  }

  const num = (value) => {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }

  function mapStyle(raw) {
    return {
      styleId: raw.styleID ?? raw.styleId ?? null,
      partNumber: raw.partNumber ?? null,
      brand: raw.brandName ?? '',
      styleName: raw.styleName ?? '',
      title: raw.title ?? '',
      description: stripHtml(raw.description ?? ''),
      category: raw.baseCategory ?? '',
      image: absoluteImage(raw.styleImage),
      brandImage: absoluteImage(raw.brandImage),
      sustainable: Boolean(raw.sustainableStyle),
    }
  }

  function mapProduct(raw) {
    const warehouses = Array.isArray(raw.warehouses)
      ? raw.warehouses.map((w) => ({
          code: w.warehouseAbbr ?? '',
          qty: num(w.qty) ?? 0,
          closeout: Boolean(w.closeout),
          expectedInventory: num(w.expectedInventory) ?? 0,
        }))
      : []

    // `customerPrice` is the account's own negotiated price and is what we treat
    // as cost; `piecePrice` is the published one-off price. Sale price wins when
    // one is active.
    const sale = num(raw.salePrice)
    const customer = num(raw.customerPrice)
    const piece = num(raw.piecePrice)
    const cost = sale && sale > 0 ? sale : (customer ?? piece ?? 0)

    return {
      sku: raw.sku ?? '',
      gtin: raw.gtin ?? '',
      styleId: raw.styleID ?? raw.styleId ?? null,
      partNumber: raw.partNumber ?? null,
      brand: raw.brandName ?? '',
      styleName: raw.styleName ?? '',
      title: raw.styleName ?? '',
      color: raw.colorName ?? '',
      colorCode: raw.colorCode ?? '',
      size: raw.sizeName ?? '',
      sizeCode: raw.sizeCode ?? '',
      cost,
      piecePrice: piece,
      dozenPrice: num(raw.dozenPrice),
      casePrice: num(raw.casePrice),
      salePrice: sale && sale > 0 ? sale : null,
      saleEndsAt: raw.saleExpiration ?? null,
      mapPrice: num(raw.mapPrice),
      retailPrice: num(raw.retailPrice),
      caseQty: num(raw.caseQty),
      unitWeight: num(raw.unitWeight),
      qty: num(raw.qty) ?? warehouses.reduce((sum, w) => sum + w.qty, 0),
      warehouses,
      image: absoluteImage(raw.colorFrontImage ?? raw.colorSwatchImage),
    }
  }

  async function searchStyles(query) {
    const key = `styles:${(query ?? '').toLowerCase()}`
    const hit = cache.get(key)
    if (hit.state === 'fresh') return { styles: hit.value, cache: hit.state, fetchedAt: hit.storedAt }

    if (!live) {
      const styles = demoStyles(query)
      cache.set(key, styles)
      return { styles, cache: 'miss', fetchedAt: Date.now() }
    }

    try {
      const raw = await call('/styles/', { search: query })
      const styles = raw.map(mapStyle)
      cache.set(key, styles)
      return { styles, cache: 'miss', fetchedAt: Date.now() }
    } catch (err) {
      // A stale answer beats no answer when the supplier is having a moment.
      if (hit.state === 'stale') {
        return { styles: hit.value, cache: 'stale', fetchedAt: hit.storedAt, warning: err.message }
      }
      throw err
    }
  }

  async function fetchProducts({ styleId, skus, force = false }) {
    const key = skus?.length
      ? `skus:${[...skus].map((s) => s.toUpperCase()).sort().join(',')}`
      : `style:${styleId}`
    if (!force) {
      const hit = cache.get(key)
      if (hit.state === 'fresh') {
        return { products: hit.value, cache: hit.state, fetchedAt: hit.storedAt }
      }
    }

    if (!live) {
      const products = demoProducts({ styleId, skus, region })
      cache.set(key, products)
      return { products, cache: force ? 'bypass' : 'miss', fetchedAt: Date.now() }
    }

    const raw = skus?.length
      ? await call(`/products/${skus.join(',')}`)
      : await call('/products/', { style: styleId })
    const products = raw.map(mapProduct).filter((p) => p.sku)
    cache.set(key, products)
    return { products, cache: force ? 'bypass' : 'miss', fetchedAt: Date.now() }
  }

  return {
    id: 'ssactivewear',
    name: 'S&S Activewear',
    website: region === 'CA' ? 'https://en-ca.ssactivewear.com' : 'https://www.ssactivewear.com',
    currency: region === 'CA' ? 'CAD' : 'USD',
    region,
    live,
    searchStyles,
    fetchProducts,
    status() {
      return {
        id: 'ssactivewear',
        name: 'S&S Activewear',
        live,
        region,
        currency: region === 'CA' ? 'CAD' : 'USD',
        mode: live ? 'live' : 'demo',
        cachedEntries: cache.size,
        rateLimit: budget.snapshot(),
      }
    },
  }
}

function stripHtml(html) {
  return String(html)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
}

function absoluteImage(path) {
  if (!path) return null
  if (/^https?:\/\//i.test(path)) return path
  return `https://cdn.ssactivewear.com/${String(path).replace(/^\/+/, '')}`
}
