import { round2, marginPct } from './money'
import { today } from './id'
import type { Customer, Invoice, InvoiceLine, InvoiceStatus, Payment } from './types'

export interface InvoiceTotals {
  subtotal: number
  discount: number
  taxableBase: number
  tax: number
  total: number
  cost: number
  grossProfit: number
  marginPct: number
}

export const lineAmount = (line: InvoiceLine): number => round2(line.qty * line.unitPrice)
export const lineCost = (line: InvoiceLine): number => round2(line.qty * line.cost)

/**
 * Totals for one invoice. Discount comes off the subtotal first, tax applies to
 * the taxable portion of what's left — the ordering most Canadian and US
 * jurisdictions expect, and the ordering QuickBooks uses for a document-level
 * discount.
 */
export function invoiceTotals(invoice: Invoice, customer?: Customer): InvoiceTotals {
  const subtotal = round2(invoice.lines.reduce((sum, l) => sum + lineAmount(l), 0))
  const discount = round2((subtotal * (invoice.discountPct || 0)) / 100)
  const discountFactor = subtotal > 0 ? (subtotal - discount) / subtotal : 1

  const taxableSubtotal = round2(
    invoice.lines.filter((l) => l.taxable).reduce((sum, l) => sum + lineAmount(l), 0),
  )
  const taxableBase = customer?.taxExempt ? 0 : round2(taxableSubtotal * discountFactor)
  const tax = round2((taxableBase * (invoice.taxRate || 0)) / 100)
  const total = round2(subtotal - discount + tax)
  const cost = round2(invoice.lines.reduce((sum, l) => sum + lineCost(l), 0))
  const revenue = round2(subtotal - discount)

  return {
    subtotal,
    discount,
    taxableBase,
    tax,
    total,
    cost,
    grossProfit: round2(revenue - cost),
    marginPct: marginPct(revenue, cost),
  }
}

export const amountPaid = (invoiceId: string, payments: Payment[]): number =>
  round2(payments.filter((p) => p.invoiceId === invoiceId).reduce((sum, p) => sum + p.amount, 0))

export function balanceDue(invoice: Invoice, payments: Payment[], customer?: Customer): number {
  if (invoice.void) return 0
  return round2(invoiceTotals(invoice, customer).total - amountPaid(invoice.id, payments))
}

export function invoiceStatus(
  invoice: Invoice,
  payments: Payment[],
  customer?: Customer,
  asOf: string = today(),
): InvoiceStatus {
  if (invoice.void) return 'void'
  if (invoice.draft) return 'draft'
  const total = invoiceTotals(invoice, customer).total
  const paid = amountPaid(invoice.id, payments)
  if (paid >= total - 0.005 && total > 0) return 'paid'
  if (paid > 0.005) return 'partial'
  if (invoice.dueDate && invoice.dueDate < asOf) return 'overdue'
  return 'open'
}

/**
 * Past its due date with money still owing. Distinct from the `overdue` status,
 * which yields to `partial` for labelling — a part-paid late invoice is still
 * late money, and the A/R figures have to count it.
 */
export function isOverdue(
  invoice: Invoice,
  payments: Payment[],
  customer?: Customer,
  asOf: string = today(),
): boolean {
  if (invoice.draft || invoice.void) return false
  if (!invoice.dueDate || invoice.dueDate >= asOf) return false
  return balanceDue(invoice, payments, customer) > 0.005
}

export const STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: 'Draft',
  open: 'Open',
  partial: 'Partially paid',
  paid: 'Paid',
  overdue: 'Overdue',
  void: 'Void',
}

/** A/R aging buckets, oldest-first, the way a collections call reads them. */
export const AGING_BUCKETS = ['Current', '1–30', '31–60', '61–90', '90+'] as const
export type AgingBucket = (typeof AGING_BUCKETS)[number]

export function agingBucket(dueDate: string, asOf: string = today()): AgingBucket {
  if (!dueDate || dueDate >= asOf) return 'Current'
  const daysLate = Math.round(
    (new Date(`${asOf}T00:00:00`).getTime() - new Date(`${dueDate}T00:00:00`).getTime()) / 864e5,
  )
  if (daysLate <= 30) return '1–30'
  if (daysLate <= 60) return '31–60'
  if (daysLate <= 90) return '61–90'
  return '90+'
}
