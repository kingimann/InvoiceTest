# Ledgerline

Small-business accounting — invoicing, payments, expenses, double-entry reports —
with **live distributor pricing** wired into the price list, built in React + TypeScript.

The pricing side is modelled on [S&S Activewear](https://en-ca.ssactivewear.com): search
the catalogue, see the cost *your account* pays and the stock in each warehouse right
now, and push that straight onto an item or an invoice line. Costs of linked items keep
themselves current through a server-sent price feed, so a margin that erodes overnight
shows up on the dashboard instead of at year-end.

```
┌───────────────────────┐        ┌──────────────────────────┐        ┌──────────────────┐
│  React SPA (Vite)     │  /api  │  Node supplier proxy     │  HTTPS │  S&S Activewear  │
│  invoices · reports   │ ─────► │  adapters · cache · SSE  │ ─────► │  api.ssactive... │
│  localStorage book    │ ◄───── │  holds the credentials   │ ◄───── │  Basic auth      │
└───────────────────────┘  SSE   └──────────────────────────┘        └──────────────────┘
```

## Quick start

```bash
npm install
cp .env.example .env      # optional — runs on a demo catalogue without it
npm run dev               # API on :8787, app on http://localhost:5173
```

`npm run dev` starts both halves. For a single-process deployment:

```bash
npm run build && npm start   # server serves the built SPA on :8787
```

With no credentials configured the supplier adapter serves a bundled demo catalogue
(six real styles, ~180 SKUs, prices that drift on a slow wobble so the live plumbing is
visible). Every screen says so plainly rather than pretending the numbers are real.

## Connecting the real S&S API

1. Get an API key: **ssactivewear.com → My Account → API**, or ask your rep.
2. Fill in `.env`:

   ```ini
   SS_ACCOUNT_NUMBER=123456     # your account number — the Basic auth username
   SS_API_KEY=xxxxxxxx          # the API key — the Basic auth password
   SS_REGION=CA                 # CA or US; sets currency and warehouse labelling
   ```

3. Restart the server. The Supplier pricing page flips from `demo` to `live`; nothing
   else changes.

Credentials stay on the server. The browser only ever talks to `/api`, so the key is
never shipped in a bundle or exposed in devtools.

The adapter respects the documented limits: 60 requests/minute (it self-throttles at 55
and reads `X-Rate-Limit-Remaining` back from S&S), a short TTL cache in front of every
lookup, and stale-cache fallback when the supplier is unreachable — a slightly old price
with a "stale" label beats a spinner.

## What's in it

**Sales**
- Customers with billing addresses and per-customer tax exemption.
- Invoices: line items from your price list or free-text, per-line taxable flag, document
  discount, terms → due date, draft/issue lifecycle, void, printable document (Print →
  Save as PDF).
- Payments against invoices, partial payments included, with A/R aging.

**Purchasing**
- Vendors, optionally bound to a live supplier adapter.
- Expenses categorised to the chart of accounts. Purchases for resale capitalise into
  Inventory; everything else hits the P&L when spent. Sales tax paid is tracked as an
  input credit.

**Supplier pricing** (the part QuickBooks doesn't do)
- Catalogue search by brand, style, or part number.
- Per-SKU cost, case pricing, active sale prices with expiry, and per-warehouse stock.
- One click to add a SKU to your price list at a chosen markup, or into a quote basket
  that becomes an invoice.
- A live SSE feed watches every linked SKU and writes new costs back to your items;
  items marked *auto-price* re-price themselves from cost + markup.
- "Refresh supplier costs" on an open invoice re-quotes its lines before you commit.

**Books**
- Profit & loss, balance sheet, trial balance, A/R aging, sales by customer, item
  profitability, and a full journal — all derived from the documents, not hand-entered.
- Opening balances (cash + inventory) post against opening equity so the balance sheet
  balances from day one.

## How the accounting works

You never write a journal entry. Documents are the source of truth and `src/lib/ledger.ts`
derives postings from them on every read, so the reports can't drift out of sync with the
invoices. Each posting set balances to zero:

| Document | Debit | Credit |
| --- | --- | --- |
| Invoice issued | 1200 Accounts Receivable | 4000/4100 Income, 2100 Sales Tax Payable |
| Invoice with known unit costs | 5000 Cost of Goods Sold | 1300 Inventory |
| Payment received | 1000 Business Chequing | 1200 Accounts Receivable |
| Expense | expense account (or 1300 Inventory for resale stock), 2100 tax paid | 1000 Business Chequing |
| Opening balances | 1000 Bank, 1300 Inventory | 3000 Owner Equity |

Drafts and voided invoices post nothing. The balance sheet reports its own out-of-balance
figure and shouts if it is ever non-zero.

## Adding another distributor

Adapters are plain modules with three methods — `searchStyles`, `fetchProducts`,
`status` — that normalise the supplier's payload into the shapes in `src/lib/types.ts`.
Copy `server/suppliers/ssactivewear.js`, map the fields, and register it in
`server/suppliers/index.js`. Nothing in the React app is S&S-specific: the page, the
feed, the item links and the quote builder all work off the normalised shape.

## API

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | liveness |
| `GET` | `/api/suppliers` | adapters, live/demo mode, cache and rate-limit state |
| `GET` | `/api/suppliers/:id/styles?q=` | style search |
| `GET` | `/api/suppliers/:id/products?style=&skus=&force=1` | variant pricing + inventory |
| `POST` | `/api/suppliers/:id/quote` | `{ skus: [] }` → fresh costs, cache bypassed |
| `GET` | `/api/suppliers/:id/watch?skus=` | SSE feed; pushes only when a cost moves |

## Layout

```
server/
  index.js                 Express API + static host for the built SPA
  cache.js                 TTL cache with stale-while-revalidate
  rate-limit.js            outbound request budget (60/min supplier cap)
  suppliers/
    index.js               adapter registry
    ssactivewear.js        S&S adapter — auth, field mapping, fallbacks
    demo-catalog.js        offline catalogue with drifting prices
src/
  lib/          types, money, dates, chart of accounts, invoice math, ledger, API client
  store/        AppStore (book + persistence), PriceFeed (SSE, cost sync)
  pages/        dashboard, invoices, editor, document view, customers, items,
                supplier pricing, expenses, vendors, reports, settings
  components/   layout, shared UI primitives
```

## Known limits

Worth being explicit about, since this is a real accounting surface:

- **Storage is `localStorage`, single browser, single user.** Export/import JSON is in
  Settings. A real deployment needs a database, accounts, and an audit trail before it
  holds anyone's books.
- **No auth.** Anyone who can reach the app can read the book.
- **No purchase orders, bills payable, payroll, bank feeds, or multi-currency.** Expenses
  are cash-basis at the moment they're recorded; there's no A/P side yet.
- **Inventory is valued at the cost snapshot on each invoice line**, not FIFO or weighted
  average, and quantities on hand are not tracked per item.
- **Not a substitute for filing advice.** The tax handling is a single rate with an input
  credit — fine for HST/GST-style regimes, not for multi-jurisdiction US sales tax.
