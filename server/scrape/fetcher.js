import robotsParser from 'robots-parser'
import { TtlCache } from '../cache.js'

/**
 * A deliberately well-behaved HTTP client for public pages.
 *
 * The rules it enforces, in order of how much trouble ignoring them causes:
 *
 *  1. robots.txt is fetched once per host and obeyed. A disallowed path is not
 *     fetched — the caller gets a clear "blocked by robots.txt", not a retry.
 *  2. One request at a time per host, with a delay between them (the host's own
 *     Crawl-delay wins if it declares one). No parallel hammering.
 *  3. Everything is cached, and repeat fetches go out conditionally with
 *     If-None-Match / If-Modified-Since so an unchanged page costs a 304.
 *  4. It identifies itself honestly and does not pretend to be a browser.
 *  5. 401/403/429 stop the host, they don't trigger evasion. If a site doesn't
 *     want automated traffic, that's the answer.
 */
export class PoliteFetcher {
  constructor({
    userAgent = 'LedgerlineBot/0.1 (+price comparison for the operator of this install)',
    defaultDelayMs = 2000,
    cacheTtlSeconds = 900,
  } = {}) {
    this.userAgent = userAgent
    this.defaultDelayMs = defaultDelayMs
    this.cache = new TtlCache({ ttlSeconds: cacheTtlSeconds, max: 500 })
    this.robots = new Map() // host -> { parser, fetchedAt, crawlDelayMs }
    this.queues = new Map() // host -> Promise chain
    this.lastRequestAt = new Map() // host -> timestamp
    this.blocked = new Map() // host -> { until, reason }
    this.hostDelays = new Map() // host -> configured minimum delay
  }

  /**
   * Per-host floor on request spacing, from a source's own config. A site's
   * declared Crawl-delay still wins when it is slower — being asked to wait
   * longer is not something to negotiate down.
   */
  setHostDelay(origin, delayMs) {
    if (!Number.isFinite(delayMs) || delayMs <= 0) return
    try {
      this.hostDelays.set(new URL(origin).host, delayMs)
    } catch {
      // An unparseable origin is caught by the source loader, not here.
    }
  }

