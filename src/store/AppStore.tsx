import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { ReactNode } from 'react'
import { newId, today } from '../lib/id'
import { round2, priceFromCost } from '../lib/money'
import { emptyState, seedState } from '../lib/seed'
import type {
  AppState,
  Customer,
  Expense,
  ID,
  Invoice,
  Item,
  Payment,
  Settings,
  SupplierProduct,
  Vendor,
} from '../lib/types'

const STORAGE_KEY = 'ledgerline.book.v1'

function loadState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return seedState()
    const parsed = JSON.parse(raw) as AppState
    // Merge over an empty book so a state file written by an older build still
    // opens instead of crashing on a missing collection.
    return { ...emptyState(), ...parsed, settings: { ...emptyState().settings, ...parsed.settings } }
  } catch {
    return seedState()
  }
}

const upsert = <T extends { id: ID }>(list: T[], entity: T): T[] => {
  const index = list.findIndex((e) => e.id === entity.id)
  if (index === -1) return [...list, entity]
  const next = list.slice()
  next[index] = entity
  return next
}

export interface AppActions {
  saveCustomer: (customer: Customer) => void
  deleteCustomer: (id: ID) => void
  saveVendor: (vendor: Vendor) => void
  deleteVendor: (id: ID) => void
  saveItem: (item: Item) => void
  deleteItem: (id: ID) => void
  /** Write a freshly quoted supplier cost onto an item, re-pricing if asked. */
  applySupplierCost: (
    itemId: ID,
    update: { cost: number; currency: string; qtyAvailable: number | null },
  ) => void
  itemFromSupplierProduct: (product: SupplierProduct, supplierId: string, currency: string) => Item
  saveInvoice: (invoice: Invoice) => void
  deleteInvoice: (id: ID) => void
  setInvoiceVoid: (id: ID, isVoid: boolean) => void
  issueInvoice: (id: ID) => void
  reserveInvoiceNumber: () => string
  savePayment: (payment: Payment) => void
  deletePayment: (id: ID) => void
  saveExpense: (expense: Expense) => void
  deleteExpense: (id: ID) => void
  updateSettings: (patch: Partial<Settings>) => void
  replaceState: (state: AppState) => void
  resetToSample: () => void
  clearBook: () => void
}

interface AppContextValue {
  state: AppState
  actions: AppActions
}

const AppContext = createContext<AppContextValue | null>(null)

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(loadState)
  const stateRef = useRef(state)
  stateRef.current = state

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
    } catch {
      // Quota exceeded or storage disabled — the session still works in memory.
    }
  }, [state])

  const patch = useCallback((updater: (current: AppState) => AppState) => {
    setState((current) => updater(current))
  }, [])

  const actions = useMemo<AppActions>(() => {
    return {
      saveCustomer: (customer) =>
        patch((s) => ({ ...s, customers: upsert(s.customers, customer) })),
      deleteCustomer: (id) =>
        patch((s) => ({ ...s, customers: s.customers.filter((c) => c.id !== id) })),

      saveVendor: (vendor) => patch((s) => ({ ...s, vendors: upsert(s.vendors, vendor) })),
      deleteVendor: (id) =>
        patch((s) => ({
          ...s,
          vendors: s.vendors.filter((v) => v.id !== id),
          expenses: s.expenses.map((e) => (e.vendorId === id ? { ...e, vendorId: null } : e)),
        })),

      saveItem: (item) => patch((s) => ({ ...s, items: upsert(s.items, item) })),
      deleteItem: (id) => patch((s) => ({ ...s, items: s.items.filter((i) => i.id !== id) })),

      applySupplierCost: (itemId, update) =>
        patch((s) => ({
          ...s,
          items: s.items.map((item) => {
            if (item.id !== itemId || !item.supplier) return item
            const cost = round2(update.cost)
            return {
              ...item,
              cost,
              unitPrice: item.autoPrice ? priceFromCost(cost, item.markupPct) : item.unitPrice,
              supplier: {
                ...item.supplier,
                cost,
                currency: update.currency,
                qtyAvailable: update.qtyAvailable,
                syncedAt: new Date().toISOString(),
              },
            }
          }),
        })),

      itemFromSupplierProduct: (product, supplierId, currency) => {
        const markupPct = stateRef.current.settings.defaultMarkupPct
        return {
          id: newId('itm'),
          sku: product.sku,
          name: [product.brand, product.styleName, product.color, product.size]
            .filter(Boolean)
            .join(' · '),
          description: product.title ?? '',
          type: 'inventory',
          unitPrice: priceFromCost(product.cost, markupPct),
          cost: round2(product.cost),
          taxable: true,
          markupPct,
          autoPrice: true,
          supplier: {
            supplierId,
            sku: product.sku,
            cost: round2(product.cost),
            currency,
            syncedAt: new Date().toISOString(),
            qtyAvailable: product.qty,
          },
          createdAt: new Date().toISOString(),
        }
      },

      saveInvoice: (invoice) => patch((s) => ({ ...s, invoices: upsert(s.invoices, invoice) })),
      deleteInvoice: (id) =>
        patch((s) => ({
          ...s,
          invoices: s.invoices.filter((i) => i.id !== id),
          payments: s.payments.filter((p) => p.invoiceId !== id),
        })),
      setInvoiceVoid: (id, isVoid) =>
        patch((s) => ({
          ...s,
          invoices: s.invoices.map((i) => (i.id === id ? { ...i, void: isVoid } : i)),
        })),
      issueInvoice: (id) =>
        patch((s) => ({
          ...s,
          invoices: s.invoices.map((i) => (i.id === id ? { ...i, draft: false } : i)),
        })),

      reserveInvoiceNumber: () => {
        const { invoicePrefix, nextInvoiceNumber } = stateRef.current.settings
        const number = `${invoicePrefix}${nextInvoiceNumber}`
        patch((s) => ({
          ...s,
          settings: { ...s.settings, nextInvoiceNumber: s.settings.nextInvoiceNumber + 1 },
        }))
        return number
      },

      savePayment: (payment) => patch((s) => ({ ...s, payments: upsert(s.payments, payment) })),
      deletePayment: (id) =>
        patch((s) => ({ ...s, payments: s.payments.filter((p) => p.id !== id) })),

      saveExpense: (expense) => patch((s) => ({ ...s, expenses: upsert(s.expenses, expense) })),
      deleteExpense: (id) =>
        patch((s) => ({ ...s, expenses: s.expenses.filter((e) => e.id !== id) })),

      updateSettings: (settingsPatch) =>
        patch((s) => ({ ...s, settings: { ...s.settings, ...settingsPatch } })),

      replaceState: (next) => setState({ ...emptyState(), ...next }),
      resetToSample: () => setState(seedState()),
      clearBook: () => setState(emptyState()),
    }
  }, [patch])

  const value = useMemo(() => ({ state, actions }), [state, actions])
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used inside <AppProvider>')
  return ctx
}

export const useSettings = (): Settings => useApp().state.settings

/** Convenience: an empty invoice wired to the book's defaults. */
export function blankInvoice(state: AppState, customerId = ''): Invoice {
  return {
    id: newId('inv'),
    number: `${state.settings.invoicePrefix}${state.settings.nextInvoiceNumber}`,
    customerId,
    issueDate: today(),
    dueDate: today(),
    terms: state.settings.defaultTerms,
    poNumber: '',
    lines: [],
    taxRate: state.settings.taxRate,
    discountPct: 0,
    notes: '',
    memo: '',
    draft: true,
    void: false,
    createdAt: new Date().toISOString(),
  }
}
