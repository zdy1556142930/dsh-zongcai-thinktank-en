/**
 * Deterministic scheduling and retry-circuit primitives.
 *
 * This is a lightweight CPM/HEFT-style list scheduler for the validated mission
 * DAG: node durations come from the plan estimate, the longest estimated path to
 * the end is the critical-path priority, and ready nodes are ordered by that
 * priority. It intentionally has no timers or model dependencies so tests and
 * the dashboard can reason about the same order.
 */

export function nodeDurationMinutes(node) {
  const value = Number(node?.estimated_minutes)
  return Number.isFinite(value) && value > 0 ? Math.max(5, Math.min(480, Math.round(value))) : 30
}

/**
 * Compute earliest completion, longest downstream tail and criticality for a
 * DAG. Unknown nodes are ignored; callers validate real plans separately.
 */
export function criticalPathAnalysis(nodes) {
  const list = Array.isArray(nodes) ? nodes.filter(n => n && typeof n.id === 'string') : []
  const byId = new Map(list.map(n => [n.id, n]))
  const children = new Map(list.map(n => [n.id, []]))
  for (const n of list) for (const d of n.depends_on ?? []) if (byId.has(d)) children.get(d).push(n.id)
  const tailMemo = new Map()
  const visiting = new Set()
  const tail = id => {
    if (tailMemo.has(id)) return tailMemo.get(id)
    if (visiting.has(id)) return 0
    visiting.add(id)
    let value = nodeDurationMinutes(byId.get(id))
    for (const c of children.get(id) ?? []) value = Math.max(value, nodeDurationMinutes(byId.get(id)) + tail(c))
    visiting.delete(id)
    tailMemo.set(id, value)
    return value
  }
  const finish = new Map()
  const unresolved = new Set(list.map(n => n.id))
  let guard = list.length + 1
  while (unresolved.size && guard-- > 0) {
    let progressed = false
    for (const n of list) {
      if (!unresolved.has(n.id)) continue
      const deps = (n.depends_on ?? []).filter(id => byId.has(id))
      if (deps.some(id => unresolved.has(id))) continue
      let start = 0
      for (const d of deps) start = Math.max(start, finish.get(d) ?? 0)
      finish.set(n.id, start + nodeDurationMinutes(n))
      unresolved.delete(n.id)
      progressed = true
    }
    if (!progressed) break
  }
  let total = 0
  for (const n of list) total = Math.max(total, finish.get(n.id) ?? nodeDurationMinutes(n))
  const durations = Object.fromEntries(list.map(n => [n.id, {
    duration_minutes: nodeDurationMinutes(n),
    earliest_finish: finish.get(n.id) ?? nodeDurationMinutes(n),
    downstream_tail: tail(n.id),
    priority: tail(n.id),
    critical: (finish.get(n.id) ?? nodeDurationMinutes(n)) + tail(n.id) - nodeDurationMinutes(n) >= total - 1e-9,
  }]))
  const critical = list.filter(n => durations[n.id].critical).map(n => n.id)
  return { total_estimate_minutes: total, critical_nodes: critical, durations }
}

/**
 * Order currently-ready ids using critical-path tail, descendant count, then
 * the plan's original order. This is the priority rule used by the bounded
 * parallel dispatcher.
 */
export function prioritizeReadyNodes(state, readyIds = []) {
  const nodes = Object.values(state?.nodes ?? {})
  const byId = new Map(nodes.map(n => [n.id, n]))
  const children = new Map(nodes.map(n => [n.id, []]))
  for (const n of nodes) for (const d of n.depends_on ?? []) if (children.has(d)) children.get(d).push(n.id)
  const memo = new Map()
  const descendants = (id, seen = new Set()) => {
    if (memo.has(id)) return memo.get(id)
    if (seen.has(id)) return 0
    seen.add(id)
    let count = 0
    for (const c of children.get(id) ?? []) count += 1 + descendants(c, seen)
    memo.set(id, count)
    return count
  }
  const analysis = criticalPathAnalysis(nodes)
  const order = new Map((state?.plan?.nodes ?? nodes).map((n, i) => [n.id, i]))
  const difficulty = state?.plan?.optimization?.difficulty ?? {}
  const tier = { high: 2, medium: 1, low: 0 }
  return [...new Set(readyIds)].filter(id => byId.has(id)).sort((a, b) => {
    const pa = analysis.durations[a]?.priority ?? nodeDurationMinutes(byId.get(a))
    const pb = analysis.durations[b]?.priority ?? nodeDurationMinutes(byId.get(b))
    if (pb !== pa) return pb - pa
    const ca = analysis.durations[a]?.critical ? 1 : 0
    const cb = analysis.durations[b]?.critical ? 1 : 0
    if (cb !== ca) return cb - ca
    const da = descendants(a), db = descendants(b)
    if (db !== da) return db - da
    const ta = tier[difficulty[a]?.tier] ?? 0, tb = tier[difficulty[b]?.tier] ?? 0
    if (tb !== ta) return tb - ta
    return (order.get(a) ?? 1e9) - (order.get(b) ?? 1e9)
  })
}

function canonicalFailureText(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\u3000]+/g, ' ')
    .replace(/[，。；：、,.!?;:()[\]{}"'“”‘’`~!@#$%^&*_+=|\\/<>-]+/g, ' ')
    .trim()
}

function hashText(text) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

/**
 * Stable failure fingerprint. Review defects and required changes carry the
 * actionable failure mode; feedback is the fallback. The same defect phrased
 * with different filler still produces the same signature.
 */
export function failureSignature(review) {
  const defects = Array.isArray(review?.defects) ? review.defects : []
  const changes = Array.isArray(review?.required_changes) ? review.required_changes : []
  const source = [...defects, ...changes].map(canonicalFailureText).filter(Boolean).sort().join('|')
    || canonicalFailureText(review?.feedback)
  return source ? `f:${hashText(source)}` : 'f:unspecified'
}

/** Count occurrences of a signature in prior review records (including current). */
export function failureCount(reviews, signature) {
  return (Array.isArray(reviews) ? reviews : []).filter(r => r?.failure_signature === signature).length
}

export function shouldTripFailureBreaker({ reviews = [], signature, maxSameFailure = 2 }) {
  const limit = Number.isInteger(maxSameFailure) ? maxSameFailure : 2
  if (limit <= 0) return false
  return failureCount(reviews, signature) >= limit
}

export default {
  nodeDurationMinutes, criticalPathAnalysis, prioritizeReadyNodes,
  failureSignature, failureCount, shouldTripFailureBreaker,
}