  #delayFor(host) {
    const configured = this.hostDelays.get(host) ?? this.defaultDelayMs
    const declared = this.robots.get(host)?.crawlDelayMs ?? 0
    return Math.max(configured, declared)
  }

  /** Serialise per host and space requests out. */
  async #queued(host, task) {
    const previous = this.queues.get(host) ?? Promise.resolve()
    const run = previous.then(async () => {
      const delay = this.#delayFor(host)
      const since = Date.now() - (this.lastRequestAt.get(host) ?? 0)
      if (since < delay) await new Promise((r) => setTimeout(r, delay - since))
      this.lastRequestAt.set(host, Date.now())
      return task()
    })
    // Keep the chain alive even when one task rejects.
    this.queues.set(
      host,
      run.then(
        () => undefined,
        () => undefined,
      ),
    )
    return run
  }

  async #loadRobots(host, origin) {
    const existing = this.robots.get(host)
    if (existing && Date.now() - existing.fetchedAt < 3600_000) return existing

    let parser = null
    let crawlDelayMs = 0
    try {
      const res = await this.#queued(host, () =>
        fetch(`${origin}/robots.txt`, {
          headers: { 'User-Agent': this.userAgent, Accept: 'text/plain' },
          signal: AbortSignal.timeout(10_000),
        }),
      )
      if (res.ok) {
        const body = await res.text()
        parser = robotsParser(`${origin}/robots.txt`, body)
        const declared = parser.getCrawlDelay(this.userAgent)
        if (Number.isFinite(declared) && declared > 0) crawlDelayMs = declared * 1000
      }
      // A missing or erroring robots.txt means "no stated restrictions".
    } catch {
      parser = null
    }
    const entry = { parser, fetchedAt: Date.now(), crawlDelayMs }
    this.robots.set(host, entry)
    return entry
  }

  async allowed(url) {
    const target = new URL(url)
    const { parser } = await this.#loadRobots(target.host, target.origin)
    if (!parser) return { allowed: true }
    const verdict = parser.isAllowed(url, this.userAgent)
    // `undefined` means the parser had no opinion — treat that as allowed.
    return verdict === false
      ? { allowed: false, reason: `robots.txt on ${target.host} disallows ${target.pathname}` }
      : { allowed: true }
  }

  /**
   * Fetch a public URL. Resolves to { ok, status, body, url, fromCache } or
   * throws a labelled error the caller can show the user verbatim.
   */
  async get(url, { accept = 'text/html,application/xhtml+xml', force = false } = {}) {
    const target = new URL(url)
    const host = target.host

    const block = this.blocked.get(host)
    if (block && Date.now() < block.until) {
      throw scrapeError(429, `${host} is refusing automated requests (${block.reason}). Backing off.`)
    }

    const permission = await this.allowed(url)
    if (!permission.allowed) throw scrapeError(403, permission.reason)

    const cached = force ? { state: 'miss' } : this.cache.get(url)
    if (cached.state === 'fresh') {
      return { ok: true, status: 200, body: cached.value.body, url, fromCache: true }
    }

    const headers = {
      'User-Agent': this.userAgent,
      Accept: accept,
      'Accept-Language': 'en-CA,en;q=0.9',
    }
    // Revalidate rather than re-download when we've seen this page before.
    if (cached.state === 'stale' && cached.value.etag) headers['If-None-Match'] = cached.value.etag
    if (cached.state === 'stale' && cached.value.lastModified) {
      headers['If-Modified-Since'] = cached.value.lastModified
    }

    const res = await this.#queued(host, () =>
      fetch(url, { headers, redirect: 'follow', signal: AbortSignal.timeout(20_000) }),
    )

    if (res.status === 304 && cached.state === 'stale') {
      this.cache.set(url, cached.value)
      return { ok: true, status: 304, body: cached.value.body, url, fromCache: true }
    }

    if (res.status === 401 || res.status === 403) {
      this.blocked.set(host, { until: Date.now() + 600_000, reason: `HTTP ${res.status}` })
      throw scrapeError(
        res.status,
        `${host} returned ${res.status}. That page needs an account or blocks automated access — it isn't something to work around.`,
      )
    }
    if (res.status === 429) {
      const retryAfter = Number(res.headers.get('Retry-After')) || 300
      this.blocked.set(host, { until: Date.now() + retryAfter * 1000, reason: 'HTTP 429' })
      throw scrapeError(429, `${host} asked us to slow down (429). Pausing for ${retryAfter}s.`)
    }
    if (!res.ok) {
      throw scrapeError(res.status, `${host} returned ${res.status} ${res.statusText}`)
    }

    const body = await res.text()
    const finalUrl = res.url || url
    // Landing on a login page means the data is account-gated, full stop.
    if (looksLikeLoginWall(finalUrl, body)) {
      throw scrapeError(
        401,
        `${host} redirected to a sign-in page — its pricing is behind an account, so there is nothing public to read here.`,
      )
    }

    this.cache.set(url, {
      body,
      etag: res.headers.get('ETag'),
      lastModified: res.headers.get('Last-Modified'),
    })
    return { ok: true, status: res.status, body, url: finalUrl, fromCache: false }
  }

  async getJson(url, options = {}) {
    const result = await this.get(url, { accept: 'application/json', ...options })
    try {
      return { ...result, json: JSON.parse(result.body) }
    } catch {
      throw scrapeError(502, `Expected JSON from ${url} but got something else.`)
    }
  }

  status() {
    return {
      userAgent: this.userAgent,
      cachedPages: this.cache.size,
      hostsSeen: this.robots.size,
      blockedHosts: Array.from(this.blocked.entries())
        .filter(([, block]) => Date.now() < block.until)
        .map(([host, block]) => ({ host, reason: block.reason })),
    }
  }
}

export function scrapeError(status, message) {
  const err = new Error(message)
  err.status = status
  err.scrape = true
  return err
}

const LOGIN_PATH = /\/(login|signin|sign-in|account\/login|customer\/account\/login)\b/i

function looksLikeLoginWall(url, body) {
  if (LOGIN_PATH.test(new URL(url).pathname)) return true
  const head = body.slice(0, 4000).toLowerCase()
  return (
    head.includes('type="password"') &&
    (head.includes('sign in') || head.includes('log in')) &&
    !head.includes('add to cart')
  )
}
