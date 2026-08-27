export type ID = string
export type ISODate = string // YYYY-MM-DD

export interface Address {
  line1: string
  line2: string
  city: string
  region: string
  postal: string
  country: string
}

export interface Customer {
  id: ID
  name: string
  company: string
  email: string
  phone: string
  address: Address
  taxExempt: boolean
  notes: string
  createdAt: string
}

export interface Vendor {
  id: ID
  name: string
  email: string
  phone: string
  /** Set when this vendor is backed by a live supplier adapter on the server. */
  supplierId: string | null
  accountNumber: string
  notes: string
  createdAt: string
}

export type ItemType = 'inventory' | 'noninventory' | 'service'

export interface SupplierLink {
  supplierId: string
  sku: string
  /** Cost as of the last successful sync, in the supplier's currency. */
  cost: number
  currency: string
  syncedAt: string | null
  qtyAvailable: number | null
}

export interface Item {
  id: ID
  sku: string
  name: string
  description: string
  type: ItemType
  /** What you charge. */
  unitPrice: number
  /** What it costs you. Kept in sync from the supplier link when there is one. */
  cost: number
  taxable: boolean
  /** Percent markup used when re-pricing from a synced cost. */
  markupPct: number
  /** Re-price `unitPrice` automatically whenever a cost sync moves the cost. */
  autoPrice: boolean
  supplier: SupplierLink | null
  createdAt: string
}

export interface InvoiceLine {
  id: ID
  itemId: ID | null
  description: string
  qty: number
  unitPrice: number
  /** Snapshot of unit cost at the time the line was written — drives margin. */
  cost: number
  taxable: boolean
  supplierSku: string | null
}

export type InvoiceStatus = 'draft' | 'open' | 'partial' | 'paid' | 'overdue' | 'void'

export interface Invoice {
  id: ID
  number: string
  customerId: ID
  issueDate: ISODate
  dueDate: ISODate
  terms: string
  poNumber: string
  lines: InvoiceLine[]
  /** Percent, applied to the taxable subtotal. */
  taxRate: number
  /** Percent off the subtotal, applied before tax. */
  discountPct: number
  notes: string
  memo: string
  draft: boolean
  void: boolean
  createdAt: string
}

export type PaymentMethod = 'cash' | 'cheque' | 'card' | 'etransfer' | 'ach' | 'other'

export interface Payment {
  id: ID
  invoiceId: ID
  date: ISODate
  amount: number
  method: PaymentMethod
  reference: string
  createdAt: string
}

export interface Expense {
  id: ID
  date: ISODate
  vendorId: ID | null
  /** Chart-of-accounts code, e.g. '5000'. */
  account: string
  description: string
  amount: number
  taxAmount: number
  method: PaymentMethod
  reference: string
  createdAt: string
}

export interface CompanyProfile {
  name: string
  email: string
  phone: string
  address: Address
  businessNumber: string
}

export interface OpeningBalances {
  /** The day the book starts; postings before this date are your history. */
  date: ISODate
  bank: number
  inventory: number
}

export interface Settings {
  company: CompanyProfile
  currency: string
  taxLabel: string
  taxRate: number
  defaultTerms: string
  defaultMarkupPct: number
  invoicePrefix: string
  nextInvoiceNumber: number
  /** Which supplier adapter new item links default to. */
  defaultSupplierId: string
  openingBalances: OpeningBalances
}

export interface AppState {
  version: number
  settings: Settings
  customers: Customer[]
  vendors: Vendor[]
  items: Item[]
  invoices: Invoice[]
  payments: Payment[]
  expenses: Expense[]
}

/* ---------- Supplier feed shapes (mirror the server's normalised output) ---------- */

export interface SupplierStatus {
  id: string
  name: string
  live: boolean
  region: string
  currency: string
  mode: 'live' | 'demo'
  cachedEntries: number
  rateLimit: {
    perMinute: number
    usedLastMinute: number
    remainingLocal: number
    remainingReportedBySupplier: number | null
  }
}

export interface SupplierStyle {
  styleId: number | string | null
  partNumber: string | null
  brand: string
  styleName: string
  title: string
  description: string
  category: string
  image: string | null
  brandImage: string | null
  sustainable: boolean
}

export interface SupplierWarehouse {
  code: string
  qty: number
  closeout: boolean
  expectedInventory: number
}

export interface SupplierProduct {
  sku: string
  gtin: string
  styleId: number | string | null
  partNumber: string | null
  brand: string
  styleName: string
  title: string
  color: string
  colorCode: string
  size: string
  sizeCode: string
  cost: number
  piecePrice: number | null
  dozenPrice: number | null
  casePrice: number | null
  salePrice: number | null
  saleEndsAt: string | null
  mapPrice: number | null
  retailPrice: number | null
  caseQty: number | null
  unitWeight: number | null
  qty: number
  warehouses: SupplierWarehouse[]
  image: string | null
}

/* ---------- Price comparison across public websites ---------- */

export interface SourceStatus {
  id: string
  name: string
  origin: string
  currency: string
  strategy: 'shopify' | 'pages'
  enabled: boolean
  mode: 'scrape'
  priceKind: 'list'
  file: string
}

export interface CrawlerStatus {
  userAgent: string
  cachedPages: number
  hostsSeen: number
  blockedHosts: Array<{ host: string; reason: string }>
}

export interface ComparisonOffer {
  sourceId: string
  sourceName: string
  price: number
  currency: string
  /** 'account' is a real wholesale cost via an API; 'list' is a public shelf price. */
  priceKind: 'account' | 'list'
  sku: string
  url: string
  inStock: boolean | null
  fetchedAt: number
}

export interface ComparisonGroup {
  key: string
  label: string
  /** How the matcher tied these offers together. */
  confidence: 'high' | 'medium' | 'low'
  offers: ComparisonOffer[]
  cheapest: ComparisonOffer | null
  spread: number
  accountCost: ComparisonOffer | null
  sourceCount: number
}

export interface ComparisonNote {
  source: string
  level: 'info' | 'warn' | 'error'
  message: string
}

export interface PriceChange {
  sku: string
  previousCost: number | null
  cost: number
  salePrice: number | null
  qty: number
  brand: string
  styleName: string
  color: string
  size: string
}
