/**
 * Demo catalogue used when no supplier credentials are configured.
 *
 * The shapes here mirror what the S&S Activewear adapter normalises to, so the
 * whole app (search, quoting, cost sync, the SSE price feed) can be exercised
 * without an account. Prices drift on a slow deterministic wobble keyed off the
 * SKU and the current minute, which makes the live-price plumbing visibly work.
 */

const STYLES = [
  {
    styleId: 39,
    partNumber: '00760',
    brand: 'Gildan',
    styleName: '5000',
    title: 'Heavy Cotton™ T-Shirt',
    description: '5.3 oz., 100% preshrunk cotton. Seamless double-needle collar.',
    category: 'T-Shirts',
    colors: [
      ['White', '00', 3.42],
      ['Black', '00062', 4.18],
      ['Sport Grey', '00095', 4.05],
      ['Navy', '00169', 4.18],
      ['Red', '00040', 4.18],
    ],
    sizes: [
      ['S', 1],
      ['M', 1],
      ['L', 1],
      ['XL', 1],
      ['2XL', 1.34],
      ['3XL', 1.62],
    ],
    caseQty: 72,
  },
  {
    styleId: 1049,
    partNumber: '01070',
    brand: 'Bella + Canvas',
    styleName: '3001C',
    title: 'Unisex Jersey Short-Sleeve T-Shirt',
    description: '4.2 oz., 100% Airlume combed and ringspun cotton, 32 singles.',
    category: 'T-Shirts',
    colors: [
      ['White', '00', 6.12],
      ['Black', '00062', 6.44],
      ['Athletic Heather', '00089', 6.9],
      ['Heather Forest', '00312', 7.34],
      ['Vintage Black', '00478', 7.34],
    ],
    sizes: [
      ['XS', 1],
      ['S', 1],
      ['M', 1],
      ['L', 1],
      ['XL', 1],
      ['2XL', 1.28],
      ['3XL', 1.5],
    ],
    caseQty: 72,
  },
  {
    styleId: 2410,
    partNumber: '01330',
    brand: 'Comfort Colors',
    styleName: '1717',
    title: 'Garment-Dyed Heavyweight T-Shirt',
    description: '6.1 oz., 100% ring-spun cotton, garment-dyed with a relaxed fit.',
    category: 'T-Shirts',
    colors: [
      ['Ivory', '00821', 9.18],
      ['Blue Jean', '00822', 9.62],
      ['Pepper', '00838', 9.62],
      ['Watermelon', '00845', 9.62],
    ],
    sizes: [
      ['S', 1],
      ['M', 1],
      ['L', 1],
      ['XL', 1],
      ['2XL', 1.3],
      ['3XL', 1.55],
    ],
    caseQty: 36,
  },
  {
    styleId: 4470,
    partNumber: '03950',
    brand: 'Independent Trading Co.',
    styleName: 'SS4500',
    title: 'Midweight Pullover Hooded Sweatshirt',
    description: '8.5 oz., 80% cotton / 20% polyester, twill-taped neck.',
    category: 'Fleece',
    colors: [
      ['Black', '00062', 21.44],
      ['Gunmetal Heather', '00312', 22.1],
      ['Forest Green', '00184', 21.44],
      ['Maroon', '00202', 21.44],
    ],
    sizes: [
      ['S', 1],
      ['M', 1],
      ['L', 1],
      ['XL', 1],
      ['2XL', 1.22],
      ['3XL', 1.4],
    ],
    caseQty: 24,
  },
  {
    styleId: 3106,
    partNumber: '02010',
    brand: 'Next Level',
    styleName: '6210',
    title: 'CVC Crew',
    description: '4.3 oz., 60% combed ringspun cotton / 40% polyester jersey.',
    category: 'T-Shirts',
    colors: [
      ['Black', '00062', 5.76],
      ['Heather Gray', '00089', 5.76],
      ['Midnight Navy', '00169', 5.94],
      ['Cool Blue', '00113', 5.94],
    ],
    sizes: [
      ['S', 1],
      ['M', 1],
      ['L', 1],
      ['XL', 1],
      ['2XL', 1.26],
    ],
    caseQty: 72,
  },
  {
    styleId: 5521,
    partNumber: '04410',
    brand: 'Port Authority',
    styleName: 'K500',
    title: 'Silk Touch™ Polo',
    description: '5 oz., 65% polyester / 35% cotton pique, snag and wrinkle resistant.',
    category: 'Polos',
    colors: [
      ['Black', '00062', 14.28],
      ['White', '00', 13.9],
      ['Royal', '00114', 14.28],
      ['Steel Grey', '00095', 14.28],
    ],
    sizes: [
      ['S', 1],
      ['M', 1],
      ['L', 1],
      ['XL', 1],
      ['2XL', 1.18],
      ['3XL', 1.32],
    ],
    caseQty: 36,
  },
]

