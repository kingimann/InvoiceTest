import * as cheerio from 'cheerio'

/**
 * Turning a public page into a price.
 *
 * The strategies are ordered by how much a site is telling you on purpose:
 *
 *  - `shopify`  — the store's own /products.json. Structured, paginated, and
 *                 published by the platform. Nothing is being reverse-engineered.
 *  - `jsonld`   — schema.org Product/Offer in a <script type="application/ld+json">
 *                 block. Sites put this there *for machines* so search engines
 *                 can read the price. It survives redesigns that break selectors.
 *  - `microdata`— the older itemprop="price" markup, same idea.
 *  - `selectors`— hand-written CSS selectors. Last resort: brittle, breaks on any
 *                 template change, and needs a human to fix.
 *
 * Everything normalises to one shape so the rest of the app can't tell where a
 * price came from — except via `priceKind`, which stays honest about the fact
 * that a public shelf price is not the same thing as your wholesale cost.
 */

/**
 * Parse a price out of whatever a page calls a price.
 *
 * Blank input must come back null, not 0. `Number('')` is 0, and a phantom
 * $0.00 in a price-comparison tool is worse than no row at all — it would win
 * every "cheapest" test on the page.
 */
const num = (value) => {
  if (value == null) return null
  const digits = String(value).replace(/[^0-9.\-]/g, '').trim()
  if (!digits || digits === '.' || digits === '-') return null
  const parsed = Number(digits)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

const clean = (value) =>
  String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()

function normalise(partial, source) {
  return {
    sourceId: source.id,
    sourceName: source.name,
    sku: partial.sku ?? '',
    brand: clean(partial.brand ?? source.defaultBrand ?? ''),
    styleName: clean(partial.styleName ?? ''),
    title: clean(partial.title ?? ''),
    color: clean(partial.color ?? ''),
    size: clean(partial.size ?? ''),
    price: partial.price ?? null,
    currency: partial.currency ?? source.currency ?? 'CAD',
    /** 'list' = a public shelf price. 'account' = your negotiated cost via an API. */
    priceKind: 'list',
    inStock: partial.inStock ?? null,
    url: partial.url ?? '',
    image: partial.image ?? null,
    fetchedAt: Date.now(),
  }
}

/* ---------- Shopify ---------- */

export function fromShopifyProducts(json, source, query) {
  const term = (query ?? '').trim().toLowerCase()
  const products = Array.isArray(json?.products) ? json.products : []
  const rows = []
  for (const product of products) {
    const haystack = [product.title, product.vendor, product.product_type, product.handle]
      .join(' ')
      .toLowerCase()
    if (term && !term.split(/\s+/).every((word) => haystack.includes(word))) continue

    const image = product.images?.[0]?.src ?? product.image?.src ?? null
    for (const variant of product.variants ?? []) {
      rows.push(
        normalise(
          {
            sku: variant.sku || String(variant.id ?? ''),
            brand: product.vendor,
            styleName: product.title,
            title: product.title,
            // Shopify's option names vary; take the first two as colour/size.
            color: variant.option1 ?? '',
            size: variant.option2 ?? '',
            price: num(variant.price),
            inStock: variant.available ?? null,
            url: `${source.origin}${(source.basePath ?? '').replace(/\/$/, '')}/products/${product.handle}?variant=${variant.id}`,
            image,
          },
          source,
        ),
      )
    }
  }
  return rows
}

/* ---------- JSON-LD ---------- */

function collectJsonLd(html) {
  const $ = cheerio.load(html)
  const blocks = []
  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).contents().text()
    if (!raw.trim()) return
    try {
      blocks.push(JSON.parse(raw))
    } catch {
      // Sites ship malformed JSON-LD more often than you'd hope; skip it.
    }
  })
  // Flatten @graph containers and arrays into a single list of nodes.
  const nodes = []
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk)
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node['@graph'])) node['@graph'].forEach(walk)
    nodes.push(node)
  }
  blocks.forEach(walk)
  return nodes
}

const isType = (node, type) => {
  const raw = node['@type']
  const list = Array.isArray(raw) ? raw : [raw]
  return list.some((value) => String(value ?? '').toLowerCase() === type)
}

