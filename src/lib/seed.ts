import { ACCOUNTS } from './accounts'
import { addDays, newId, today } from './id'
import type { AppState, Settings } from './types'

const blankAddress = () => ({
  line1: '',
  line2: '',
  city: '',
  region: '',
  postal: '',
  country: 'Canada',
})

export const defaultSettings = (): Settings => ({
  company: {
    name: 'Northline Apparel Co.',
    email: 'billing@northlineapparel.ca',
    phone: '(905) 555-0142',
    address: {
      line1: '18 Foundry Street',
      line2: 'Unit 4',
      city: 'Hamilton',
      region: 'ON',
      postal: 'L8L 6R3',
      country: 'Canada',
    },
    businessNumber: '81234 5678 RT0001',
  },
  currency: 'CAD',
  taxLabel: 'HST',
  taxRate: 13,
  defaultTerms: 'Net 30',
  defaultMarkupPct: 65,
  invoicePrefix: 'INV-',
  nextInvoiceNumber: 1004,
  defaultSupplierId: 'ssactivewear',
  openingBalances: {
    date: `${new Date().getFullYear()}-01-01`,
    bank: 0,
    inventory: 0,
  },
})

/**
 * A first-run book with enough history that the reports say something. Wiping
 * it is one click in Settings.
 */