const WAREHOUSES = {
  CA: ['CA-MIS', 'CA-CAL', 'CA-VAN'],
  US: ['IL', 'NV', 'TX', 'NJ', 'GA', 'KS'],
}

function hash(str) {
  let h = 2166136261
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h)
}

/** Deterministic per-SKU wobble that advances once a minute. */
function wobble(sku, magnitude) {
  const minute = Math.floor(Date.now() / 60_000)
  const seed = hash(`${sku}:${minute}`)
  return ((seed % 2001) / 1000 - 1) * magnitude
}

function skuFor(style, colorCode, sizeName) {
  const sizeIndex = style.sizes.findIndex(([name]) => name === sizeName)
  return `B${style.partNumber}${colorCode}${String(sizeIndex + 1).padStart(2, '0')}`
}

function buildProducts(style, region) {
  const codes = WAREHOUSES[region] ?? WAREHOUSES.CA
  const products = []
  for (const [colorName, colorCode, basePrice] of style.colors) {
    for (const [sizeName, sizeMultiplier] of style.sizes) {
      const sku = skuFor(style, colorCode, sizeName)
      const piece = Number((basePrice * sizeMultiplier + wobble(sku, 0.06)).toFixed(2))
      const onSale = hash(sku) % 11 === 0
      const warehouses = codes.map((code) => {
        const qty = hash(`${sku}:${code}`) % 900
        return {
          code,
          qty,
          closeout: false,
          expectedInventory: qty < 24 ? (hash(`${sku}:${code}:eta`) % 400) + 100 : 0,
        }
      })
      products.push({
        sku,
        gtin: String(hash(sku)).padStart(13, '0').slice(0, 13),
        styleId: style.styleId,
        partNumber: style.partNumber,
        brand: style.brand,
        styleName: style.styleName,
        title: style.title,
        color: colorName,
        colorCode,
        size: sizeName,
        sizeCode: sizeName,
        cost: onSale ? Number((piece * 0.88).toFixed(2)) : piece,
        piecePrice: piece,
        dozenPrice: Number((piece * 0.97).toFixed(2)),
        casePrice: Number((piece * 0.92).toFixed(2)),
        salePrice: onSale ? Number((piece * 0.88).toFixed(2)) : null,
        saleEndsAt: onSale ? new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10) : null,
        mapPrice: Number((piece * 1.6).toFixed(2)),
        retailPrice: Number((piece * 2.4).toFixed(2)),
        caseQty: style.caseQty,
        unitWeight: Number((0.31 + (hash(sku) % 40) / 100).toFixed(2)),
        qty: warehouses.reduce((sum, w) => sum + w.qty, 0),
        warehouses,
        image: null,
      })
    }
  }
  return products
}

/** @param {string} [query] */
export function demoStyles(query) {
  const q = (query ?? '').trim().toLowerCase()
  const matches = q
    ? STYLES.filter((s) =>
        [s.brand, s.styleName, s.title, s.category, s.partNumber]
          .join(' ')
          .toLowerCase()
          .includes(q),
      )
    : STYLES
  return matches.map((s) => ({
    styleId: s.styleId,
    partNumber: s.partNumber,
    brand: s.brand,
    styleName: s.styleName,
    title: s.title,
    description: s.description,
    category: s.category,
    image: null,
    brandImage: null,
    sustainable: false,
  }))
}

/**
 * @param {{ styleId?: string | number | null, skus?: string[], region?: string }} [options]
 */
export function demoProducts({ styleId, skus, region = 'CA' } = {}) {
  if (skus?.length) {
    const wanted = new Set(skus.map((s) => s.toUpperCase()))
    return STYLES.flatMap((style) => buildProducts(style, region)).filter((p) =>
      wanted.has(p.sku.toUpperCase()),
    )
  }
  const style = STYLES.find(
    (s) =>
      String(s.styleId) === String(styleId) ||
      s.styleName.toLowerCase() === String(styleId).toLowerCase() ||
      s.partNumber === String(styleId),
  )
  return style ? buildProducts(style, region) : []
}
