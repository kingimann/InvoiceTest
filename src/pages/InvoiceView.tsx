import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import StatusBadge from '../components/StatusBadge'
import { amountPaid, balanceDue, invoiceStatus, invoiceTotals, lineAmount } from '../lib/calc'
import { formatDate, newId, today } from '../lib/id'
import { formatMoney, formatPercent, parseNumber, round2 } from '../lib/money'
import type { Payment, PaymentMethod } from '../lib/types'
import { useApp } from '../store/AppStore'
import { Banner, Card, Modal, PageHead, SelectField, TextField } from '../components/ui'

const METHODS: Array<{ value: PaymentMethod; label: string }> = [
  { value: 'etransfer', label: 'e-Transfer' },
  { value: 'cheque', label: 'Cheque' },
  { value: 'card', label: 'Card' },
  { value: 'cash', label: 'Cash' },
  { value: 'ach', label: 'ACH / EFT' },
  { value: 'other', label: 'Other' },
]

export default function InvoiceView() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { state, actions } = useApp()
  const currency = state.settings.currency

  const invoice = state.invoices.find((i) => i.id === id)
  const customer = state.customers.find((c) => c.id === invoice?.customerId)
  const [payment, setPayment] = useState<Payment | null>(null)

  const totals = useMemo(
    () => (invoice ? invoiceTotals(invoice, customer) : null),
    [invoice, customer],
  )

  if (!invoice || !totals) {
    return (
      <>
        <PageHead title="Invoice not found" />
        <Banner tone="warn">
          That invoice no longer exists. <Link to="/invoices">Back to invoices</Link>.
        </Banner>
      </>
    )
  }

  const status = invoiceStatus(invoice, state.payments, customer)
  const paid = amountPaid(invoice.id, state.payments)
  const balance = balanceDue(invoice, state.payments, customer)
  const invoicePayments = state.payments
    .filter((p) => p.invoiceId === invoice.id)
    .sort((a, b) => (a.date < b.date ? 1 : -1))
  const company = state.settings.company

  const startPayment = () =>
    setPayment({
      id: newId('pay'),
      invoiceId: invoice.id,
      date: today(),
      amount: round2(balance),
      method: 'etransfer',
      reference: '',
      createdAt: new Date().toISOString(),
    })

  return (
    <>
      <PageHead
        title={invoice.number}
        subtitle={
          <span className="split">
            <StatusBadge status={status} />
            <span>
              {formatMoney(totals.total, currency)} total ·{' '}
              {formatMoney(balance, currency)} outstanding
            </span>
          </span>
        }
        actions={
          <>
            <button type="button" className="btn" onClick={() => window.print()}>
              Print / PDF
            </button>
            <Link className="btn" to={`/invoices/${invoice.id}/edit`}>
              Edit
            </Link>
            {invoice.draft && (
              <button
                type="button"
                className="btn"
                onClick={() => actions.issueInvoice(invoice.id)}
              >
                Issue invoice
              </button>
            )}
            {!invoice.void && balance > 0.005 && !invoice.draft && (
              <button type="button" className="btn primary" onClick={startPayment}>
                Record payment
              </button>
            )}
          </>
        }
      />

      {invoice.draft && (
        <Banner tone="warn">
          This is a draft. It isn't in the books and doesn't appear in the reports until you issue it.
        </Banner>
      )}
      {invoice.void && <Banner tone="danger">This invoice is void.</Banner>}
      {invoice.memo && (
        <Banner tone="default">
          <strong>Internal memo:</strong>&nbsp;{invoice.memo}
        </Banner>
      )}

      <div className="grid side">
        <article className="doc">
          <header className="doc-head">
            <div>
              <div className="co-name">{company.name}</div>
              <address>
                {company.address.line1}
                {company.address.line2 && (
                  <>
                    <br />
                    {company.address.line2}
                  </>
                )}
                <br />
                {company.address.city}, {company.address.region} {company.address.postal}
                <br />
                {company.email}
                {company.phone && (
                  <>
                    <br />
                    {company.phone}
                  </>
                )}
                {company.businessNumber && (
                  <>
                    <br />
                    Business no. {company.businessNumber}
                  </>
                )}
              </address>
            </div>
            <div style={{ textAlign: 'right' }}>
              <h2 className="doc-title">Invoice</h2>
              <div className="meta">
                <span className="k">Invoice</span>
                <span>{invoice.number}</span>
                <span className="k">Issued</span>
                <span>{formatDate(invoice.issueDate)}</span>
                <span className="k">Due</span>
                <span>{formatDate(invoice.dueDate)}</span>
                <span className="k">Terms</span>
                <span>{invoice.terms}</span>
                {invoice.poNumber && (
                  <>
                    <span className="k">PO</span>
                    <span>{invoice.poNumber}</span>
                  </>
                )}
              </div>
              {status === 'paid' && (
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
                  <div className="paid-stamp">Paid</div>
                </div>
              )}
            </div>
          </header>

          <div style={{ marginTop: 26 }}>
            <div className="k tiny faint">Bill to</div>
            <address style={{ marginTop: 4 }}>
              <strong style={{ color: 'var(--ink)' }}>{customer?.company || customer?.name}</strong>
              {customer?.company && customer?.name && (
                <>
                  <br />
                  {customer.name}
                </>
              )}
              {customer?.address.line1 && (
                <>
                  <br />
                  {customer.address.line1}
                </>
              )}
              {customer?.address.city && (
                <>
                  <br />
                  {customer.address.city}, {customer.address.region} {customer.address.postal}
                </>
              )}
              {customer?.email && (
                <>
                  <br />
                  {customer.email}
                </>
              )}
            </address>
          </div>

          <table>
            <thead>
              <tr>
                <th>Description</th>
                <th className="num">Qty</th>
                <th className="num">Rate</th>
                <th className="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              {invoice.lines.map((line) => (
                <tr key={line.id}>
                  <td>
                    {line.description}
                    {line.supplierSku && (
                      <div className="tiny faint mono">{line.supplierSku}</div>
                    )}
                  </td>
                  <td className="num">{line.qty}</td>
                  <td className="num">{formatMoney(line.unitPrice, currency)}</td>
                  <td className="num">{formatMoney(lineAmount(line), currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="totals" style={{ marginTop: 18 }}>
            <div className="row">
              <span>Subtotal</span>
              <span className="num">{formatMoney(totals.subtotal, currency)}</span>
            </div>
            {totals.discount > 0 && (
              <div className="row">
                <span>Discount ({invoice.discountPct}%)</span>
                <span className="num">−{formatMoney(totals.discount, currency)}</span>
              </div>
            )}
            <div className="row">
              <span>
                {state.settings.taxLabel} {invoice.taxRate}%
              </span>
              <span className="num">{formatMoney(totals.tax, currency)}</span>
            </div>
            <div className="row grand">
              <span>Total</span>
              <span className="num">{formatMoney(totals.total, currency)}</span>
            </div>
            {paid > 0 && (
              <>
                <div className="row">
                  <span>Paid to date</span>
                  <span className="num">−{formatMoney(paid, currency)}</span>
                </div>
                <div className="row grand">
                  <span>Balance due</span>
                  <span className="num">{formatMoney(balance, currency)}</span>
                </div>
              </>
            )}
          </div>

          {invoice.notes && (
            <p className="muted" style={{ marginTop: 26, fontSize: 13 }}>
              {invoice.notes}
            </p>
          )}
          <p className="faint tiny" style={{ marginTop: 18 }}>
            Please include the invoice number with your payment. Thank you for your business.
          </p>
        </article>

        <div className="stack no-print">
          <Card title="Payments" bodyClass="tight">
            <div className="table-wrap">
              <table className="grid-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Method</th>
                    <th className="num">Amount</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {invoicePayments.map((p) => (
                    <tr key={p.id}>
                      <td className="nowrap">{formatDate(p.date)}</td>
                      <td>
                        <div>{METHODS.find((m) => m.value === p.method)?.label ?? p.method}</div>
                        {p.reference && <div className="tiny faint">{p.reference}</div>}
                      </td>
                      <td className="num">{formatMoney(p.amount, currency)}</td>
                      <td className="num">
                        <button
                          type="button"
                          className="btn sm ghost"
                          onClick={() => actions.deletePayment(p.id)}
                        >
                          ✕
                        </button>
                      </td>
                    </tr>
                  ))}
                  {!invoicePayments.length && (
                    <tr>
                      <td colSpan={4} className="tiny faint" style={{ padding: 14 }}>
                        Nothing received yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title="Profitability" bodyClass="tight">
            <div className="totals" style={{ padding: '12px 0', width: '100%' }}>
              <div className="row">
                <span className="muted">Revenue</span>
                <span className="num">
                  {formatMoney(totals.subtotal - totals.discount, currency)}
                </span>
              </div>
              <div className="row">
                <span className="muted">Cost of goods</span>
                <span className="num">{formatMoney(totals.cost, currency)}</span>
              </div>
              <div className="row grand">
                <span>Gross profit</span>
                <span className="num">{formatMoney(totals.grossProfit, currency)}</span>
              </div>
              <div className="row tiny">
                <span className="muted">Margin</span>
                <span
                  className="num"
                  style={totals.marginPct < 20 ? { color: 'var(--danger)' } : undefined}
                >
                  {formatPercent(totals.marginPct)}
                </span>
              </div>
            </div>
          </Card>

          <Card title="Actions" bodyClass="tight">
            <div className="stack sm" style={{ padding: '12px 0' }}>
              <button
                type="button"
                className="btn"
                onClick={() => actions.setInvoiceVoid(invoice.id, !invoice.void)}
              >
                {invoice.void ? 'Un-void invoice' : 'Void invoice'}
              </button>
              <button
                type="button"
                className="btn danger"
                onClick={() => {
                  actions.deleteInvoice(invoice.id)
                  navigate('/invoices')
                }}
              >
                Delete invoice
              </button>
            </div>
          </Card>
        </div>
      </div>

      {payment && (
        <Modal
          title="Record payment"
          onClose={() => setPayment(null)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setPayment(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={() => {
                  actions.savePayment({ ...payment, amount: round2(payment.amount) })
                  setPayment(null)
                }}
              >
                Save payment
              </button>
            </>
          }
        >
          <div className="field-row">
            <TextField
              label="Date"
              type="date"
              value={payment.date}
              onChange={(date) => setPayment({ ...payment, date })}
            />
            <TextField
              label="Amount"
              type="number"
              step="0.01"
              value={payment.amount}
              onChange={(value) => setPayment({ ...payment, amount: parseNumber(value) })}
              hint={`Balance due is ${formatMoney(balance, currency)}`}
            />
          </div>
          <div className="field-row">
            <SelectField
              label="Method"
              value={payment.method}
              onChange={(method) => setPayment({ ...payment, method })}
              options={METHODS}
            />
            <TextField
              label="Reference"
              value={payment.reference}
              onChange={(reference) => setPayment({ ...payment, reference })}
            />
          </div>
        </Modal>
      )}
    </>
  )
}
