/**
 * Matching the same garment across two websites that have never agreed on how
 * to name anything.
 *
 * There is no shared identifier — one site says "Gildan 5000 Heavy Cotton Tee",
 * another says "Gildan Heavy Cotton™ 5000". What they usually do share is the
 * manufacturer's style code, so that's the anchor: brand + style code, narrowed
 * by colour and size when both sides state them. Everything the matcher does is
 * a guess, so each group reports how it was matched and the UI says so.
 */

const STOPWORDS = new Set(['the', 'and', 'tee', 'shirt', 't', 'unisex', 'mens', 'womens', 'adult'])

const normalise = (value) =>
  String(value ?? '')
    .toLowerCase()
    .replace(/[™®©]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** Pull a manufacturer style code — "3001C", "SS4500", "K500", "5000". */
export function styleCode(text) {
  const matches = normalise(text).match(/\b[a-z]{0,3}\d{3,5}[a-z]{0,2}\b/g)
  if (!matches?.length) return ''
  // Prefer the longest, which is usually the full code rather than a stray size.
  return matches.sort((a, b) => b.length - a.length)[0]
}

const sizeToken = (value) => {
  const text = normalise(value)
  const match = text.match(/\b(xs|s|m|l|xl|2xl|3xl|4xl|xxl|xxxl)\b/)
  if (!match) return ''
  return { xxl: '2xl', xxxl: '3xl' }[match[1]] ?? match[1]
}

const titleTokens = (text) =>
  normalise(text)
    .split(' ')
    .filter((word) => word.length > 2 && !STOPWORDS.has(word))
    .slice(0, 4)
    .join(' ')

export function matchKey(row) {
  const brand = normalise(row.brand)
  const code = styleCode(`${row.styleName} ${row.title}`)
  const color = normalise(row.color)
  const size = sizeToken(row.size || row.title)

  if (brand && code) {
    return {
      key: ['b', brand, code, color, size].filter(Boolean).join('|'),
      confidence: color && size ? 'high' : 'medium',
      label: [row.brand, code.toUpperCase(), row.color, row.size].filter(Boolean).join(' · '),
    }
  }
  // No style code to anchor on — fall back to the leading title words.
  return {
    key: ['t', titleTokens(`${row.styleName} ${row.title}`), color, size].filter(Boolean).join('|'),
    confidence: 'low',
    label: [row.styleName || row.title, row.color, row.size].filter(Boolean).join(' · '),
  }
}

/**
 * Fold every offer from every source into comparable groups.
 *
 * `account` rows (a real wholesale cost from an authenticated API) are kept
 * separate from `list` rows (a public shelf price) — averaging those together
 * would produce a number that means nothing.
 */
export function buildComparison(rows) {
  const groups = new Map()

  for (const row of rows) {
    if (row.price == null || !(row.price > 0)) continue
    const { key, confidence, label } = matchKey(row)
    const group = groups.get(key) ?? {
      key,
      label,
      confidence,
      offers: [],
    }
    // Keep only the cheapest offer per source, so one site listing a product
    // twice can't crowd out the others.
    const existing = group.offers.findIndex(
      (offer) => offer.sourceId === row.sourceId && offer.priceKind === row.priceKind,
    )
    const offer = {
      sourceId: row.sourceId,
      sourceName: row.sourceName,
      price: row.price,
      currency: row.currency,
      priceKind: row.priceKind,
      sku: row.sku,
      url: row.url,
      inStock: row.inStock,
      fetchedAt: row.fetchedAt,
    }
    if (existing === -1) group.offers.push(offer)
    else if (row.price < group.offers[existing].price) group.offers[existing] = offer
    groups.set(key, group)
  }

  return Array.from(groups.values())
    .map((group) => {
      const listed = group.offers.filter((offer) => offer.priceKind === 'list')
      const account = group.offers.find((offer) => offer.priceKind === 'account') ?? null
      const cheapest = listed.reduce(
        (best, offer) => (best == null || offer.price < best.price ? offer : best),
        null,
      )
      const dearest = listed.reduce(
        (worst, offer) => (worst == null || offer.price > worst.price ? offer : worst),
        null,
      )
      return {
        ...group,
        offers: group.offers.sort((a, b) => a.price - b.price),
        cheapest,
        spread:
          cheapest && dearest && dearest.price > cheapest.price
            ? Number((dearest.price - cheapest.price).toFixed(2))
            : 0,
        accountCost: account,
        sourceCount: group.offers.length,
      }
    })
    .sort(
      (a, b) =>
        b.sourceCount - a.sourceCount || b.spread - a.spread || a.label.localeCompare(b.label),
    )
}
