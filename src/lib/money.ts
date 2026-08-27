/** Money is stored as plain numbers and rounded at every boundary. */
export const round2 = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100

export function formatMoney(value: number, currency = 'CAD'): string {
  const safe = Number.isFinite(value) ? value : 0
  return new Intl.NumberFormat('en-CA', {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
  }).format(safe)
}

export function formatPercent(value: number, digits = 1): string {
  if (!Number.isFinite(value)) return '—'
  return `${value.toFixed(digits)}%`
}

export function parseNumber(input: string): number {
  const parsed = Number(String(input).replace(/[^0-9.\-]/g, ''))
  return Number.isFinite(parsed) ? parsed : 0
}

/** Sell price implied by a cost and a markup percentage. */
export const priceFromCost = (cost: number, markupPct: number): number =>
  round2(cost * (1 + markupPct / 100))

/** Gross margin as a percentage of revenue (not of cost). */
export function marginPct(revenue: number, cost: number): number {
  if (revenue <= 0) return 0
  return ((revenue - cost) / revenue) * 100
}
