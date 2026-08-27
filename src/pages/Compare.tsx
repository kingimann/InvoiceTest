import { useCallback, useEffect, useMemo, useState } from 'react'
import { comparePrices, listSources, SupplierApiError } from '../lib/supplierApi'
import type {
  ComparisonGroup,
  ComparisonNote,
  CrawlerStatus,
  SourceStatus,
} from '../lib/types'
import { formatMoney, formatPercent, marginPct } from '../lib/money'
import { useApp } from '../store/AppStore'
import {
  Badge,
  Banner,
  Card,
  EmptyState,
  PageHead,
  Stat,
  TextField,
} from '../components/ui'

const CONFIDENCE_TONE = {
  high: 'ok',
  medium: 'warn',
  low: 'default',
} as const

const NOTE_TONE = {
  info: 'default',
  warn: 'warn',
  error: 'danger',
} as const

export default function Compare() {
  const { state } = useApp()
  const currency = state.settings.currency

  const [query, setQuery] = useState('')
  const [submitted, setSubmitted] = useState('')
  const [groups, setGroups] = useState<ComparisonGroup[]>([])
  const [notes, setNotes] = useState<ComparisonNote[]>([])
  const [sources, setSources] = useState<SourceStatus[]>([])
  const [problems, setProblems] = useState<string[]>([])
  const [crawler, setCrawler] = useState<CrawlerStatus | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [offerCount, setOfferCount] = useState(0)

  useEffect(() => {
    listSources()
      .then((result) => {
        setSources(result.sources)
        setProblems(result.problems)
        setCrawler(result.crawler)
      })
      .catch((err) =>
        setError(err instanceof SupplierApiError ? err.message : 'Could not list sources.'),
      )
  }, [])

  const run = useCallback(
    async (term: string, force = false) => {
      const trimmed = term.trim()
      if (!trimmed) return
      setLoading(true)
      setError(null)
      setSubmitted(trimmed)
      try {
        const result = await comparePrices(trimmed, force)
        setGroups(result.groups)
        setNotes(result.notes)
        setOfferCount(result.offerCount)
        setCrawler(result.crawler)
      } catch (err) {
        setGroups([])
        setNotes([])
        setError(err instanceof SupplierApiError ? err.message : 'Comparison failed.')
      } finally {
        setLoading(false)
      }
    },
    [],
  )

  // What you sell each matched SKU for, so a cost can be read as a margin.
  const priceBySku = useMemo(() => {
    const map = new Map<string, { name: string; unitPrice: number }>()
    for (const item of state.items) {
      if (item.supplier?.sku) map.set(item.supplier.sku.toUpperCase(), item)
      if (item.sku) map.set(item.sku.toUpperCase(), item)
    }
    return map
  }, [state.items])

  const enabledSources = sources.filter((source) => source.enabled)
  const savings = groups.reduce((sum, group) => sum + group.spread, 0)

  return (
    <>
      <PageHead
        title="Compare prices"
        subtitle="Search every configured website at once and see who's cheapest — for suppliers that never issued you an API key."
        actions={
          <>
            <button
              type="button"
              className="btn"
              disabled={loading || !submitted}
              onClick={() => void run(submitted, true)}
            >
              {loading ? 'Checking…' : 'Re-check (skip cache)'}
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={loading || !query.trim()}
              onClick={() => void run(query)}
            >
              Compare
            </button>
          </>
        }
      />

      <Banner tone="info">
        <div>
          <strong>Two different kinds of number appear below.</strong> A{' '}
          <Badge tone="brand">cost</Badge> comes from a supplier API using your account — it's what
          you actually pay. A <Badge>list</Badge> price is scraped from a public product page — it's
          the shelf price anyone sees, not a wholesale rate. Matching across sites is a best guess
          from brand and style code, so check the link before you act on a number.
        </div>
      </Banner>

      {error && <Banner tone="danger">{error}</Banner>}
      {problems.map((problem) => (
        <Banner tone="warn" key={problem}>
          Source config problem — {problem}
        </Banner>
      ))}

      <Card bodyClass="tight">
        <div className="toolbar" style={{ padding: '12px 0' }}>
          <div className="grow">
            <TextField
              label="What are you pricing?"
              value={query}
              onChange={setQuery}
              placeholder="e.g. gildan 5000, hoodie, 3001C"
            />
          </div>
          <div className="tiny muted" style={{ alignSelf: 'flex-end', paddingBottom: 8 }}>
            {enabledSources.length} site{enabledSources.length === 1 ? '' : 's'} configured
            {crawler?.blockedHosts.length
              ? ` · ${crawler.blockedHosts.length} host(s) backing off`
              : ''}
          </div>
        </div>
      </Card>

      {submitted && !loading && (
        <div className="grid cols-4">
          <Stat label="Products matched" value={groups.length} note={`from ${offerCount} offers`} />
          <Stat
            label="Best-price spread"
            value={formatMoney(savings, currency)}
            note="Summed gap between cheapest and dearest, per product"
          />
          <Stat
            label="Sites answering"
            value={`${enabledSources.length - notes.filter((n) => n.level === 'error').length}/${enabledSources.length}`}
            note="Errors are listed below"
          />
          <Stat
            label="Pages cached"
            value={crawler?.cachedPages ?? 0}
            note="Re-checks revalidate instead of re-downloading"
          />
        </div>
      )}

      {loading && (
        <Card>
          <div className="empty pulse">
            Querying {enabledSources.length} site{enabledSources.length === 1 ? '' : 's'} — one
            request at a time per host, so this is deliberately unhurried.
          </div>
        </Card>
      )}

      {!loading && submitted && (
        <Card
          title={`Results for “${submitted}”`}
          subtitle={`${groups.length} matched product${groups.length === 1 ? '' : 's'}`}
          bodyClass="tight"
        >
          <div className="table-wrap">
            <table className="grid-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Match</th>
                  <th className="num">Your cost</th>
                  <th>Public prices</th>
                  <th className="num">Spread</th>
                </tr>
              </thead>
              <tbody>
                {groups.map((group) => {
                  const listed = group.offers.filter((offer) => offer.priceKind === 'list')
                  const linkedItem = group.accountCost
                    ? priceBySku.get(group.accountCost.sku.toUpperCase())
                    : undefined
                  return (
                    <tr key={group.key}>
                      <td>
                        <div className="strong">{group.label}</div>
                        {linkedItem && (
                          <div className="tiny muted">
                            On your price list at {formatMoney(linkedItem.unitPrice, currency)}
                            {group.accountCost
                              ? ` · ${formatPercent(
                                  marginPct(linkedItem.unitPrice, group.accountCost.price),
                                )} margin`
                              : ''}
                          </div>
                        )}
                      </td>
                      <td>
                        <Badge tone={CONFIDENCE_TONE[group.confidence]}>{group.confidence}</Badge>
                      </td>
                      <td className="num">
                        {group.accountCost ? (
                          <>
                            <div className="strong">
                              {formatMoney(group.accountCost.price, group.accountCost.currency)}
                            </div>
                            <div className="tiny faint">{group.accountCost.sourceName}</div>
                          </>
                        ) : (
                          <span className="faint tiny">no account price</span>
                        )}
                      </td>
                      <td>
                        <div className="chip-row">
                          {listed.map((offer) => {
                            // Only crown a winner when there was actually a race.
                            const isCheapest =
                              listed.length > 1 && group.cheapest?.sourceId === offer.sourceId
                            return (
                              <a
                                key={`${offer.sourceId}-${offer.sku}`}
                                className="chip"
                                href={offer.url || undefined}
                                target="_blank"
                                rel="noreferrer noopener nofollow"
                                style={
                                  isCheapest
                                    ? {
                                        borderColor: 'var(--ok)',
                                        background: 'var(--ok-soft)',
                                        color: 'var(--ok)',
                                        fontWeight: 600,
                                      }
                                    : undefined
                                }
                                title={`${offer.sourceName}${
                                  offer.inStock === false ? ' — out of stock' : ''
                                }`}
                              >
                                {offer.sourceName}: {formatMoney(offer.price, offer.currency)}
                                {offer.inStock === false ? ' (out)' : ''}
                              </a>
                            )
                          })}
                          {!listed.length && <span className="tiny faint">no public listings</span>}
                        </div>
                      </td>
                      <td className="num">
                        {group.spread > 0 ? (
                          <span className="strong" style={{ color: 'var(--ok)' }}>
                            {formatMoney(group.spread, currency)}
                          </span>
                        ) : (
                          <span className="faint">—</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
                {!groups.length && (
                  <tr>
                    <td colSpan={5}>
                      <EmptyState title="Nothing matched">
                        Either no site carries it, or their pages don't publish a machine-readable
                        price. The notes below say which.
                      </EmptyState>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <div className="grid side">
        <Card
          title="What each site said"
          subtitle="Blocked, empty or broken lookups, verbatim"
          bodyClass="tight"
        >
          <div className="stack sm" style={{ padding: '12px 0' }}>
            {notes.map((note, index) => (
              <Banner tone={NOTE_TONE[note.level]} key={`${note.source}-${index}`}>
                <span className="mono tiny">{note.source}</span>&nbsp;— {note.message}
              </Banner>
            ))}
            {!notes.length && (
              <div className="tiny faint">
                {submitted
                  ? 'Every site answered cleanly.'
                  : 'Run a comparison and any problems will be listed here rather than hidden.'}
              </div>
            )}
          </div>
        </Card>

        <Card title="Configured sites" subtitle="Declared in server/sources/*.json" bodyClass="tight">
          <div className="stack sm" style={{ padding: '12px 0' }}>
            {sources.map((source) => (
              <div key={source.id}>
                <div className="split">
                  <div>
                    <div className="strong tiny">{source.name}</div>
                    <div className="tiny faint mono">{source.origin}</div>
                  </div>
                  <div className="right">
                    <Badge tone={source.enabled ? 'ok' : 'default'} dot={source.enabled}>
                      {source.enabled ? source.strategy : 'disabled'}
                    </Badge>
                  </div>
                </div>
              </div>
            ))}
            {!sources.length && (
              <div className="tiny faint">
                No sites configured yet. Drop a JSON file into <code>server/sources/</code>.
              </div>
            )}
            {crawler && (
              <div className="tiny faint" style={{ borderTop: '1px solid var(--line)', paddingTop: 8 }}>
                Crawler identifies as <span className="mono">{crawler.userAgent}</span>. It obeys
                robots.txt, fetches one page at a time per host, and stops on 401/403/429 rather
                than working around them.
                {crawler.blockedHosts.map((host) => (
                  <div key={host.host} style={{ color: 'var(--danger)' }}>
                    backing off {host.host} ({host.reason})
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
      </div>
    </>
  )
}
