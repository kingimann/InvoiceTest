export function newId(prefix = 'id'): string {
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14)
  return `${prefix}_${random}`
}

export const today = (): string => new Date().toISOString().slice(0, 10)

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00`)
  d.setDate(d.getDate() + days)
  return d.toISOString().slice(0, 10)
}

export function daysBetween(from: string, to: string): number {
  const a = new Date(`${from}T00:00:00`).getTime()
  const b = new Date(`${to}T00:00:00`).getTime()
  return Math.round((b - a) / 864e5)
}

export function formatDate(date: string): string {
  if (!date) return '—'
  return new Date(`${date}T00:00:00`).toLocaleDateString('en-CA', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

/** Net-30 style terms → a due date. */
export function dueDateFromTerms(issueDate: string, terms: string): string {
  const match = /(\d+)/.exec(terms)
  if (/receipt/i.test(terms)) return issueDate
  return addDays(issueDate, match ? Number(match[1]) : 30)
}
