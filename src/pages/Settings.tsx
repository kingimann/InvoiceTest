import { useRef, useState } from 'react'
import { parseNumber } from '../lib/money'
import type { AppState } from '../lib/types'
import { useApp } from '../store/AppStore'
import { usePriceFeed } from '../store/PriceFeed'
import {
  Badge,
  Banner,
  Card,
  Checkbox,
  PageHead,
  SelectField,
  TextField,
} from '../components/ui'

export default function Settings() {
  const { state, actions } = useApp()
  const { suppliers, refreshSuppliers, enabled, setEnabled, status, statusMessage } = usePriceFeed()
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const settings = state.settings
  const company = settings.company

  // The hosted demo runs in a sandbox that can't save files, so there the same
  // button puts the book on the clipboard instead of handing over a download.
  const canDownload = !import.meta.env.VITE_STANDALONE

  const exportBook = async () => {
    setError(null)
    const json = JSON.stringify(state, null, 2)

    if (!canDownload) {
      try {
        await navigator.clipboard.writeText(json)
        setNotice('Book copied to the clipboard as JSON — paste it into a file to keep it.')
      } catch {
        setError('This browser blocked clipboard access. Run the app locally to export a file.')
      }
      return
    }

    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `ledgerline-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    URL.revokeObjectURL(url)
  }

  const importBook = async (file: File) => {
    setError(null)
    setNotice(null)
    try {
      const parsed = JSON.parse(await file.text()) as AppState
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.invoices)) {
        throw new Error('That file does not look like a Ledgerline export.')
      }
      actions.replaceState(parsed)
      setNotice(`Imported ${parsed.invoices.length} invoices and ${parsed.customers?.length ?? 0} customers.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed.')
    }
  }

  return (
    <>
      <PageHead title="Settings" subtitle="Company details, tax defaults, supplier connections and your data." />

      {notice && <Banner tone="info">{notice}</Banner>}
      {error && <Banner tone="danger">{error}</Banner>}

      <div className="grid cols-2">
        <Card title="Company" subtitle="Printed at the top of every invoice." bodyClass="tight">
          <div className="stack sm" style={{ padding: '12px 0' }}>
            <TextField
              label="Business name"
              value={company.name}
              onChange={(name) =>
                actions.updateSettings({ company: { ...company, name } })
              }
            />
            <div className="field-row">
              <TextField
                label="Email"
                value={company.email}
                onChange={(email) => actions.updateSettings({ company: { ...company, email } })}
              />
              <TextField
                label="Phone"
                value={company.phone}
                onChange={(phone) => actions.updateSettings({ company: { ...company, phone } })}
              />
            </div>
            <div className="field-row">
              <TextField
                label="Address"
                value={company.address.line1}
                onChange={(line1) =>
                  actions.updateSettings({
                    company: { ...company, address: { ...company.address, line1 } },
                  })
                }
              />
              <TextField
                label="Unit"
                value={company.address.line2}
                onChange={(line2) =>
                  actions.updateSettings({
                    company: { ...company, address: { ...company.address, line2 } },
                  })
                }
              />
            </div>
            <div className="field-row">
              <TextField
                label="City"
                value={company.address.city}
                onChange={(city) =>
                  actions.updateSettings({
                    company: { ...company, address: { ...company.address, city } },
                  })
                }
              />
              <TextField
                label="Province"
                value={company.address.region}
                onChange={(region) =>
                  actions.updateSettings({
                    company: { ...company, address: { ...company.address, region } },
                  })
                }
              />
              <TextField
                label="Postal code"
                value={company.address.postal}
                onChange={(postal) =>
                  actions.updateSettings({
                    company: { ...company, address: { ...company.address, postal } },
                  })
                }
              />
            </div>
            <TextField
              label="Business / tax number"
              value={company.businessNumber}
              onChange={(businessNumber) =>
                actions.updateSettings({ company: { ...company, businessNumber } })
              }
            />
          </div>
        </Card>

        <div className="stack">
          <Card title="Invoicing defaults" bodyClass="tight">
            <div className="stack sm" style={{ padding: '12px 0' }}>
              <div className="field-row">
                <TextField
                  label="Currency code"
                  value={settings.currency}
                  onChange={(currency) => actions.updateSettings({ currency: currency.toUpperCase() })}
                />
                <TextField
                  label="Tax label"
                  value={settings.taxLabel}
                  onChange={(taxLabel) => actions.updateSettings({ taxLabel })}
                />
                <TextField
                  label="Tax rate %"
                  type="number"
                  step="0.5"
                  value={settings.taxRate}
                  onChange={(value) => actions.updateSettings({ taxRate: parseNumber(value) })}
                />
              </div>
              <div className="field-row">
                <SelectField
                  label="Default terms"
                  value={settings.defaultTerms}
                  onChange={(defaultTerms) => actions.updateSettings({ defaultTerms })}
                  options={['Due on receipt', 'Net 15', 'Net 30', 'Net 45', 'Net 60'].map((t) => ({
                    value: t,
                    label: t,
                  }))}
                />
                <TextField
                  label="Invoice prefix"
                  value={settings.invoicePrefix}
                  onChange={(invoicePrefix) => actions.updateSettings({ invoicePrefix })}
                />
                <TextField
                  label="Next invoice number"
                  type="number"
                  value={settings.nextInvoiceNumber}
                  onChange={(value) =>
                    actions.updateSettings({ nextInvoiceNumber: Math.max(1, parseNumber(value)) })
                  }
                />
              </div>
              <TextField
                label="Default markup % on supplier items"
                type="number"
                step="5"
                value={settings.defaultMarkupPct}
                onChange={(value) =>
                  actions.updateSettings({ defaultMarkupPct: parseNumber(value) })
                }
                hint="Used when you add a catalogue SKU to your price list."
              />
            </div>
          </Card>

          <Card
            title="Supplier connections"
            subtitle={statusMessage}
            actions={
              <button type="button" className="btn sm" onClick={() => void refreshSuppliers()}>
                Refresh
              </button>
            }
            bodyClass="tight"
          >
            <div className="stack sm" style={{ padding: '12px 0' }}>
              {suppliers.map((supplier) => (
                <div key={supplier.id} className="split">
                  <div>
                    <div className="strong">{supplier.name}</div>
                    <div className="tiny muted">
                      {supplier.region} · {supplier.currency} · {supplier.cachedEntries} cached
                      lookups · {supplier.rateLimit.usedLastMinute}/{supplier.rateLimit.perMinute}{' '}
                      requests used this minute
                    </div>
                  </div>
                  <div className="right">
                    <Badge tone={supplier.live ? 'ok' : 'warn'} dot>
                      {supplier.live ? 'live credentials' : 'demo catalogue'}
                    </Badge>
                  </div>
                </div>
              ))}
              {!suppliers.length && (
                <Banner tone="warn">
                  The supplier service isn't answering. Start it with <code>npm run dev:server</code>.
                </Banner>
              )}
              <SelectField
                label="Supplier used for new item links"
                value={settings.defaultSupplierId}
                onChange={(defaultSupplierId) => actions.updateSettings({ defaultSupplierId })}
                options={
                  suppliers.length
                    ? suppliers.map((s) => ({ value: s.id, label: s.name }))
                    : [{ value: settings.defaultSupplierId, label: settings.defaultSupplierId }]
                }
              />
              <Checkbox
                label={`Keep the live price feed running (currently ${status})`}
                checked={enabled}
                onChange={setEnabled}
              />
              <div className="tiny faint">
                API credentials live in the server's <code>.env</code> — they are never sent to the
                browser.
              </div>
            </div>
          </Card>
        </div>
      </div>

      <Card
        title="Opening balances"
        subtitle="What the business already had on the day this book starts. Posted against opening equity so the balance sheet balances from day one."
        bodyClass="tight"
      >
        <div className="field-row" style={{ padding: '12px 0' }}>
          <TextField
            label="Book start date"
            type="date"
            value={settings.openingBalances.date}
            onChange={(date) =>
              actions.updateSettings({
                openingBalances: { ...settings.openingBalances, date },
              })
            }
          />
          <TextField
            label="Cash in the bank"
            type="number"
            step="0.01"
            value={settings.openingBalances.bank}
            onChange={(value) =>
              actions.updateSettings({
                openingBalances: { ...settings.openingBalances, bank: parseNumber(value) },
              })
            }
          />
          <TextField
            label="Inventory on hand (at cost)"
            type="number"
            step="0.01"
            value={settings.openingBalances.inventory}
            onChange={(value) =>
              actions.updateSettings({
                openingBalances: { ...settings.openingBalances, inventory: parseNumber(value) },
              })
            }
          />
        </div>
      </Card>

      <Card
        title="Your data"
        subtitle={
          canDownload
            ? 'Everything is stored in this browser. Export before you clear it.'
            : 'Everything is stored in this browser. The hosted demo cannot save files, so export copies to the clipboard.'
        }
        bodyClass="tight"
      >
        <div className="toolbar" style={{ padding: '12px 0' }}>
          <button type="button" className="btn" onClick={() => void exportBook()}>
            {canDownload ? 'Export book (JSON)' : 'Copy book as JSON'}
          </button>
          <button type="button" className="btn" onClick={() => fileInput.current?.click()}>
            Import book
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void importBook(file)
              e.target.value = ''
            }}
          />
          <button
            type="button"
            className="btn"
            onClick={() => {
              if (confirm('Replace everything with the sample book?')) {
                actions.resetToSample()
                setNotice('Sample book restored.')
              }
            }}
          >
            Load sample book
          </button>
          <button
            type="button"
            className="btn danger right"
            onClick={() => {
              if (confirm('Delete every customer, invoice, item and expense? This cannot be undone.')) {
                actions.clearBook()
                setNotice('Book cleared.')
              }
            }}
          >
            Clear everything
          </button>
        </div>
      </Card>
    </>
  )
}
