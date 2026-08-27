import express from 'express'
import { demoProducts, demoStyles } from '../shared/demo-catalog.js'
import { SHOP_A, SHOP_B, shopPrice } from '../shared/demo-storefronts.js'

/**
 * Two fake storefronts, served by this same process.
 *
 * They exist so the comparison feature can be exercised — and its parsers
 * verified — without pointing a crawler at a real business. Shop A publishes a
 * Shopify-style products.json; Shop B renders HTML product pages with
 * schema.org JSON-LD, which is the shape most e-commerce sites take. They price
 * the same goods differently, so a comparison has a winner.
 */

const slug = (value) =>
  String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

const catalogue = () =>
  demoStyles('').flatMap((style) =>
    demoProducts({ styleId: style.styleId }).map((product) => ({ style, product })),
  )

const escapeHtml = (value) =>
  String(value).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

export function demoShopRouter() {
  const router = express.Router()

  // Markups and size ranges are shared with the standalone build so both agree.
  const priceA = (cost) => shopPrice(SHOP_A, cost)
  const priceB = (cost) => shopPrice(SHOP_B, cost)
  const B_SIZES = new Set(SHOP_B.sizes)

  /* ---- Shop A: Shopify-shaped JSON feed ---- */
  router.get('/a/products.json', (req, res) => {
    const page = Number(req.query.page ?? 1)
    const grouped = new Map()
    for (const { style, product } of catalogue()) {
      const handle = slug(`${style.brand}-${style.styleName}`)
      const entry = grouped.get(handle) ?? {
        id: style.styleId,
        title: `${style.brand} ${style.styleName} ${style.title}`,
        handle,
        vendor: style.brand,
        product_type: style.category,
        images: [],
        variants: [],
      }
      entry.variants.push({
        id: Number(`${style.styleId}${entry.variants.length + 1}`),
        sku: product.sku,
        price: priceA(product.cost).toFixed(2),
        option1: product.color,
        option2: product.size,
        available: product.qty > 0,
      })
      grouped.set(handle, entry)
    }
    const products = Array.from(grouped.values())
    res.json({ products: page === 1 ? products : [] })
  })

  /* ---- Shop B: search results + JSON-LD product pages ---- */
  router.get('/b/search', (req, res) => {
    const query = String(req.query.q ?? '').toLowerCase()
    const seen = new Set()
    const cards = []
    for (const { style, product } of catalogue()) {
      if (!B_SIZES.has(product.size)) continue
      const handle = `${slug(`${style.brand}-${style.styleName}-${product.color}-${product.size}`)}`
      if (seen.has(handle)) continue
      const haystack = `${style.brand} ${style.styleName} ${style.title} ${style.category}`.toLowerCase()
      if (query && !query.split(/\s+/).every((word) => haystack.includes(word))) continue
      seen.add(handle)
      cards.push(
        `<li><a class="product-link" href="/demo-shop/b/products/${handle}">${escapeHtml(
          `${style.brand} ${style.styleName} — ${product.color} ${product.size}`,
        )}</a></li>`,
      )
      if (cards.length >= 24) break
    }
    res.type('html').send(
      `<!doctype html><html><head><title>Search — Northern Threads</title></head>
<body><h1>Results for ${escapeHtml(String(req.query.q ?? ''))}</h1><ul>${cards.join('')}</ul></body></html>`,
    )
  })

  router.get('/b/products/:handle', (req, res) => {
    const match = catalogue().find(
      ({ style, product }) =>
        slug(`${style.brand}-${style.styleName}-${product.color}-${product.size}`) ===
        req.params.handle,
    )
    if (!match) {
      res.status(404).type('html').send('<html><body><h1>Not found</h1></body></html>')
      return
    }
    const { style, product } = match
    const price = priceB(product.cost)
    const jsonLd = {
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: `${style.brand} ${style.styleName} ${style.title}`,
      sku: product.sku,
      color: product.color,
      size: product.size,
      brand: { '@type': 'Brand', name: style.brand },
      offers: {
        '@type': 'Offer',
        price: price.toFixed(2),
        priceCurrency: 'CAD',
        availability: product.qty > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      },
    }
    res.type('html').send(
      `<!doctype html><html><head><title>${escapeHtml(jsonLd.name)}</title>
<script type="application/ld+json">${JSON.stringify(jsonLd)}</script></head>
<body><h1>${escapeHtml(jsonLd.name)}</h1>
<p class="price">$${price.toFixed(2)}</p>
<p class="variant">${escapeHtml(product.color)} / ${escapeHtml(product.size)}</p>
<button>Add to cart</button></body></html>`,
    )
  })

  // Deliberately disallowed in robots.txt, to prove the crawler honours it.
  router.get('/b/private/:handle', (_req, res) => {
    res.type('html').send('<html><body><p class="price">$0.01</p></body></html>')
  })

  return router
}

/** Serves the rules the demo shops declare — including a Disallow we respect. */
export function demoRobotsTxt() {
  return [
    'User-agent: *',
    'Allow: /demo-shop/',
    'Disallow: /demo-shop/b/private/',
    'Crawl-delay: 1',
    '',
  ].join('\n')
}
