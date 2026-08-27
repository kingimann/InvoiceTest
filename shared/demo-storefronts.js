import { demoProducts, demoStyles } from './demo-catalog.js'

/**
 * The two fake shops the comparison feature is demonstrated against.
 *
 * The markups live here rather than in the Express routes so the hosted demo
 * build and the real scraping path price identically — otherwise the standalone
 * build would quietly disagree with the server and nobody would know which was
 * right.
 */
export const SHOP_A = {
  id: 'demo-shop-a',
  name: 'Maple Blank Co. (demo)',
  markup: 2.35,
  /** null = carries every size. */
  sizes: null,
}

export const SHOP_B = {
  id: 'demo-shop-b',
  name: 'Northern Threads (demo)',
  markup: 2.15,
  sizes: ['S', 'M', 'L', 'XL'],
}

export const shopPrice = (shop, cost) => Number((cost * shop.markup).toFixed(2))

const carries = (shop, size) => !shop.sizes || shop.sizes.includes(size)

/**
 * Comparison rows for one shop, in the same normalised shape the scrapers emit.
 * Used directly by the standalone build; the server reaches the same numbers by
 * actually crawling its own demo storefronts.
 */
export function storefrontRows(shop, query) {
  const term = (query ?? '').trim().toLowerCase()
  const rows = []
  for (const style of demoStyles('')) {
    const haystack = `${style.brand} ${style.styleName} ${style.title} ${style.category} ${style.partNumber}`.toLowerCase()
    if (term && !term.split(/\s+/).every((word) => haystack.includes(word))) continue

    for (const product of demoProducts({ styleId: style.styleId })) {
      if (!carries(shop, product.size)) continue
      rows.push({
        sourceId: shop.id,
        sourceName: shop.name,
        sku: product.sku,
        brand: product.brand,
        styleName: `${product.brand} ${product.styleName} ${style.title}`,
        title: style.title,
        color: product.color,
        size: product.size,
        price: shopPrice(shop, product.cost),
        currency: 'CAD',
        priceKind: 'list',
        inStock: product.qty > 0,
        url: '',
        image: null,
        fetchedAt: Date.now(),
      })
    }
  }
  return rows
}
