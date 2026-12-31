/**
 * UCB1 bandit over the configured model cascade arms.
 *
 * Attempt 1 uses the DAAO difficulty prior. Later attempts balance observed
 * success rate with exploration of less-used arms, while the caller still
 * prefers untried arms in cascade order. User dashboard overrides bypass this.
 */

export function ensureRouteStats(stats, count) {
  const n = Number.isInteger(count) ? Math.max(0, count) : 0
  const out = Array.isArray(stats) ? stats.map(s => ({ pulls: s?.pulls ?? 0, successes: s?.successes ?? 0, total_ms: s?.total_ms ?? 0, last_attempt: s?.last_attempt ?? null, outcome_attempt: s?.outcome_attempt ?? null })) : []
  while (out.length < n) out.push({ pulls: 0, successes: 0, total_ms: 0, last_attempt: null, outcome_attempt: null })
  return out.slice(0, n)
}

export function selectBanditArm(stats, count, initialIndex = 0) {
  const n = Math.max(1, Number.isInteger(count) ? count : 1)
  const arms = ensureRouteStats(stats, n)
  for (let i = 0; i < n; i++) if (arms[i].pulls === 0) return i
  const total = arms.reduce((sum, arm) => sum + arm.pulls, 0)
  let best = Math.max(0, Math.min(n - 1, initialIndex)), bestScore = -Infinity
  for (let i = 0; i < n; i++) {
    const arm = arms[i]
    const mean = arm.pulls ? arm.successes / arm.pulls : 0
    const ucb = mean + Math.sqrt((2 * Math.log(Math.max(2, total))) / arm.pulls)
    if (ucb > bestScore) { bestScore = ucb; best = i }
  }
  return best
}

export function recordBanditPull(stats, count, index, attempt) {
  const arms = ensureRouteStats(stats, count)
  const arm = arms[Math.max(0, Math.min(arms.length - 1, index))]
  if (!arm) return arms
  if (arm.last_attempt !== attempt) { arm.pulls++; arm.last_attempt = attempt }
  return arms
}

export function recordBanditOutcome(stats, index, success, durationMs, attempt) {
  const arms = ensureRouteStats(stats, Number.isInteger(index) ? index + 1 : 1)
  const arm = arms[Math.max(0, Math.min(arms.length - 1, index))]
  if (!arm || arm.outcome_attempt === attempt) return arms
  if (success) arm.successes++
  if (Number.isFinite(durationMs)) arm.total_ms += durationMs
  arm.outcome_attempt = attempt
  return arms
}

export default { ensureRouteStats, selectBanditArm, recordBanditPull, recordBanditOutcome }
