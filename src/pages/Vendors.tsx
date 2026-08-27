import { useMemo, useState } from 'react'
import { newId } from '../lib/id'
import { formatMoney } from '../lib/money'
import type { Vendor } from '../lib/types'
import { useApp } from '../store/AppStore'
import { usePriceFeed } from '../store/PriceFeed'
import { Badge, Card, EmptyState, Modal, PageHead, SelectField, TextField } from '../components/ui'

const emptyVendor = (): Vendor => ({
  id: newId('ven'),
  name: '',
  email: '',
  phone: '',
  supplierId: null,
  accountNumber: '',
  notes: '',
  createdAt: new Date().toISOString(),
})

export default function Vendors() {
  const { state, actions } = useApp()
  const { suppliers } = usePriceFeed()
  const [editing, setEditing] = useState<Vendor | null>(null)
  const currency = state.settings.currency

  const spendByVendor = useMemo(() => {
    const totals = new Map<string, number>()
    for (const expense of state.expenses) {
      if (!expense.vendorId) continue
      totals.set(
        expense.vendorId,
        (totals.get(expense.vendorId) ?? 0) + expense.amount + expense.taxAmount,
      )
    }
    return totals
  }, [state.expenses])

  const supplierOptions = [
    { value: '', label: 'Not connected — manual vendor' },
    ...suppliers.map((s) => ({ value: s.id, label: `${s.name} (${s.mode})` })),
  ]

  return (
    <>
      <PageHead
        title="Vendors"
        subtitle="Who you buy from. Connect a vendor to a supplier adapter to pull live pricing for it."
        actions={
          <button type="button" className="btn primary" onClick={() => setEditing(emptyVendor())}>
            New vendor
          </button>
        }
      />

      <Card bodyClass="tight">
        <div className="table-wrap">
          <table className="grid-table">
            <thead>
              <tr>
                <th>Vendor</th>
                <th>Contact</th>
                <th>Live pricing</th>
                <th className="num">Spend to date</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {state.vendors.map((vendor) => {
                const supplier = suppliers.find((s) => s.id === vendor.supplierId)
                return (
                  <tr key={vendor.id}>
                    <td>
                      <div className="strong">{vendor.name}</div>
                      {vendor.accountNumber && (
                        <div className="tiny muted mono">Acct {vendor.accountNumber}</div>
                      )}
                    </td>
                    <td className="tiny">
                      <div>{vendor.email || '—'}</div>
                      <div className="muted">{vendor.phone}</div>
                    </td>
                    <td>
                      {vendor.supplierId ? (
                        <Badge tone={supplier?.live ? 'ok' : 'warn'} dot>
                          {supplier ? `${supplier.name} · ${supplier.mode}` : vendor.supplierId}
                        </Badge>
                      ) : (
                        <span className="tiny faint">—</span>
                      )}
                    </td>
                    <td className="num">
                      {formatMoney(spendByVendor.get(vendor.id) ?? 0, currency)}
                    </td>
                    <td className="num">
                      <button type="button" className="btn sm" onClick={() => setEditing(vendor)}>
                        Edit
                      </button>
                    </td>
                  </tr>
                )
              })}
              {!state.vendors.length && (
                <tr>
                  <td colSpan={5}>
                    <EmptyState title="No vendors yet">
                      Add the distributors and subcontractors you buy from.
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
          title={state.vendors.some((v) => v.id === editing.id) ? 'Edit vendor' : 'New vendor'}
          onClose={() => setEditing(null)}
          footer={
            <>
              {state.vendors.some((v) => v.id === editing.id) && (
                <button
                  type="button"
                  className="btn danger"
                  onClick={() => {
                    actions.deleteVendor(editing.id)
                    setEditing(null)
                  }}
                >
                  Delete
                </button>
              )}
              <button type="button" className="btn" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={() => {
                  if (!editing.name.trim()) return
                  actions.saveVendor({ ...editing, name: editing.name.trim() })
                  setEditing(null)
                }}
              >
                Save vendor
              </button>
            </>
          }
        >
          <TextField
            label="Vendor name"
            value={editing.name}
            onChange={(name) => setEditing({ ...editing, name })}
          />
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
            <SelectField
              label="Live pricing adapter"
              value={editing.supplierId ?? ''}
              onChange={(supplierId) =>
                setEditing({ ...editing, supplierId: supplierId ? supplierId : null })
              }
              options={supplierOptions}
              hint="Adapters run on the server and hold their own API credentials."
            />
            <TextField
              label="Your account number"
              value={editing.accountNumber}
              onChange={(accountNumber) => setEditing({ ...editing, accountNumber })}
            />
          </div>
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
