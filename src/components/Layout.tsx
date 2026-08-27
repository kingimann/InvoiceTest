import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { useApp } from '../store/AppStore'
import { usePriceFeed } from '../store/PriceFeed'
import { balanceDue, invoiceStatus } from '../lib/calc'
import { formatMoney } from '../lib/money'
import { Badge } from './ui'

interface NavLinkDef {
  to: string
  icon: string
  text: string
  end?: boolean
}

const NAV: Array<{ label: string; links: NavLinkDef[] }> = [
  {
    label: 'Overview',
    links: [{ to: '/', icon: '◧', text: 'Dashboard', end: true }],
  },
  {
    label: 'Sales',
    links: [
      { to: '/invoices', icon: '▤', text: 'Invoices' },
      { to: '/customers', icon: '☺', text: 'Customers' },
      { to: '/items', icon: '❑', text: 'Products & services' },
    ],
  },
  {
    label: 'Purchasing',
    links: [
      { to: '/supplier-pricing', icon: '⟳', text: 'Supplier pricing' },
      { to: '/compare', icon: '⇄', text: 'Compare prices' },
      { to: '/expenses', icon: '▣', text: 'Expenses' },
      { to: '/vendors', icon: '⌂', text: 'Vendors' },
    ],
  },
  {
    label: 'Books',
    links: [
      { to: '/reports', icon: '▦', text: 'Reports' },
      { to: '/settings', icon: '⚙', text: 'Settings' },
    ],
  },
]

export function FeedPill() {
  const { status, statusMessage, supplier } = usePriceFeed()
  const tone =
    status === 'live' ? 'ok' : status === 'error' ? 'danger' : status === 'off' ? 'default' : 'warn'
  const text =
    status === 'live'
      ? `${supplier?.mode === 'live' ? 'Live prices' : 'Demo prices'}`
      : status === 'connecting'
        ? 'Connecting…'
        : status === 'error'
          ? 'Feed error'
          : status === 'off'
            ? 'Feed paused'
            : 'Feed idle'
  return (
    <span title={statusMessage}>
      <Badge tone={tone} dot>
        {text}
      </Badge>
    </span>
  )
}

export default function Layout() {
  const { state } = useApp()
  const location = useLocation()
  const { watchedSkus } = usePriceFeed()

  const openInvoices = state.invoices.filter((invoice) => {
    const status = invoiceStatus(
      invoice,
      state.payments,
      state.customers.find((c) => c.id === invoice.customerId),
    )
    return status !== 'paid' && status !== 'void' && status !== 'draft'
  })
  const receivable = openInvoices.reduce(
    (sum, invoice) =>
      sum +
      balanceDue(
        invoice,
        state.payments,
        state.customers.find((c) => c.id === invoice.customerId),
      ),
    0,
  )

  const tally: Record<string, string | number> = {
    '/invoices': openInvoices.length || '',
    '/customers': state.customers.length,
    '/items': state.items.length,
    '/expenses': state.expenses.length,
    '/vendors': state.vendors.length,
    '/supplier-pricing': watchedSkus.length ? `${watchedSkus.length} skus` : '',
  }

  const crumb =
    NAV.flatMap((group) => group.links).find((link) =>
      link.to === '/' ? location.pathname === '/' : location.pathname.startsWith(link.to),
    )?.text ?? 'Dashboard'

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brandmark">
          <div className="glyph">L</div>
          <div>
            <div className="name">Ledgerline</div>
            <div className="sub">{state.settings.company.name}</div>
          </div>
        </div>

        {NAV.map((group) => (
          <nav className="navgroup" key={group.label}>
            <div className="label">{group.label}</div>
            {group.links.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                end={link.end ?? false}
                className={({ isActive }) => `navlink ${isActive ? 'active' : ''}`}
              >
                <span className="ico">{link.icon}</span>
                <span>{link.text}</span>
                {tally[link.to] ? <span className="tally">{tally[link.to]}</span> : null}
              </NavLink>
            ))}
          </nav>
        ))}

        <div className="sidefoot">
          <div className="feed">
            <FeedPill />
          </div>
          <div style={{ marginTop: 8 }}>
            Outstanding {formatMoney(receivable, state.settings.currency)}
          </div>
        </div>
      </aside>

      <div className="main">
        {import.meta.env.VITE_STANDALONE && (
          <div className="demo-strip no-print">
            <strong>Hosted demo.</strong> Everything here is a bundled sample — no supplier API
            and no website is contacted. Your edits stay in this browser. Run it locally to
            connect real ones.
          </div>
        )}
        <header className="topbar no-print">
          <strong>{state.settings.company.name}</strong>
          <span className="crumb">/ {crumb}</span>
          <div className="spacer" />
          <FeedPill />
        </header>
        <main className="page">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
