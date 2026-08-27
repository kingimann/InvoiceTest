import { PoliteFetcher, scrapeError } from './fetcher.js'
import { extractProducts, extractResultLinks, fromShopifyProducts } from './extract.js'

/**
 * One configured website, wrapped so the app can ask it "what does this cost".
 *
 * Two shapes of site are supported:
 *
 *  - `shopify`: read the store's own /products.json feed. One request covers the
 *    whole catalogue page, and filtering happens locally — far lighter on the
 *    site than crawling it, and the data is already structured.
 *  - `pages`: fetch the site's search results, take the first N product links,
 *    and read each product page's schema.org data (falling back to configured
 *    selectors). Capped hard, because every extra link is another request
 *    against someone else's server.
 */
export class WebSource {
  constructor(config, fetcher) {
    this.config = config
    this.fetcher = fetcher ?? new PoliteFetcher({ defaultDelayMs: config.delayMs })
  }

  get id() {
    return this.config.id
  }

  async search(query, { force = false } = {}) {
    if (!this.config.enabled) {
      throw scrapeError(409, `${this.config.name} is disabled in its source config.`)
    }
    return this.config.strategy === 'shopify'
      ? this.#searchShopify(query, force)
      : this.#searchPages(query, force)
  }

  async #searchShopify(query, force) {
    const rows = []
    const notes = []
    const pages = Math.max(1, Math.min(5, this.config.maxProductPages ?? 3))
    // Stores mounted under a path (example.com/shop) expose the feed there too.
    const base = `${this.config.origin}${(this.config.basePath ?? '').replace(/\/$/, '')}`
    for (let page = 1; page <= pages; page += 1) {
      const url = `${base}/products.json?limit=250&page=${page}`
      const { json, fromCache } = await this.fetcher.getJson(url, { force: force && page === 1 })
      const batch = fromShopifyProducts(json, this.config, query)
      rows.push(...batch)
      if (page === 1 && fromCache) notes.push('served from cache')
      // The feed is exhausted once a page comes back empty.
      if (!json?.products?.length || json.products.length < 250) break
    }
    return { rows, via: 'shopify products.json', notes }
  }

  async #searchPages(query, force) {
    const searchUrl = this.config.search.url.replace('{query}', encodeURIComponent(query))
    const results = await this.fetcher.get(searchUrl, { force })

    const limit = Math.max(1, Math.min(12, this.config.maxProductPages ?? 6))
    const links = extractResultLinks(
      results.body,
      results.url,
      this.config.search.resultLinks,
      limit,
    )

    // Some sites render the price right on the results page — take it if so and
    // skip the per-product fetches entirely.
    const inline = extractProducts(results.body, results.url, this.config)
    if (!links.length) {
      return {
        rows: inline.rows,
        via: `search page (${inline.via})`,
        notes: inline.rows.length
          ? []
          : [
              this.config.search.resultLinks
                ? `No links matched "${this.config.search.resultLinks}" — the selector needs updating.`
                : 'No search.resultLinks selector configured.',
            ],
      }
    }

    const rows = []
    const notes = []
    let failures = 0
    for (const link of links) {
      try {
        const page = await this.fetcher.get(link, { force })
        const extracted = extractProducts(page.body, page.url, this.config)
        if (!extracted.rows.length) failures += 1
        rows.push(...extracted.rows)
      } catch (err) {
        failures += 1
        notes.push(`${link}: ${err.message}`)
        // A host-level block applies to every remaining link, so stop early.
        if (err.status === 401 || err.status === 403 || err.status === 429) break
      }
    }
    if (failures && rows.length) {
      notes.push(`${failures} of ${links.length} product pages yielded no price.`)
    }
    if (!rows.length && !notes.length) {
      notes.push('Product pages carried no schema.org data and no selectors matched.')
    }
    return { rows, via: 'product pages', notes }
  }

  status() {
    return {
      id: this.config.id,
      name: this.config.name,
      origin: this.config.origin,
      currency: this.config.currency,
      strategy: this.config.strategy,
      enabled: this.config.enabled,
      mode: 'scrape',
      priceKind: 'list',
      file: this.config.file,
    }
  }
}

/** Every configured site shares one fetcher so per-host politeness is global. */
export function createWebSources(configs) {
  const fetcher = new PoliteFetcher()
  for (const config of configs) fetcher.setHostDelay(config.origin, config.delayMs)
  return {
    fetcher,
    sources: configs.map((config) => new WebSource(config, fetcher)),
  }
}
