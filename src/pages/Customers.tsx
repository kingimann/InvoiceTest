import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { balanceDue, invoiceStatus } from '../lib/calc'
import { newId } from '../lib/id'
import { formatMoney } from '../lib/money'
import { blankAddress } from '../lib/seed'
import type { Customer } from '../lib/types'
import { useApp } from '../store/AppStore'
import {
  Card,
  Checkbox,
  EmptyState,
  Modal,
  PageHead,
  SearchInput,
  TextField,
} from '../components/ui'

const emptyCustomer = (): Customer => ({
  id: newId('cus'),
  name: '',
  company: '',
  email: '',
  phone: '',
  address: blankAddress(),
  taxExempt: false,
  notes: '',
  createdAt: new Date().toISOString(),
})

export default function Customers() {
  const { state, actions } = useApp()
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<Customer | null>(null)
  const currency = state.settings.currency

  const rows = useMemo(() => {
    const term = query.trim().toLowerCase()
    return state.customers
      .map((customer) => {
        const invoices = state.invoices.filter((i) => i.customerId === customer.id && !i.draft)
        const outstanding = invoices.reduce(
          (sum, invoice) => sum + balanceDue(invoice, state.payments, customer),
          0,
        )
        const overdue = invoices.some(
          (invoice) => invoiceStatus(invoice, state.payments, customer) === 'overdue',
        )
        return { customer, invoiceCount: invoices.length, outstanding, overdue }
      })
      .filter(({ customer }) =>
        term
          ? [customer.name, customer.company, customer.email].join(' ').toLowerCase().includes(term)
          : true,
      )
      .sort((a, b) => b.outstanding - a.outstanding || a.customer.name.localeCompare(b.customer.name))
  }, [state.customers, state.invoices, state.payments, query])

  const save = () => {
    if (!editing) return
    if (!editing.name.trim() && !editing.company.trim()) return
    actions.saveCustomer({ ...editing, name: editing.name.trim() || editing.company.trim() })
    setEditing(null)
  }

  return (
    <>
      <PageHead
        title="Customers"
        subtitle="Everyone you bill, with what they still owe you."
        actions={
          <button type="button" className="btn primary" onClick={() => setEditing(emptyCustomer())}>
            New customer
          </button>
        }
      />

      <Card bodyClass="tight">
        <div className="toolbar" style={{ padding: '6px 0 12px' }}>
          <SearchInput value={query} onChange={setQuery} placeholder="Search by name, company or email…" />
        </div>
        <div className="table-wrap">
          <table className="grid-table">
            <thead>
              <tr>
                <th>Customer</th>
                <th>Contact</th>
                <th className="num">Invoices</th>
                <th className="num">Outstanding</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map(({ customer, invoiceCount, outstanding, overdue }) => (
                <tr key={customer.id}>
                  <td>
                    <div className="strong">{customer.name}</div>
                    {customer.company && <div className="tiny muted">{customer.company}</div>}
                  </td>
                  <td>
                    <div className="tiny">{customer.email || '—'}</div>
                    <div className="tiny muted">{customer.phone}</div>
                  </td>
                  <td className="num">{invoiceCount}</td>
                  <td className="num" style={overdue ? { color: 'var(--danger)' } : undefined}>
                    {formatMoney(outstanding, currency)}
                  </td>
                  <td className="num nowrap">
                    <Link className="btn sm" to={`/invoices/new?customer=${customer.id}`}>
                      Invoice
                    </Link>{' '}
                    <button type="button" className="btn sm" onClick={() => setEditing(customer)}>
                      Edit
                    </button>
                  </td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={5}>
                    <EmptyState title="No customers yet">
                      Add one to start invoicing.
                    </EmptyState>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {editing && (
        <Modal
          title={state.customers.some((c) => c.id === editing.id) ? 'Edit customer' : 'New customer'}
          onClose={() => setEditing(null)}
          footer={
            <>
              {state.customers.some((c) => c.id === editing.id) && (
                <button
                  type="button"
                  className="btn danger"
                  onClick={() => {
                    actions.deleteCustomer(editing.id)
                    setEditing(null)
                  }}
                >
                  Delete
                </button>
              )}
              <button type="button" className="btn" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button type="button" className="btn primary" onClick={save}>
                Save customer
              </button>
            </>
          }
        >
          <div className="field-row">
            <TextField
              label="Contact name"
              value={editing.name}
              onChange={(name) => setEditing({ ...editing, name })}
            />
            <TextField
              label="Company"
              value={editing.company}
              onChange={(company) => setEditing({ ...editing, company })}
            />
          </div>
          <div className="field-row">
            <TextField
              label="Email"
              type="email"
              value={editing.email}
              onChange={(email) => setEditing({ ...editing, email })}
            />
            <TextField
              label="Phone"
              value={editing.phone}
              onChange={(phone) => setEditing({ ...editing, phone })}
            />
          </div>
          <div className="field-row">
            <TextField
              label="Address"
              value={editing.address.line1}
              onChange={(line1) =>
                setEditing({ ...editing, address: { ...editing.address, line1 } })
              }
            />
            <TextField
              label="Suite / unit"
              value={editing.address.line2}
              onChange={(line2) =>
                setEditing({ ...editing, address: { ...editing.address, line2 } })
              }
            />
          </div>
          <div className="field-row">
            <TextField
              label="City"
              value={editing.address.city}
              onChange={(city) => setEditing({ ...editing, address: { ...editing.address, city } })}
            />
            <TextField
              label="Province / state"
              value={editing.address.region}
              onChange={(region) =>
                setEditing({ ...editing, address: { ...editing.address, region } })
              }
            />
            <TextField
              label="Postal code"
              value={editing.address.postal}
              onChange={(postal) =>
                setEditing({ ...editing, address: { ...editing.address, postal } })
              }
            />
          </div>
          <Checkbox
            label="Tax exempt (no sales tax on this customer's invoices)"
            checked={editing.taxExempt}
            onChange={(taxExempt) => setEditing({ ...editing, taxExempt })}
          />
          <div className="field">
            <label>Notes</label>
            <textarea
              value={editing.notes}
              onChange={(e) => setEditing({ ...editing, notes: e.target.value })}
            />
          </div>
        </Modal>
      )}
    </>
  )
}
