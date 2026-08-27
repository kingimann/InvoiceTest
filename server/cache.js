/**
 * Tiny TTL cache with stale-while-revalidate semantics.
 *
 * Supplier APIs are rate limited (S&S allows 60 requests/minute), so every
 * lookup goes through here. `get` reports whether the hit was fresh or stale
 * and the UI surfaces that, because "what did this cost 3 minutes ago" is a
 * different answer from "what does it cost right now".
 */
export class TtlCache {
  constructor({ ttlSeconds = 120, max = 2000 } = {}) {
    this.ttl = ttlSeconds * 1000
    this.max = max
    this.map = new Map()
  }

  get(key) {
    const hit = this.map.get(key)
    if (!hit) return { state: 'miss' }
    const age = Date.now() - hit.storedAt
    // Refresh LRU position.
    this.map.delete(key)
    this.map.set(key, hit)
    return {
      state: age <= this.ttl ? 'fresh' : 'stale',
      value: hit.value,
      storedAt: hit.storedAt,
      ageMs: age,
    }
  }

  set(key, value) {
    if (this.map.size >= this.max) {
      const oldest = this.map.keys().next().value
      if (oldest !== undefined) this.map.delete(oldest)
    }
    this.map.set(key, { value, storedAt: Date.now() })
    return value
  }

  delete(key) {
    this.map.delete(key)
  }

  clear() {
    this.map.clear()
  }

  get size() {
    return this.map.size
  }
}
