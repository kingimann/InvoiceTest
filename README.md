# Ledgerline

[![CI](https://github.com/kingimann/InvoiceTest/actions/workflows/ci.yml/badge.svg)](https://github.com/kingimann/InvoiceTest/actions/workflows/ci.yml)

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

## Try it without installing anything

**https://kingimann.github.io/InvoiceTest/** — published from `main` on every push.

It's a single-file build of the whole app: every page, the accounting engine, the supplier
feed and the comparison matcher, with an in-browser stand-in for the server. Nothing is
fetched from a real supplier or website, and your edits stay in your own browser.

## Quick start

```bash
npm install
npm run demo              # builds, then serves everything on http://localhost:8787
```

That's the whole thing on one port — no `.env` needed, running on the bundled demo
catalogue. For live-reload development:

```bash
npm run dev               # API on :8787, app on http://localhost:5173
```

### Check your environment

```bash
npm run smoke
```

Boots the server on a spare port and exercises every route — supplier lookup, batch
quoting, the SSE price feed, robots.txt enforcement, cross-site comparison — then prints
what passed. Run it after cloning so you know whether a problem is the app or the setup.

```
Supplier proxy
  ✓ health
  ✓ supplier registry — S&S Activewear in demo mode
  ✓ batch quote — quoted B007600001 at 3.41, flagged 1 missing
  ✓ live price stream (SSE) — received opening frame
Price comparison
  ✓ crawler refuses a disallowed path — robots.txt disallows /demo-shop/b/private/x
  ✓ cross-site comparison — 24 products, 24 seen at 2+ sources
```

### What to click first

1. **Supplier pricing** — search `gildan`, open a style, watch costs and per-warehouse
   stock load. Set a markup, **Add to list** to put a SKU on your price list, or
   **Add to quote** on a few and **Create invoice**.
2. **Compare prices** — search `SS4500`. Your wholesale cost appears beside two demo
   storefronts' public prices, matched across differently-worded product names.
3. **Invoices** — open one, **Record payment**, then **Print / PDF**.
4. **Reports** — Profit & loss, then Balance sheet. It balances; the journal shows every
   posting the documents generated.
5. **Settings** — Load sample book, or clear it and start from an empty ledger.

### Build targets

| Command | Output |
| --- | --- |
| `npm run dev` | Vite dev server + API, live reload |
| `npm run build` | `dist/` — SPA that talks to the API over `/api` |
| `npm start` | Serves `dist/` and the API from one Node process |
| `npm run build:standalone` | `dist-standalone/ledgerline-demo.html` — one file, no server |
| `npm run smoke` | End-to-end check of every route |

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
| `GET` | `/api/sources` | configured comparison sites + crawler state |
| `GET` | `/api/compare?q=&force=1` | fan-out search across every site, grouped into matches |

## Layout

```
server/
  index.js                 Express API + static host for the built SPA
  cache.js                 TTL cache with stale-while-revalidate
  rate-limit.js            outbound request budget (60/min supplier cap)
  demo-shop.js             two local storefronts to test comparison against
  suppliers/
    index.js               adapter registry
    ssactivewear.js        S&S adapter — auth, field mapping, fallbacks
    demo-catalog.js        offline catalogue with drifting prices
  scrape/
    fetcher.js             robots.txt, per-host queue, conditional GETs
    extract.js             shopify / JSON-LD / microdata / selector strategies
    websource.js           one configured site, wrapped
    compare.js             cross-site product matching
    sources.js             loads server/sources/*.json
  sources/                 one JSON file per site — 2 demo shops, 2 templates
src/
  lib/          types, money, dates, chart of accounts, invoice math, ledger, API client
  store/        AppStore (book + persistence), PriceFeed (SSE, cost sync)
  pages/        dashboard, invoices, editor, document view, customers, items,
                supplier pricing, compare, expenses, vendors, reports, settings
  components/   layout, shared UI primitives
```

## Deploying

### The demo, on GitHub Pages

`.github/workflows/pages.yml` builds the standalone page and publishes it on every push to
`main`. The workflow turns Pages on itself the first time it runs, so there is no settings
toggle to find. It needs no secrets, because there is nothing to authenticate against.

Pages is static hosting, which caps what can live there:

- **No supplier API.** There is no server to hold the credentials — and you would not want
  one on a static site anyway, since anything the page can read is in the bundle for
  everyone to read too.
- **No price comparison against real sites.** A browser cannot fetch another origin, and
  the crawler's whole job — robots.txt, per-host pacing, conditional requests — is
  server-side work.

So the Pages build is the demo, and it says so on every screen. Anything real needs the
Node process.

### The real thing, on a Node host

```bash
npm ci
npm run build
API_PORT=8080 SS_ACCOUNT_NUMBER=… SS_API_KEY=… npm start
```

One process serves the SPA and the API. It's a plain Express app with no database, so any
host that runs Node works — Render, Railway, Fly, a container, a VPS. Set the supplier
credentials as environment variables on the host; they stay server-side and never reach
the browser.

Two things to keep in mind wherever it lands: the book lives in each visitor's
`localStorage`, so "deploying" it does not give you shared or durable data, and there is no
authentication in front of it yet. Both are on the limits list below.

### CI

`.github/workflows/ci.yml` runs on every push and pull request: typecheck, both builds, and
the full smoke test — supplier lookup, batch quoting, the SSE feed, robots.txt enforcement,
cross-site comparison. It uploads the demo build as a downloadable artifact on every run,
so you can grab a single HTML file from any commit without building it yourself.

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

## Comparing prices without an API key

Most suppliers never issue API keys. The **Compare prices** page searches every configured
website at once and shows who is cheapest, alongside your real wholesale cost where an
API-backed supplier is connected.

### Pick the highest rung you can reach

Reaching for a scraper first is the common mistake. In rough order of how reliable and how
welcome each approach is:

1. **A data feed or price file.** Most distributors publish CSV/EDI price lists to account
   holders, and many publish a public product feed. Structured, sanctioned, and it doesn't
   break when someone edits a template.
2. **The store's own JSON.** Every Shopify storefront serves `/products.json` — the whole
   catalogue, paginated, with SKUs, variants and prices. One request replaces a hundred
   page fetches. That's the `shopify` strategy.
3. **schema.org markup.** Most product pages embed a JSON-LD `Product`/`Offer` block so
   search engines can read the price. It is published *for machines*, and it survives
   redesigns that shatter CSS selectors. This is what the `pages` strategy reads first.
4. **Microdata** (`itemprop="price"`) — the same idea, older syntax. Read second.
5. **Hand-written CSS selectors.** Last resort. Brittle, and someone has to fix them every
   time the site changes. Configured per source, used only when 3 and 4 find nothing.

A headless browser sits below all of these. It's slow, heavy, and rarely needed — if a
price is genuinely only in client-side JavaScript, the JSON the page fetches is usually a
better target than the pixels it paints.

### Adding a site

Drop a JSON file in `server/sources/`. No code, no redeploy — `server/sources/` ships with
two working demo storefronts and two annotated templates to copy.

```jsonc
{
  "id": "northern-threads",
  "name": "Northern Threads",
  "origin": "https://northernthreads.example",
  "strategy": "pages",          // or "shopify"
  "enabled": true,
  "delayMs": 3000,              // minimum gap between requests to this host
  "maxProductPages": 6,         // hard cap on product pages per search
  "search": {
    "url": "https://northernthreads.example/search?q={query}",
    "resultLinks": "a.product-card__link"
  },
  "product": {                  // only used if JSON-LD and microdata find nothing
    "name": "h1.product-title",
    "price": ".price--current",
    "sku": "[data-sku]"
  }
}
```

Try it before you trust it: run a comparison and read the **What each site said** panel. It
prints every blocked, empty or malformed lookup verbatim instead of quietly returning
fewer rows.

### How the crawler behaves

This is someone else's server, and the app is built to act like it knows that:

- **robots.txt is fetched per host and obeyed.** A disallowed path is never requested — the
  UI tells you it was blocked. A declared `Crawl-delay` overrides your config when it's slower.
- **One request at a time per host**, spaced by the source's `delayMs` (2s by default).
- **Everything is cached**, and re-checks revalidate with `If-None-Match` /
  `If-Modified-Since`, so an unchanged page costs a 304 rather than a download.
- **It identifies itself** as `LedgerlineBot/0.1` rather than impersonating a browser.
- **401, 403 and 429 stop the host for ten minutes.** A site that doesn't want automated
  traffic has given its answer; there is no proxy rotation, no CAPTCHA solving and no
  fingerprint spoofing here, and adding them would be the point at which this stops being
  price research.
- **Login walls are detected and reported, not defeated.** If a site puts pricing behind an
  account (S&S does, and so do most apparel distributors), scraping the storefront gets you
  nothing the API wouldn't — that's a signal to get an account, not to work around one.

Two things worth keeping in mind about the numbers themselves. A scraped price is a
**public shelf price**, not your wholesale cost — the UI labels the two differently and
never averages them together. And cross-site product matching is a **heuristic**: brand
plus manufacturer style code, narrowed by colour and size, with a confidence badge on every
row. Follow the link before you act on a number.

Finally, check the site's terms. Respecting robots.txt is not the same thing as having
permission, and the answer differs by site and by jurisdiction. The tooling here is
deliberately polite, but the decision to point it at a given site is yours.
