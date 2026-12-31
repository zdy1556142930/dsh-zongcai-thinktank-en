/**
 * Deterministic dependency-aware continuation rules.
 *
 * A soft dependency only orders execution: when its predecessor ends as
 * incomplete/skipped, the downstream node still runs and receives the gap
 * report. A critical dependency is decisive: once it ends without a usable
 * result, the downstream node is marked skipped and the rest of the DAG can
 * continue. These helpers are pure and shared by the coordinator and dashboard.
 */

export const USABLE_NODE_STATUSES = new Set(['passed', 'passed_with_gaps'])
export const TERMINAL_NODE_STATUSES = new Set([
  'passed', 'passed_with_gaps', 'incomplete', 'skipped', 'rejected', 'blocked', 'aborted',
])
export const ACTIVE_NODE_STATUSES = new Set(['pending', 'needs_rework', 'in_progress', 'submitted'])

export function isUsableNodeStatus(status) {
  return USABLE_NODE_STATUSES.has(status)
}

export function isTerminalNodeStatus(status) {
  return TERMINAL_NODE_STATUSES.has(status)
}

export function nodeHasResult(node) {
  const r = node?.result
  return Boolean(r && (String(r.summary ?? '').trim() || String(r.content ?? '').trim()))
}

export function criticalDependencies(node) {
  return Array.isArray(node?.critical_depends_on) ? node.critical_depends_on : []
}

/** Critical predecessors that ended without a usable result. */
export function failedCriticalDependencies(state, node) {
  return criticalDependencies(node).filter(id => {
    const dep = state.nodes?.[id]
    return !dep || (isTerminalNodeStatus(dep.status) && !isUsableNodeStatus(dep.status))
  })
}

/**
 * Mark pending/needs_rework nodes skipped when one of their critical
 * predecessors is terminal and unusable. Repeats until no more nodes qualify,
 * so a skipped node can transitively skip its own critical dependents.
 */
export function markDependencySkips(state) {
  const skipped = []
  let changed = true
  while (changed) {
    changed = false
    for (const node of Object.values(state.nodes ?? {})) {
      if (!['pending', 'needs_rework'].includes(node.status)) continue
      const failed = failedCriticalDependencies(state, node)
      if (!failed.length) continue
      const detail = failed.map(id => `${id}（${state.nodes[id]?.status ?? '缺失'}）`).join('、')
      const reason = `关键前置节点未完成，后续无法可靠继续：${detail}`
      node.status = 'skipped'
      node.blocked_by = failed
      node.skip_reason = reason
      node.incomplete_reason = reason
      node.incomplete_code = 'critical_dependency'
      node.last_error = { message: reason, time: new Date().toISOString() }
      skipped.push(node.id)
      changed = true
    }
  }
  return skipped
}

/**
 * Node ids the scheduler may dispatch now. All prerequisites must be terminal
 * (so the node sees either their result or their gap report), and no critical
 * prerequisite may have ended unusable.
 */
export function readyNodeIds(state) {
  if (state.status !== 'executing') return []
  return Object.values(state.nodes ?? {}).filter(node => {
    if (!['pending', 'needs_rework'].includes(node.status)) return false
    if (failedCriticalDependencies(state, node).length) return false
    const deps = Array.isArray(node.depends_on) ? node.depends_on : []
    return deps.every(id => {
      const dep = state.nodes?.[id]
      return Boolean(dep && isTerminalNodeStatus(dep.status))
    })
  }).map(node => node.id)
}

export function allNodesSettled(state) {
  const nodes = Object.values(state.nodes ?? {})
  return nodes.length > 0 && nodes.every(node => isTerminalNodeStatus(node.status))
}

export function countNodeStatuses(state) {
  const counts = {
    pending: 0, in_progress: 0, submitted: 0, passed: 0, passed_with_gaps: 0,
    needs_rework: 0, incomplete: 0, skipped: 0, blocked: 0, rejected: 0, aborted: 0,
  }
  for (const node of Object.values(state.nodes ?? {})) {
    if (Object.hasOwn(counts, node.status)) counts[node.status]++
  }
  return counts
}

export default {
  USABLE_NODE_STATUSES, TERMINAL_NODE_STATUSES, ACTIVE_NODE_STATUSES,
  isUsableNodeStatus, isTerminalNodeStatus, nodeHasResult, criticalDependencies,
  failedCriticalDependencies, markDependencySkips, readyNodeIds, allNodesSettled, countNodeStatuses,
}
