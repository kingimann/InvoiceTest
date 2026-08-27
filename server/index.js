import 'dotenv/config'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import cors from 'cors'
import express from 'express'
import { createSupplierRegistry } from './suppliers/index.js'
import { demoRobotsTxt, demoShopRouter } from './demo-shop.js'
import { buildComparison } from '../shared/compare.js'
import { loadSources } from './scrape/sources.js'
import { createWebSources } from './scrape/websource.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const app = express()
const port = Number(process.env.API_PORT ?? 8787)
const suppliers = createSupplierRegistry(process.env)
const { sources: sourceConfigs, problems: sourceProblems } = loadSources(undefined, {
  API_PORT: port,
})
const { sources: webSources, fetcher } = createWebSources(sourceConfigs)

app.use(cors())
app.use(express.json({ limit: '1mb' }))

const asyncRoute = (handler) => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch(next)

function requireSupplier(req) {
  const adapter = suppliers.get(req.params.id)
  if (!adapter) {
    const err = new Error(`Unknown supplier "${req.params.id}"`)
    err.status = 404
    throw err
  }
  return adapter
}

const splitList = (value) =>
  String(value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

// The bundled demo storefronts, plus the robots.txt they declare.
app.use('/demo-shop', demoShopRouter())
app.get('/robots.txt', (_req, res) => {
  res.type('text/plain').send(demoRobotsTxt())
})

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, uptimeSeconds: Math.round(process.uptime()) })
})

app.get('/api/suppliers', (_req, res) => {
  res.json({ suppliers: suppliers.list() })
})

/** Style-level search: "gildan 5000", "hoodie", a part number. */
app.get(
  '/api/suppliers/:id/styles',
  asyncRoute(async (req, res) => {
    const adapter = requireSupplier(req)
    const result = await adapter.searchStyles(req.query.q ?? '')
    res.json({
      supplier: adapter.id,
      currency: adapter.currency,
      mode: adapter.live ? 'live' : 'demo',
      ...result,
    })
  }),
)

/** Variant-level pricing and inventory, by style or by explicit SKU list. */
app.get(
  '/api/suppliers/:id/products',
  asyncRoute(async (req, res) => {
    const adapter = requireSupplier(req)
    const skus = splitList(req.query.skus)
    if (!skus.length && !req.query.style) {
      res.status(400).json({ error: 'Pass either ?style= or ?skus=' })
      return
    }
    const result = await adapter.fetchProducts({
      styleId: req.query.style,
      skus,
      force: req.query.force === '1',
    })
    res.json({
      supplier: adapter.id,
      currency: adapter.currency,
      mode: adapter.live ? 'live' : 'demo',
      ...result,
    })
  }),
)

/**
 * Quote a basket of SKUs in one shot — this is what "sync costs" in the app
 * calls, and it always bypasses the cache so a sync means a real price.
 */
app.post(
  '/api/suppliers/:id/quote',
  asyncRoute(async (req, res) => {
    const adapter = requireSupplier(req)
    const skus = Array.isArray(req.body?.skus) ? req.body.skus.filter(Boolean) : []
    if (!skus.length) {
      res.status(400).json({ error: 'Body must be { "skus": ["..."] }' })
      return
    }
    if (skus.length > 200) {
      res.status(400).json({ error: 'Quote at most 200 SKUs per request' })
      return
    }
    const { products, fetchedAt } = await adapter.fetchProducts({ skus, force: true })
    res.json({
      supplier: adapter.id,
      currency: adapter.currency,
      mode: adapter.live ? 'live' : 'demo',
      fetchedAt,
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
        (sku) => !products.some((p) => p.sku.toUpperCase() === String(sku).toUpperCase()),
      ),
    })
  }),
)

/**
 * Server-sent price feed. The client subscribes with the SKUs it cares about
 * and the server re-polls the supplier on an interval, pushing a frame only
 * when something actually moved. Cheap for the supplier, live for the user.
 */
app.get(
  '/api/suppliers/:id/watch',
  asyncRoute(async (req, res) => {
    const adapter = requireSupplier(req)
    const skus = splitList(req.query.skus).slice(0, 100)
    if (!skus.length) {
      res.status(400).json({ error: 'Pass ?skus=SKU1,SKU2' })
      return
    }
    const intervalMs = Math.max(15, Number(process.env.SUPPLIER_WATCH_INTERVAL ?? 60)) * 1000

    res.set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    res.flushHeaders?.()

    const send = (event, data) => {
      res.write(`event: ${event}\n`)
      res.write(`data: ${JSON.stringify(data)}\n\n`)
    }

    const lastCost = new Map()
    let closed = false

    const poll = async () => {
      if (closed) return
      try {
        const { products, fetchedAt } = await adapter.fetchProducts({ skus, force: true })
        const changes = []
        for (const p of products) {
          const previous = lastCost.get(p.sku)
          if (previous == null || Math.abs(previous - p.cost) >= 0.005) {
            changes.push({
              sku: p.sku,
              previousCost: previous ?? null,
              cost: p.cost,
              salePrice: p.salePrice,
              qty: p.qty,
              brand: p.brand,
              styleName: p.styleName,
              color: p.color,
              size: p.size,
            })
            lastCost.set(p.sku, p.cost)
          }
        }
        if (changes.length) send('prices', { fetchedAt, currency: adapter.currency, changes })
        else send('heartbeat', { fetchedAt, watching: skus.length })
      } catch (err) {
        send('error', { message: err.message })
      }
    }

    // Named `ready` rather than `open` so it doesn't collide with EventSource's
    // own native open event on the client.
    send('ready', {
      supplier: adapter.id,
      mode: adapter.live ? 'live' : 'demo',
      currency: adapter.currency,
      intervalSeconds: intervalMs / 1000,
      watching: skus,
    })
    await poll()
    const timer = setInterval(poll, intervalMs)

    req.on('close', () => {
      closed = true
      clearInterval(timer)
      res.end()
    })
  }),
)

