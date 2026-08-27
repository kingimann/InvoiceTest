#!/usr/bin/env node
import { spawn } from 'node:child_process'
import path from 'node:path'

/**
 * End-to-end check of the supplier proxy: boots the server on a spare port,
 * exercises every route, and reports what worked. Run it after cloning to prove
 * the environment is sound before blaming the app.
 *
 *   npm run smoke
 */

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.SMOKE_PORT ?? 8899)
const base = `http://localhost:${PORT}`

let passed = 0
let failed = 0

const check = async (name, fn) => {
  try {
    const detail = await fn()
    passed += 1
    console.log(`  ✓ ${name}${detail ? ` — ${detail}` : ''}`)
  } catch (err) {
    failed += 1
    console.log(`  ✗ ${name} — ${err.message}`)
  }
}

const assert = (condition, message) => {
  if (!condition) throw new Error(message)
}

const getJson = async (route, init) => {
  const res = await fetch(`${base}${route}`, init)
  const body = await res.json().catch(() => ({}))
  assert(res.ok, `HTTP ${res.status} from ${route}: ${body.error ?? ''}`)
  return body
}

const server = spawn(process.execPath, ['server/index.js'], {
  cwd: root,
  env: { ...process.env, API_PORT: String(PORT) },
  stdio: ['ignore', 'pipe', 'pipe'],
})
const serverLog = []
server.stdout.on('data', (chunk) => serverLog.push(String(chunk)))
server.stderr.on('data', (chunk) => serverLog.push(String(chunk)))

const waitForBoot = async () => {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const res = await fetch(`${base}/api/health`)
      if (res.ok) return
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error(`server never came up on ${PORT}\n${serverLog.join('')}`)
}

console.log(`\nLedgerline smoke test — starting server on ${PORT}\n`)

try {
  await waitForBoot()

  console.log('Supplier proxy')
  await check('health', async () => {
    const body = await getJson('/api/health')
    assert(body.ok === true, 'not ok')
  })

  let supplierId = 'ssactivewear'
  await check('supplier registry', async () => {
    const { suppliers } = await getJson('/api/suppliers')
    assert(suppliers.length > 0, 'no suppliers registered')
    supplierId = suppliers[0].id
    return `${suppliers[0].name} in ${suppliers[0].mode} mode`
  })

  let sampleSku = null
  await check('style search', async () => {
    const body = await getJson(`/api/suppliers/${supplierId}/styles?q=gildan`)
    assert(body.styles.length > 0, 'no styles returned for "gildan"')
    return `${body.styles.length} style(s)`
  })

  await check('variant pricing', async () => {
    const body = await getJson(`/api/suppliers/${supplierId}/products?style=39`)
    assert(body.products.length > 0, 'no products returned')
    assert(
      body.products.every((p) => typeof p.cost === 'number' && p.cost > 0),
      'a product came back without a usable cost',
    )
    sampleSku = body.products[0].sku
    return `${body.products.length} SKUs, first ${sampleSku}`
  })

  await check('batch quote', async () => {
    const body = await getJson(`/api/suppliers/${supplierId}/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ skus: [sampleSku, 'DEFINITELY-NOT-A-SKU'] }),
    })
    assert(body.quotes.length === 1, `expected 1 quote, got ${body.quotes.length}`)
    assert(body.missing.length === 1, 'a bogus SKU should be reported as missing')
    return `quoted ${body.quotes[0].sku} at ${body.quotes[0].cost}, flagged 1 missing`
  })

  await check('live price stream (SSE)', async () => {
    const controller = new AbortController()
    const res = await fetch(`${base}/api/suppliers/${supplierId}/watch?skus=${sampleSku}`, {
      signal: controller.signal,
    })
    assert(res.ok, `HTTP ${res.status}`)
    const reader = res.body.getReader()
    const chunk = await Promise.race([
      reader.read().then(({ value }) => new TextDecoder().decode(value)),
      new Promise((_, reject) => setTimeout(() => reject(new Error('no frame in 10s')), 10_000)),
    ])
    controller.abort()
    assert(chunk.includes('event: ready'), 'stream opened without a ready frame')
    return 'received opening frame'
  })

  console.log('\nPrice comparison')
  await check('configured sources', async () => {
    const body = await getJson('/api/sources')
    const enabled = body.sources.filter((s) => s.enabled)
    assert(enabled.length > 0, 'no enabled comparison sources')
    return `${enabled.length} enabled, ${body.sources.length - enabled.length} disabled template(s)`
  })

  await check('robots.txt is served and restrictive', async () => {
    const res = await fetch(`${base}/robots.txt`)
    const text = await res.text()
    assert(text.includes('Disallow'), 'no Disallow rule to test against')
    return 'demo shops declare a Disallow'
  })

  await check('crawler refuses a disallowed path', async () => {
    const { PoliteFetcher } = await import('../server/scrape/fetcher.js')
    const fetcher = new PoliteFetcher({ defaultDelayMs: 50 })
    const verdict = await fetcher.allowed(`${base}/demo-shop/b/private/x`)
    assert(verdict.allowed === false, 'a robots.txt-disallowed path was allowed')
    return verdict.reason
  })

  await check('cross-site comparison', async () => {
    const body = await getJson('/api/compare?q=SS4500')
    assert(body.groups.length > 0, 'no products matched across sources')
    const multi = body.groups.filter((g) => g.sourceCount > 1)
    assert(multi.length > 0, 'nothing matched across more than one source')
    const priced = body.groups.every((g) => g.offers.every((o) => o.price > 0))
    assert(priced, 'a zero-priced offer slipped through')
    return `${body.groups.length} products, ${multi.length} seen at 2+ sources`
  })

  await check('empty query is rejected', async () => {
    const res = await fetch(`${base}/api/compare?q=`)
    assert(res.status === 400, `expected 400, got ${res.status}`)
    return 'returns 400'
  })

  console.log('\nWeb app')
  await check('SPA is built and served', async () => {
    const res = await fetch(`${base}/invoices`)
    const html = await res.text()
    assert(res.ok, `HTTP ${res.status}`)
    assert(html.includes('<div id="root">'), 'no app shell — run `npm run build` first')
    return 'index.html served for a deep link'
  })
} finally {
  server.kill()
}

console.log(`\n${passed} passed, ${failed} failed\n`)
process.exit(failed ? 1 : 0)
