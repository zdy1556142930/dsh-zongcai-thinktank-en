/**
 * Process-local AIMD concurrency controller.
 *
 * Start at a conservative window, additively open it after a streak of healthy
 * completions, and multiplicatively close it on 429/rate-limit errors or
 * sustained slow responses. The per-mission max_parallel remains the hard
 * ceiling; this controller can only narrow the effective window.
 */

export class AdaptiveLimiter {
  constructor(options = {}) {
    this.min = clampInt(options.min, 1, 1, 16)
    this.max = clampInt(options.max, 6, this.min, 16)
    this.initial = clampInt(options.initial, 2, this.min, this.max)
    this.current = this.initial
    this.additiveEvery = clampInt(options.additiveEvery, 4, 1, 100)
    this.slowLatencyMs = Number.isFinite(options.slowLatencyMs) ? Math.max(1000, options.slowLatencyMs) : 300_000
    this.throttleCooldownMs = clampInt(options.throttleCooldownMs, 10_000, 0, 3_600_000)
    this.now = typeof options.now === 'function' ? options.now : () => Date.now()
    this.successStreak = 0
    this.cooldownUntil = 0
    this.ewmaLatencyMs = null
    this.adjustments = 0
  }

  limit() {
    return Math.max(this.min, Math.min(this.max, Math.floor(this.current)))
  }

  snapshot() {
    return {
      limit: this.limit(), current: this.current, min: this.min, max: this.max,
      success_streak: this.successStreak, cooldown_until: this.cooldownUntil,
      ewma_latency_ms: this.ewmaLatencyMs, adjustments: this.adjustments,
    }
  }

  onSuccess(latencyMs) {
    const now = this.now()
    if (Number.isFinite(latencyMs) && latencyMs >= 0) {
      this.ewmaLatencyMs = this.ewmaLatencyMs == null ? latencyMs : Math.round(this.ewmaLatencyMs * 0.7 + latencyMs * 0.3)
    }
    if (now < this.cooldownUntil) return this.limit()
    if (Number.isFinite(latencyMs) && latencyMs > this.slowLatencyMs) {
      if (this.current > this.min) {
        this.current = Math.max(this.min, this.current - 1)
        this.adjustments++
      }
      this.successStreak = 0
      this.cooldownUntil = now + Math.min(5000, this.throttleCooldownMs)
      return this.limit()
    }
    this.successStreak++
    if (this.successStreak >= this.additiveEvery && this.current < this.max) {
      this.current = Math.min(this.max, this.current + 1)
      this.adjustments++
      this.successStreak = 0
    }
    return this.limit()
  }

  onThrottle({ retryAfterMs = 0 } = {}) {
    const now = this.now()
    this.current = Math.max(this.min, Math.floor(this.current * 0.5))
    const wait = Number.isFinite(retryAfterMs) && retryAfterMs > 0 ? Math.min(retryAfterMs, 600_000) : this.throttleCooldownMs
    this.cooldownUntil = Math.max(this.cooldownUntil, now + wait)
    this.successStreak = 0
    this.adjustments++
    return this.limit()
  }

  /** Penalize a timeout or a sustained-slow call without counting it as a success. */
  onSlow(latencyMs = this.slowLatencyMs) {
    const now = this.now()
    if (this.current > this.min) {
      this.current = Math.max(this.min, this.current - 1)
      this.adjustments++
    }
    this.successStreak = 0
    this.cooldownUntil = Math.max(this.cooldownUntil, now + Math.min(5000, this.throttleCooldownMs))
    if (Number.isFinite(latencyMs) && latencyMs >= 0) {
      this.ewmaLatencyMs = this.ewmaLatencyMs == null ? latencyMs : Math.round(this.ewmaLatencyMs * 0.7 + latencyMs * 0.3)
    }
    return this.limit()
  }

  /** Restore AMID fields from a persisted snapshot, respecting current bounds. */
  restore(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return this
    this.current = clampInt(snapshot.current, this.current, this.min, this.max)
    this.successStreak = clampInt(snapshot.success_streak, 0, 0, 1_000_000)
    this.cooldownUntil = Number.isFinite(snapshot.cooldown_until) ? snapshot.cooldown_until : 0
    this.ewmaLatencyMs = Number.isFinite(snapshot.ewma_latency_ms) ? snapshot.ewma_latency_ms : null
    this.adjustments = clampInt(snapshot.adjustments, 0, 0, 1_000_000)
    return this
  }
}

function clampInt(value, fallback, min, max) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.max(min, Math.min(max, Math.trunc(n)))
}

export function throttleInfo(error) {
  const text = `${error?.code ?? ''} ${error?.status ?? ''} ${error?.message ?? error ?? ''}`
  if (!/429|rate.?limit|too many requests|throttl|quota exceeded|限流|请求过多|频率/i.test(text)) return null
  const retryAfter = Number(error?.retryAfterMs ?? error?.retry_after_ms ?? error?.retryAfter ?? 0)
  return { retryAfterMs: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 0 }
}

export function restoreLimiter(snapshot, options = {}) {
  return new AdaptiveLimiter(options).restore(snapshot)
}

export default { AdaptiveLimiter, throttleInfo, restoreLimiter }