/** Which websites are configured for comparison, and how they're read. */
app.get('/api/sources', (_req, res) => {
  res.json({
    sources: webSources.map((source) => source.status()),
    problems: sourceProblems,
    crawler: fetcher.status(),
  })
})

/**
 * Fan a search out across every configured website plus any credentialed
 * supplier adapter, then fold the results into comparable groups.
 *
 * Sites are queried concurrently, but the fetcher still serialises per host, so
 * no single site sees more than one request at a time.
 */
app.get(
  '/api/compare',
  asyncRoute(async (req, res) => {
    const query = String(req.query.q ?? '').trim()
    if (!query) {
      res.status(400).json({ error: 'Pass ?q= to compare' })
      return
    }
    const force = req.query.force === '1'
    const only = splitList(req.query.sources)

    const chosen = only.length
      ? webSources.filter((source) => only.includes(source.id))
      : webSources.filter((source) => source.config.enabled)

    const notes = []
    const rows = []

    const scraped = await Promise.allSettled(
      chosen.map(async (source) => ({ source, result: await source.search(query, { force }) })),
    )
    for (const [index, outcome] of scraped.entries()) {
      const source = chosen[index]
      if (outcome.status === 'fulfilled') {
        rows.push(...outcome.value.result.rows)
        for (const note of outcome.value.result.notes ?? []) {
          notes.push({ source: source.id, level: 'info', message: note })
        }
        if (!outcome.value.result.rows.length) {
          notes.push({
            source: source.id,
            level: 'warn',
            message: `${source.config.name} returned no priced products for "${query}".`,
          })
        }
      } else {
        notes.push({
          source: source.id,
          level: 'error',
          message: outcome.reason?.message ?? 'Lookup failed.',
        })
      }
    }

    // A credentialed supplier contributes your actual cost — the number the
    // public prices are worth comparing against.
    if (req.query.includeSupplier !== '0') {
      for (const adapter of suppliers.all()) {
        try {
          const { styles } = await adapter.searchStyles(query)
          const style = styles[0]
          if (!style) continue
          const { products } = await adapter.fetchProducts({
            styleId: style.styleId ?? style.styleName,
          })
          for (const product of products) {
            rows.push({
              sourceId: adapter.id,
              sourceName: `${adapter.name}${adapter.live ? '' : ' (demo)'}`,
              sku: product.sku,
              brand: product.brand,
              styleName: product.styleName,
              title: product.title,
              color: product.color,
              size: product.size,
              price: product.cost,
              currency: adapter.currency,
              priceKind: 'account',
              inStock: product.qty > 0,
              url: '',
              image: product.image,
              fetchedAt: Date.now(),
            })
          }
        } catch (err) {
          notes.push({ source: adapter.id, level: 'error', message: err.message })
        }
      }
    }

    res.json({
      query,
      groups: buildComparison(rows),
      offerCount: rows.length,
      sourcesQueried: chosen.map((source) => source.status()),
      notes,
      crawler: fetcher.status(),
    })
  }),
)

// Serve the built SPA when it exists, so `npm run build && npm start` is a
// single self-contained deployment.
const distDir = path.join(__dirname, '..', 'dist')
app.use(express.static(distDir, { index: false }))
app.get(/^(?!\/api\/).*/, (_req, res, next) => {
  res.sendFile(path.join(distDir, 'index.html'), (err) => {
    if (err) next()
  })
})

app.use((err, _req, res, _next) => {
  const status = err.status ?? 500
  if (status >= 500) console.error('[api]', err)
  res.status(status).json({ error: err.message ?? 'Unexpected server error' })
})

app.listen(port, () => {
  const modes = suppliers
    .list()
    .map((s) => `${s.name}: ${s.mode}`)
    .join(', ')
  console.log(`[api] listening on http://localhost:${port}  (${modes})`)
  console.log(
    `[api] ${webSources.length} comparison source(s): ${
      webSources.map((s) => s.id).join(', ') || 'none configured'
    }`,
  )
  for (const problem of sourceProblems) console.warn(`[api] source config problem — ${problem}`)
})
