/**
 * Deterministic early-stop and cheap-screening primitives.
 *
 * - VOI/coverage-saturation analogue: stop repeating search when the recorded
 *   search window produced no new cache entries.
 * - SPRT-inspired sequential gate: stop after several consistently low review
 *   scores instead of waiting for an identical defect signature.
 * - Successive-halving analogue: eliminate clearly unusable submissions with a
 *   cheap deterministic screen before paying for a full judge call.
 */

export function searchSaturated(node, { window = 2 } = {}) {
  const history = Array.isArray(node?.search_history) ? node.search_history : []
  const n = Number.isInteger(window) ? Math.max(1, window) : 2
  if (history.length < n) return false
  const recent = history.slice(-n)
  return recent.every(item => item?.observed === true && Number(item?.novelty ?? 0) === 0)
}

/**
 * Sequential low-quality gate. It is an SPRT-style deterministic heuristic,
 * not a probabilistic posterior: `count` consecutive review scores at or below
 * `threshold` trip it. A missing score never trips.
 */
export function lowScorePlateau(node, { threshold = 60, count = 3 } = {}) {
  const reviews = Array.isArray(node?.reviews) ? node.reviews : []
  const n = Number.isInteger(count) ? Math.max(1, count) : 3
  if (reviews.length < n) return false
  return reviews.slice(-n).every(r => typeof r?.score === 'number' && r.score <= threshold)
}

/** Cheap screen run before the full judge; only unambiguous cases are filtered. */
export function cheapReviewScreen(result) {
  if (!result || typeof result !== 'object') {
    return { decision: 'incomplete', code: 'cheap_screen_empty', reason: '成果回执为空，无需调用完整复核即可判定未完成。' }
  }
  if (result.completion_status === 'cannot_complete') {
    return { decision: 'incomplete', code: 'cheap_screen_cannot_complete', reason: `专家明确报告无法完成${result.data_gaps?.[0]?.gap ? `：${result.data_gaps[0].gap}` : ''}；低成本预筛直接判定未完成，不消耗完整复核调用。` }
  }
  if (!String(result.content ?? '').trim() && !(result.artifacts?.length) && !String(result.summary ?? '').trim()) {
    return { decision: 'incomplete', code: 'cheap_screen_no_content', reason: '成果回执没有实质正文、产物或摘要，低成本预筛判定未完成。' }
  }
  return null
}

export default { searchSaturated, lowScorePlateau, cheapReviewScreen }