export function fromJsonLd(html, url, source) {
  const nodes = collectJsonLd(html)
  const products = nodes.filter((node) => isType(node, 'product'))
  const rows = []

  for (const product of products) {
    const offers = Array.isArray(product.offers)
      ? product.offers
      : product.offers
        ? [product.offers]
        : []
    const image = Array.isArray(product.image) ? product.image[0] : product.image
    const brand =
      typeof product.brand === 'string' ? product.brand : (product.brand?.name ?? '')

    if (!offers.length) continue
    for (const offer of offers) {
      // An AggregateOffer carries a range rather than one price.
      const price =
        num(offer.price) ?? num(offer.lowPrice) ?? num(offer.priceSpecification?.price)
      if (price == null) continue
      rows.push(
        normalise(
          {
            sku: product.sku ?? product.mpn ?? offer.sku ?? '',
            brand,
            styleName: product.name,
            title: product.name,
            color: product.color ?? '',
            size: product.size ?? '',
            price,
            currency: offer.priceCurrency ?? product.priceCurrency,
            inStock: offer.availability
              ? /InStock|LimitedAvailability|PreOrder/i.test(String(offer.availability))
              : null,
            url: offer.url ?? product.url ?? url,
            image: typeof image === 'string' ? image : (image?.url ?? null),
          },
          source,
        ),
      )
    }
  }
  return rows
}

/* ---------- Microdata ---------- */

export function fromMicrodata(html, url, source) {
  const $ = cheerio.load(html)
  const rows = []
  $('[itemtype*="schema.org/Product" i]').each((_, el) => {
    const scope = $(el)
    const price =
      num(scope.find('[itemprop="price"]').first().attr('content')) ??
      num(scope.find('[itemprop="price"]').first().text())
    if (price == null) return
    rows.push(
      normalise(
        {
          sku: clean(scope.find('[itemprop="sku"]').first().attr('content') ?? scope.find('[itemprop="sku"]').first().text()),
          brand: clean(scope.find('[itemprop="brand"]').first().text()),
          styleName: clean(scope.find('[itemprop="name"]').first().text()),
          title: clean(scope.find('[itemprop="name"]').first().text()),
          price,
          currency: scope.find('[itemprop="priceCurrency"]').first().attr('content'),
          inStock: /InStock/i.test(
            scope.find('[itemprop="availability"]').first().attr('href') ??
              scope.find('[itemprop="availability"]').first().attr('content') ??
              '',
          ),
          url,
          image: scope.find('[itemprop="image"]').first().attr('src') ?? null,
        },
        source,
      ),
    )
  })
  return rows
}

/* ---------- Hand-written selectors ---------- */

const pick = ($, scope, selector) => {
  if (!selector) return ''
  const node = scope.find(selector).first()
  if (!node.length) return ''
  return clean(node.attr('content') ?? node.attr('data-price') ?? node.text())
}

export function fromSelectors(html, url, source) {
  const config = source.product ?? {}
  const $ = cheerio.load(html)
  const scope = config.container ? $(config.container).first() : $.root()
  if (!scope.length) return []

  const price = num(pick($, scope, config.price))
  // No price on this page means there is nothing to compare — not a $0 product.
  if (price == null) return []

  const stockText = pick($, scope, config.stock).toLowerCase()
  return [
    normalise(
      {
        sku: pick($, scope, config.sku),
        brand: pick($, scope, config.brand),
        styleName: pick($, scope, config.name),
        title: pick($, scope, config.name),
        color: pick($, scope, config.color),
        size: pick($, scope, config.size),
        price,
        inStock: stockText ? !/out of stock|sold out|unavailable|backorder/.test(stockText) : null,
        url,
        image: scope.find(config.image ?? '').first().attr('src') ?? null,
      },
      source,
    ),
  ]
}

/** Try the machine-readable options before falling back to selectors. */
export function extractProducts(html, url, source) {
  const structured = fromJsonLd(html, url, source)
  if (structured.length) return { rows: structured, via: 'json-ld' }
  const micro = fromMicrodata(html, url, source)
  if (micro.length) return { rows: micro, via: 'microdata' }
  const selected = fromSelectors(html, url, source)
  if (selected.length) return { rows: selected, via: 'selectors' }
  return { rows: [], via: 'none' }
}

/** Collect candidate product links from a search-results page. */
export function extractResultLinks(html, url, selector, limit) {
  if (!selector) return []
  const $ = cheerio.load(html)
  const base = new URL(url)
  const seen = new Set()
  const links = []
  $(selector).each((_, el) => {
    const href = $(el).attr('href')
    if (!href) return
    let absolute
    try {
      absolute = new URL(href, base).toString().split('#')[0]
    } catch {
      return
    }
    if (seen.has(absolute)) return
    seen.add(absolute)
    links.push(absolute)
  })
  return links.slice(0, limit)
}
