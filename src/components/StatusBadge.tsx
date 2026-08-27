import { STATUS_LABELS } from '../lib/calc'
import type { InvoiceStatus } from '../lib/types'
import { Badge } from './ui'

const TONE: Record<InvoiceStatus, 'default' | 'ok' | 'warn' | 'danger' | 'info' | 'brand'> = {
  draft: 'default',
  open: 'info',
  partial: 'warn',
  paid: 'ok',
  overdue: 'danger',
  void: 'default',
}

export default function StatusBadge({ status }: { status: InvoiceStatus }) {
  return <Badge tone={TONE[status]}>{STATUS_LABELS[status]}</Badge>
}