export function seedState(): AppState {
  const settings = defaultSettings()
  // The sample shop didn't start from nothing — it opened the year with cash in
  // the bank and blanks on the shelf.
  settings.openingBalances = {
    date: `${new Date().getFullYear()}-01-01`,
    bank: 6500,
    inventory: 2400,
  }
  const now = new Date().toISOString()
  const day = today()

  const customers = [
    {
      id: newId('cus'),
      name: 'Dana Whitfield',
      company: 'Ridgeway Brewing',
      email: 'dana@ridgewaybrewing.ca',
      phone: '(289) 555-0117',
      address: {
        line1: '442 Barton St E',
        line2: '',
        city: 'Hamilton',
        region: 'ON',
        postal: 'L8L 2Y5',
        country: 'Canada',
      },
      taxExempt: false,
      notes: 'Reorders staff tees every spring.',
      createdAt: now,
    },
    {
      id: newId('cus'),
      name: 'Marcus Oyelaran',
      company: 'Steeltown FC',
      email: 'marcus@steeltownfc.ca',
      phone: '(905) 555-0188',
      address: {
        line1: '75 Gage Ave N',
        line2: '',
        city: 'Hamilton',
        region: 'ON',
        postal: 'L8L 7A1',
        country: 'Canada',
      },
      taxExempt: false,
      notes: 'Purchase orders required on every invoice.',
      createdAt: now,
    },
    {
      id: newId('cus'),
      name: 'Priya Raman',
      company: 'Escarpment Outfitters',
      email: 'ap@escarpmentoutfitters.ca',
      phone: '(416) 555-0143',
      address: {
        line1: '1200 Bay St',
        line2: 'Suite 900',
        city: 'Toronto',
        region: 'ON',
        postal: 'M5R 2A5',
        country: 'Canada',
      },
      taxExempt: false,
      notes: '',
      createdAt: now,
    },
  ]

  const vendors = [
    {
      id: newId('ven'),
      name: 'S&S Activewear',
      email: 'service@ssactivewear.com',
      phone: '',
      supplierId: 'ssactivewear',
      accountNumber: '',
      notes: 'Blank apparel distributor. Live pricing wired up under Supplier Pricing.',
      createdAt: now,
    },
    {
      id: newId('ven'),
      name: 'Ink & Iron Screenprinting',
      email: 'orders@inkandiron.ca',
      phone: '(905) 555-0166',
      supplierId: null,
      accountNumber: 'NA-4417',
      notes: 'Decoration subcontractor.',
      createdAt: now,
    },
  ]

  const items = [
    {
      id: newId('itm'),
      sku: 'GIL-5000-BLK-L',
      name: 'Gildan 5000 Heavy Cotton Tee — Black / L',
      description: '5.3 oz. preshrunk cotton tee, decorated one colour front.',
      type: 'inventory' as const,
      unitPrice: 18.5,
      cost: 4.18,
      taxable: true,
      markupPct: 65,
      autoPrice: false,
      supplier: {
        supplierId: 'ssactivewear',
        sku: 'B007600006203',
        cost: 4.18,
        currency: 'CAD',
        syncedAt: null,
        qtyAvailable: null,
      },
      createdAt: now,
    },
    {
      id: newId('itm'),
      sku: 'BC-3001C-ATH-M',
      name: 'Bella+Canvas 3001C — Athletic Heather / M',
      description: 'Airlume combed ringspun cotton tee.',
      type: 'inventory' as const,
      unitPrice: 24,
      cost: 6.9,
      taxable: true,
      markupPct: 70,
      autoPrice: false,
      supplier: {
        supplierId: 'ssactivewear',
        sku: 'B010700008903',
        cost: 6.9,
        currency: 'CAD',
        syncedAt: null,
        qtyAvailable: null,
      },
      createdAt: now,
    },
    {
      id: newId('itm'),
      sku: 'SVC-SETUP',
      name: 'Screen setup — per colour',
      description: 'One-time screen and film setup charge per colour, per placement.',
      type: 'service' as const,
      unitPrice: 35,
      cost: 0,
      taxable: true,
      markupPct: 0,
      autoPrice: false,
      supplier: null,
      createdAt: now,
    },
    {
      id: newId('itm'),
      sku: 'SVC-PRINT',
      name: 'Screen print — 1 colour, 1 location',
      description: 'Per-garment print charge.',
      type: 'service' as const,
      unitPrice: 3.25,
      cost: 1.1,
      taxable: true,
      markupPct: 0,
      autoPrice: false,
      supplier: null,
      createdAt: now,
    },
  ]

  const line = (
    itemIndex: number,
    qty: number,
    unitPrice?: number,
  ) => ({
    id: newId('lin'),
    itemId: items[itemIndex].id,
    description: items[itemIndex].name,
    qty,
    unitPrice: unitPrice ?? items[itemIndex].unitPrice,
    cost: items[itemIndex].cost,
    taxable: items[itemIndex].taxable,
    supplierSku: items[itemIndex].supplier?.sku ?? null,
  })

  const invoices = [
    {
      id: newId('inv'),
      number: 'INV-1001',
      customerId: customers[0].id,
      issueDate: addDays(day, -52),
      dueDate: addDays(day, -22),
      terms: 'Net 30',
      poNumber: '',
      lines: [line(0, 48), line(3, 48), line(2, 2)],
      taxRate: settings.taxRate,
      discountPct: 0,
      notes: 'Staff tees, one-colour left chest.',
      memo: '',
      draft: false,
      void: false,
      createdAt: now,
    },
    {
      id: newId('inv'),
      number: 'INV-1002',
      customerId: customers[1].id,
      issueDate: addDays(day, -24),
      dueDate: addDays(day, 6),
      terms: 'Net 30',
      poNumber: 'SFC-2291',
      lines: [line(1, 120), line(3, 120, 2.9), line(2, 3)],
      taxRate: settings.taxRate,
      discountPct: 5,
      notes: 'Season kit — front and back print.',
      memo: '',
      draft: false,
      void: false,
      createdAt: now,
    },
    {
      id: newId('inv'),
      number: 'INV-1003',
      customerId: customers[2].id,
      issueDate: addDays(day, -6),
      dueDate: addDays(day, 9),
      terms: 'Net 15',
      poNumber: '',
      lines: [line(0, 24), line(1, 24)],
      taxRate: settings.taxRate,
      discountPct: 0,
      notes: '',
      memo: '',
      draft: false,
      void: false,
      createdAt: now,
    },
  ]

  const payments = [
    {
      id: newId('pay'),
      invoiceId: invoices[0].id,
      date: addDays(day, -30),
      amount: 900,
      method: 'etransfer' as const,
      reference: 'e-Transfer 4471',
      createdAt: now,
    },
    {
      id: newId('pay'),
      invoiceId: invoices[1].id,
      date: addDays(day, -10),
      amount: 1500,
      method: 'cheque' as const,
      reference: 'Cheque 2210',
      createdAt: now,
    },
  ]

  const expenses = [
    {
      id: newId('exp'),
      date: addDays(day, -40),
      vendorId: vendors[0].id,
      account: ACCOUNTS.inventoryPurchases,
      description: 'Blank restock — Gildan 5000 assorted',
      amount: 812.4,
      taxAmount: 105.61,
      method: 'card' as const,
      reference: 'SS-884210',
      createdAt: now,
    },
    {
      id: newId('exp'),
      date: addDays(day, -18),
      vendorId: vendors[1].id,
      account: '6500',
      description: 'Contract printing — Steeltown FC kit',
      amount: 348,
      taxAmount: 45.24,
      method: 'etransfer' as const,
      reference: '',
      createdAt: now,
    },
    {
      id: newId('exp'),
      date: addDays(day, -12),
      vendorId: null,
      account: '6100',
      description: 'Design software subscription',
      amount: 79.99,
      taxAmount: 10.4,
      method: 'card' as const,
      reference: '',
      createdAt: now,
    },
    {
      id: newId('exp'),
      date: addDays(day, -5),
      vendorId: null,
      account: '6000',
      description: 'Freight — inbound blanks',
      amount: 64.25,
      taxAmount: 8.35,
      method: 'card' as const,
      reference: '',
      createdAt: now,
    },
  ]

  return {
    version: 1,
    settings,
    customers,
    vendors,
    items,
    invoices,
    payments,
    expenses,
  }
}

export const emptyState = (): AppState => ({
  version: 1,
  settings: defaultSettings(),
  customers: [],
  vendors: [],
  items: [],
  invoices: [],
  payments: [],
  expenses: [],
})

export { blankAddress }
