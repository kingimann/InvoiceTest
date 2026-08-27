/**
 * Client-side throttle for outbound supplier calls.
 *
 * S&S documents a hard limit of 60 requests per minute and returns the
 * remaining budget in `X-Rate-Limit-Remaining`. Blowing through that gets the
 * account throttled, so requests queue here rather than failing loudly.
 */
export class RequestBudget {
  constructor({ perMinute = 55 } = {}) {
    this.perMinute = perMinute
    this.timestamps = []
    this.remainingFromServer = null
  }

  async take() {
    for (;;) {
      const cutoff = Date.now() - 60_000
      this.timestamps = this.timestamps.filter((t) => t > cutoff)
      if (this.timestamps.length < this.perMinute) {
        this.timestamps.push(Date.now())
        return
      }
      const waitMs = this.timestamps[0] - cutoff + 50
      await new Promise((resolve) => setTimeout(resolve, waitMs))
    }
  }

  observeResponse(res) {
    const remaining = res?.headers?.get?.('X-Rate-Limit-Remaining')
    if (remaining != null && remaining !== '') {
      const parsed = Number(remaining)
      if (Number.isFinite(parsed)) this.remainingFromServer = parsed
    }
  }

  snapshot() {
    const cutoff = Date.now() - 60_000
    const used = this.timestamps.filter((t) => t > cutoff).length
    return {
      perMinute: this.perMinute,
      usedLastMinute: used,
      remainingLocal: Math.max(0, this.perMinute - used),
      remainingReportedBySupplier: this.remainingFromServer,
    }
  }
}
