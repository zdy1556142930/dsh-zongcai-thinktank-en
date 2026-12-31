/**
 * Input contracts for 总裁智囊团. Pure functions, no DSH imports.
 * The hard team rule lives here: a Leader is mandatory and there are at least
 * three independent expert role slots. The Leader never counts as an expert.
 */

export class ZongcaiInputError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ZongcaiInputError'
    this.code = 'ZONGCAI_EN_INPUT_INVALID'
  }
}

export const MIN_EXPERTS = 3
export const MAX_EXPERTS = 32
export const ALLOWED_EFFECTS = ['approve_revised', 'proceed_original', 'needs_more_info', 'cancel']

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const fail = (message) => { throw new ZongcaiInputError(message) }

function requiredText(value, label) {
  if (typeof value !== 'string' || value.trim() === '') fail(`${label} 必须是非空字符串`)
  return value.trim()
}

function optionalText(value, label, fallback = '') {
  if (value === undefined || value === null) return fallback
  if (typeof value !== 'string') fail(`${label} 必须是字符串`)
  return value.trim()
}

/** Accept a single string or an array of strings. Kept deliberately generous for model input. */
export function textList(value, label, { required = false, allowObject = false } = {}) {
  let list = value
  if (list === undefined || list === null) list = []
  if (typeof list === 'string') {
    list = list.split(/\r?\n|[；;]/).map(s => s.replace(/^[-*•\d.、）)\s]+/, '').trim()).filter(Boolean)
  }
  if (!Array.isArray(list)) fail(`${label} 必须是字符串数组`)
  const result = []
  for (const [i, item] of list.entries()) {
    if (typeof item === 'string') {
      if (item.trim()) result.push(item.trim())
    } else if (allowObject && isObject(item)) {
      result.push(item)
    } else {
      fail(`${label}[${i}] 必须是非空字符串${allowObject ? '或对象' : ''}`)
    }
  }
  if (required && result.length === 0) fail(`${label} 至少包含一项`)
  return result
}

function assertKeysOnly(obj, allowed, label) {
  if (!isObject(obj)) fail(`${label} 必须是对象`)
  const extra = Object.keys(obj).filter(k => !allowed.includes(k))
  if (extra.length) fail(`${label} 含未知字段：${extra.join(', ')}`)
}

export function normalizeModel(raw, label) {
  assertKeysOnly(raw, ['provider', 'model', 'reasoning_effort', 'reasoningEffort', 'effort', 'max_tokens', 'maxTokens'], `${label}.model`)
  const provider = requiredText(raw.provider, `${label}.model.provider`)
  const model = requiredText(raw.model, `${label}.model.model`)
  const effort = raw.reasoning_effort ?? raw.reasoningEffort ?? raw.effort
  const normalized = { provider, model }
  if (effort !== undefined && effort !== null && effort !== '') normalized.reasoning_effort = requiredText(effort, `${label}.model.reasoning_effort`)
  const maxTokens = raw.max_tokens ?? raw.maxTokens
  if (maxTokens !== undefined && maxTokens !== null) {
    if (!Number.isInteger(maxTokens) || maxTokens < 1) fail(`${label}.model.max_tokens 必须是正整数`)
    normalized.max_tokens = maxTokens
  }
  return normalized
}

function normalizeRole(raw, label, { leader = false } = {}) {
  if (!isObject(raw)) fail(`${label} 必须是对象`)
  if (leader && (raw.id === undefined || raw.id === null || raw.id === '')) raw = { ...raw, id: 'leader' }
  const id = leader ? 'leader' : requiredText(raw.id, `${label}.id`)
  if (!leader && !/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(id)) fail(`${label}.id 只允许字母开头、字母/数字/下划线/连字符，最长 32 字符`)
  if (leader && id !== 'leader') fail('leader.id 必须为 "leader"')
  const role = requiredText(raw.role ?? raw.title ?? raw.name, `${label}.role`)
  const skills = textList(raw.skills, `${label}.skills`, { required: true })
  const knowledge = textList(raw.knowledge ?? raw.background, `${label}.knowledge`, { required: true })
  const techStack = textList(raw.tech_stack ?? raw.techStack, `${label}.tech_stack`)
  const discipline = optionalText(raw.discipline, `${label}.discipline`)
  const model = normalizeModel(raw.model, label)
  const normalized = {
    id, role, skills, knowledge, model,
    ...(discipline ? { discipline } : {}),
    ...(techStack.length ? { tech_stack: techStack } : {}),
    ...(optionalText(raw.responsibilities, `${label}.responsibilities`) ? { responsibilities: optionalText(raw.responsibilities, `${label}.responsibilities`) } : {}),
    ...(optionalText(raw.notes, `${label}.notes`) ? { notes: optionalText(raw.notes, `${label}.notes`) } : {}),
    ...(leader && raw.weights !== undefined ? { weights: raw.weights } : {}),
  }
  // Keep any extra user-provided descriptive fields, without allowing them to override normalized core fields.
  for (const [k, v] of Object.entries(raw)) {
    if (!(k in normalized) && !['id', 'role', 'title', 'name', 'skills', 'knowledge', 'background', 'tech_stack', 'techStack', 'discipline', 'model', 'responsibilities', 'notes', 'weights'].includes(k)) normalized[k] = v
  }
  return normalized
}

export function normalizeTeam(raw) {
  if (!isObject(raw)) fail('team 必须是对象')
  if (raw.leader === undefined || raw.leader === null) fail('必须提供 team.leader：总裁是必需且不可省略的角色')
  const leader = normalizeRole(raw.leader, 'team.leader', { leader: true })
  if (!Array.isArray(raw.experts)) fail('team.experts 必须是数组；专家由使用者选择，数量必须不少于 3')
  if (raw.experts.length < MIN_EXPERTS) fail(`专家数量为 ${raw.experts.length}，少于硬下限 ${MIN_EXPERTS}。至少需要三位专家；总裁是独立必需角色，不计入专家数量`)
  if (raw.experts.length > MAX_EXPERTS) fail(`专家数量 ${raw.experts.length} 超过本版本上限 ${MAX_EXPERTS}`)
  const experts = raw.experts.map((e, i) => normalizeRole(e, `team.experts[${i}]`))
  const ids = new Set(['leader'])
  for (const e of experts) {
    if (ids.has(e.id)) fail(`角色 id 重复或占用了保留值：${e.id}`)
    ids.add(e.id)
  }
  return { leader, experts }
}

export function normalizeMission(raw) {
  if (!isObject(raw)) fail('mission 必须是对象')
  const mission = structuredCloneSafe(raw)
  mission.title = requiredText(raw.title, 'mission.title')
  mission.background = requiredText(raw.background, 'mission.background')
  mission.objective = requiredText(raw.objective, 'mission.objective')
  mission.deliverables = textList(raw.deliverables, 'mission.deliverables')
  mission.acceptance_criteria = textList(raw.acceptance_criteria ?? raw.acceptanceCriteria, 'mission.acceptance_criteria')
  mission.attachments = textList(raw.attachments, 'mission.attachments', { allowObject: true })
  if (raw.constraints !== undefined) mission.constraints = raw.constraints
  return mission
}

export function normalizeOptions(raw) {
  if (raw === undefined || raw === null) raw = {}
  if (!isObject(raw)) fail('options 必须是对象')
  const maxAttempts = raw.max_attempts ?? raw.maxAttempts ?? 2
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 8) fail('options.max_attempts 必须是 1–8 的整数')
  const maxNodes = raw.max_nodes ?? raw.maxNodes ?? 24
  if (!Number.isInteger(maxNodes) || maxNodes < MIN_EXPERTS + 1 || maxNodes > 48) fail('options.max_nodes 必须是 4–48 的整数（至少容纳三位专家）')
  const failurePolicy = raw.failure_policy ?? raw.failurePolicy ?? 'continue'
  if (!['continue', 'escalate'].includes(failurePolicy)) fail('options.failure_policy 必须是 continue 或 escalate')
  const maxGapReworks = raw.max_gap_reworks ?? raw.maxGapReworks ?? 1
  if (!Number.isInteger(maxGapReworks) || maxGapReworks < 0 || maxGapReworks > 3) fail('options.max_gap_reworks 必须是 0–3 的整数')
  const maxParallelRaw = raw.max_parallel ?? raw.maxParallel ?? 'auto'
  let maxParallel = 'auto'
  if (maxParallelRaw !== 'auto') {
    if (!Number.isInteger(maxParallelRaw) || maxParallelRaw < 1 || maxParallelRaw > 6) fail('options.max_parallel 必须是 "auto" 或 1–6 的整数')
    maxParallel = maxParallelRaw
  }
  const autoCeiling = raw.auto_ceiling ?? raw.autoCeiling ?? 6
  if (!Number.isInteger(autoCeiling) || autoCeiling < 1 || autoCeiling > 6) fail('options.auto_ceiling 必须是 1–6 的整数')
  const providerDefaultLimit = raw.provider_default_limit ?? raw.providerDefaultLimit ?? 2
  if (!Number.isInteger(providerDefaultLimit) || providerDefaultLimit < 1 || providerDefaultLimit > 6) fail('options.provider_default_limit 必须是 1–6 的整数')
  const rawProviderLimits = raw.provider_limits ?? raw.providerLimits ?? {}
  if (!isObject(rawProviderLimits)) fail('options.provider_limits 必须是对象（键为 provider，值为 1–6）')
  const providerLimits = {}
  for (const [provider, limit] of Object.entries(rawProviderLimits)) {
    if (typeof provider !== 'string' || !provider.trim() || provider.length > 120) fail('options.provider_limits 的 provider 键必须是非空字符串（最长 120 字符）')
    if (!Number.isInteger(limit) || limit < 1 || limit > 6) fail(`options.provider_limits["${provider}"] 必须是 1–6 的整数`)
    providerLimits[provider.trim()] = limit
  }
  const attemptTimeoutMs = raw.attempt_timeout_ms ?? raw.attemptTimeoutMs ?? 1_800_000
  if (!Number.isInteger(attemptTimeoutMs) || attemptTimeoutMs < 30_000 || attemptTimeoutMs > 14_400_000) fail('options.attempt_timeout_ms 必须是 30000–14400000 的整数（30 秒至 4 小时）')
  const maxSearchQueries = raw.max_search_queries ?? raw.maxSearchQueries ?? 8
  if (!Number.isInteger(maxSearchQueries) || maxSearchQueries < 0 || maxSearchQueries > 50) fail('options.max_search_queries 必须是 0–50 的整数')
  const maxFetchedPages = raw.max_fetched_pages ?? raw.maxFetchedPages ?? 20
  if (!Number.isInteger(maxFetchedPages) || maxFetchedPages < 0 || maxFetchedPages > 100) fail('options.max_fetched_pages 必须是 0–100 的整数')
  const maxSameFailure = raw.max_same_failure ?? raw.maxSameFailure ?? 2
  if (!Number.isInteger(maxSameFailure) || maxSameFailure < 0 || maxSameFailure > 6) fail('options.max_same_failure 必须是 0–6 的整数（0 关闭熔断）')
  const evidenceCache = raw.evidence_cache ?? raw.evidenceCache ?? true
  if (typeof evidenceCache !== 'boolean') fail('options.evidence_cache 必须是布尔值')
  const autoSplitOnFailure = raw.auto_split_on_failure ?? raw.autoSplitOnFailure ?? false
  if (typeof autoSplitOnFailure !== 'boolean') fail('options.auto_split_on_failure 必须是布尔值')
  const hedgeAfterMs = raw.hedge_after_ms ?? raw.hedgeAfterMs ?? 0
  if (!Number.isInteger(hedgeAfterMs) || (hedgeAfterMs !== 0 && (hedgeAfterMs < 20 || hedgeAfterMs > 1_800_000))) fail('options.hedge_after_ms 必须为 0（关闭）或 20–1800000 的整数')
  const rawCascade = raw.model_cascade ?? raw.modelCascade ?? []
  if (!Array.isArray(rawCascade) || rawCascade.length > 4) fail('options.model_cascade 必须是最多 4 个模型路由的数组')
  const modelCascade = rawCascade.map((item, i) => normalizeModel(item, `options.model_cascade[${i}]`))
  const adaptiveRateLimit = raw.adaptive_rate_limit ?? raw.adaptiveRateLimit ?? true
  if (typeof adaptiveRateLimit !== 'boolean') fail('options.adaptive_rate_limit 必须是布尔值')
  const saturationQueries = raw.saturation_queries ?? raw.saturationQueries ?? 2
  if (!Number.isInteger(saturationQueries) || saturationQueries < 1 || saturationQueries > 10) fail('options.saturation_queries 必须是 1–10 的整数')
  const maxLowScoreReviews = raw.max_low_score_reviews ?? raw.maxLowScoreReviews ?? 3
  if (!Number.isInteger(maxLowScoreReviews) || maxLowScoreReviews < 0 || maxLowScoreReviews > 6) fail('options.max_low_score_reviews 必须是 0–6 的整数（0 关闭低分平台早停）')
  const cheapReviewScreen = raw.cheap_review_screen ?? raw.cheapReviewScreen ?? true
  if (typeof cheapReviewScreen !== 'boolean') fail('options.cheap_review_screen 必须是布尔值')
  const banditRouting = raw.bandit_routing ?? raw.banditRouting ?? true
  if (typeof banditRouting !== 'boolean') fail('options.bandit_routing 必须是布尔值')
  return {
    max_attempts: maxAttempts,
    max_nodes: maxNodes,
    failure_policy: failurePolicy,
    max_gap_reworks: maxGapReworks,
    max_parallel: maxParallel,
    auto_ceiling: autoCeiling,
    provider_default_limit: providerDefaultLimit,
    provider_limits: providerLimits,
    attempt_timeout_ms: attemptTimeoutMs,
    max_search_queries: maxSearchQueries,
    max_fetched_pages: maxFetchedPages,
    max_same_failure: maxSameFailure,
    evidence_cache: evidenceCache,
    auto_split_on_failure: autoSplitOnFailure,
    hedge_after_ms: hedgeAfterMs,
    adaptive_rate_limit: adaptiveRateLimit,
    saturation_queries: saturationQueries,
    max_low_score_reviews: maxLowScoreReviews,
    cheap_review_screen: cheapReviewScreen,
    bandit_routing: banditRouting,
    ...(modelCascade.length ? { model_cascade: modelCascade } : {}),
    ...(optionalText(raw.language, 'options.language') ? { language: optionalText(raw.language, 'options.language') } : {}),
    ...(raw.notes !== undefined ? { notes: optionalText(raw.notes, 'options.notes') } : {}),
  }
}

function cloneJson(value, label) {
  try {
    return JSON.parse(JSON.stringify(value))
  } catch {
    fail(`${label} 必须是可序列化的 JSON 数据`)
  }
}
function structuredCloneSafe(value) { return cloneJson(value, '输入') }

function normalizeStringArrayOrValue(value, label) {
  // Some leaders return one string where the contract asks for an array. Keep the
  // content and normalize to an array, but never invent substance.
  if (value === undefined || value === null) return []
  if (typeof value === 'string') return value.trim() ? [value.trim()] : []
  if (!Array.isArray(value)) return [String(value)]
  return value.filter(v => v !== undefined && v !== null)
}

/** Normalize structured data/evidence gaps reported by experts or reviewers. */
export function normalizeDataGaps(raw, label = 'data_gaps') {
  if (raw === undefined || raw === null) return []
  let list = raw
  if (typeof raw === 'string') list = raw.trim() ? [raw.trim()] : []
  if (!Array.isArray(list)) fail(`${label} 必须是字符串或对象数组`)
  if (list.length > 30) fail(`${label} 单次最多 30 项`)
  return list.map((item, i) => {
    if (typeof item === 'string') {
      if (!item.trim()) fail(`${label}[${i}] 必须是非空字符串或对象`)
      return { gap: item.trim() }
    }
    if (!isObject(item)) fail(`${label}[${i}] 必须是字符串或对象`)
    const out = { gap: requiredText(item.gap ?? item.missing ?? item.description ?? item.need, `${label}[${i}].gap`) }
    for (const [source, target] of [['why_unavailable', 'why_unavailable'], ['why', 'why_unavailable'], ['impact', 'impact']]) {
      if (item[source] !== undefined && item[source] !== null) out[target] = optionalText(item[source], `${label}[${i}].${target}`)
    }
    if (item.severity !== undefined && item.severity !== null) {
      const severity = String(item.severity).trim().toLowerCase()
      out.severity = ['blocking', 'nonblocking', 'non_blocking', 'limited', 'unknown'].includes(severity)
        ? (severity === 'non_blocking' ? 'nonblocking' : severity)
        : 'unknown'
    }
    if (item.search_attempts !== undefined && item.search_attempts !== null) out.search_attempts = item.search_attempts
    if (item.needed_for !== undefined && item.needed_for !== null) out.needed_for = normalizeStringArrayOrValue(item.needed_for, `${label}[${i}].needed_for`)
    if (item.sources_tried !== undefined && item.sources_tried !== null) out.sources_tried = normalizeStringArrayOrValue(item.sources_tried, `${label}[${i}].sources_tried`)
    return out
  })
}

export const CAPABILITY_KINDS = ['code_package', 'skill', 'dsh_plugin', 'model_api']

/**
 * A role asks for a missing software capability. Only generic search keywords
 * are sent to public search sources; task text, secrets and private data never
 * leave the mission archive through this path.
 */
export function normalizeCapabilityNeeds(raw, label = 'capability_needs') {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) fail(`${label} 必须是数组；没有缺口时写成 []`)
  if (raw.length > 3) fail(`${label} 单次最多 3 项，请合并同类能力缺口`)
  const normalized = []
  for (const [i, item] of raw.entries()) {
    if (!isObject(item)) fail(`${label}[${i}] 必须是对象`)
    const kind = requiredText(item.kind, `${label}[${i}].kind`)
    if (!CAPABILITY_KINDS.includes(kind)) fail(`${label}[${i}].kind 必须是 ${CAPABILITY_KINDS.join(' / ')}`)
    const need = requiredText(item.need, `${label}[${i}].need`)
    if (need.length > 500) fail(`${label}[${i}].need 过长（最多 500 字符）`)
    const why = optionalText(item.why, `${label}[${i}].why`)
    const queries = textList(item.search_queries ?? item.searchQueries, `${label}[${i}].search_queries`, { required: true })
    if (queries.length > 3) fail(`${label}[${i}].search_queries 最多 3 条通用检索词`)
    for (const [q, query] of queries.entries()) {
      if (query.length > 160) fail(`${label}[${i}].search_queries[${q}] 最多 160 字符`)
      if (/[\r\n\t]/.test(query)) fail(`${label}[${i}].search_queries[${q}] 不得包含换行或制表符`)
    }
    const deduped = [...new Set(queries.map(q => q.replace(/\s+/g, ' ').trim()))]
    normalized.push({ kind, need, why, search_queries: deduped, blocking: item.blocking === true })
  }
  return normalized
}

export function normalizeTriage(raw, mission) {
  if (!isObject(raw)) fail('总裁合理性诊断必须返回 JSON 对象')
  const verdict = raw.verdict
  if (!['proceed', 'revise', 'clarify', 'cancel'].includes(verdict)) fail('triage.verdict 必须是 proceed / revise / clarify / cancel')
  const assessment = requiredText(raw.assessment ?? raw.summary, 'triage.assessment')
  const rationale = optionalText(raw.rationale, 'triage.rationale', assessment)
  const complexity = ['simple', 'moderate', 'complex'].includes(raw.complexity) ? raw.complexity : 'moderate'
  let workflowMode = raw.workflow_mode ?? raw.workflowMode
  if (!['direct', 'workflow'].includes(workflowMode)) workflowMode = complexity === 'simple' ? 'direct' : 'workflow'
  const estimatedRaw = raw.estimated_nodes ?? raw.estimatedNodes
  let estimatedNodes = Number.isInteger(estimatedRaw) && estimatedRaw >= 1 && estimatedRaw <= 48 ? estimatedRaw : (workflowMode === 'direct' ? 1 : 4)
  if (workflowMode === 'direct') estimatedNodes = 1
  const result = {
    verdict,
    workflow_mode: workflowMode,
    complexity,
    estimated_nodes: estimatedNodes,
    workflow_rationale: optionalText(raw.workflow_rationale ?? raw.workflowRationale, 'triage.workflow_rationale'),
    topology: ['single', 'linear', 'dag', 'parallel_dag', 'hierarchical', 'adaptive'].includes(raw.topology) ? raw.topology : null,
    optimization_goal: ['speed', 'balanced', 'quality'].includes(raw.optimization_goal ?? raw.optimizationGoal) ? (raw.optimization_goal ?? raw.optimizationGoal) : null,
    optimization_algorithms: Array.isArray(raw.optimization_algorithms ?? raw.optimizationAlgorithms)
      ? [...new Set((raw.optimization_algorithms ?? raw.optimizationAlgorithms).filter(x => typeof x === 'string' && x.trim()).map(x => x.trim()))].slice(0, 8)
      : [],
    optimization_rationale: optionalText(raw.optimization_rationale ?? raw.optimizationRationale, 'triage.optimization_rationale'),
    assessment,
    rationale,
    issues: normalizeStringArrayOrValue(raw.issues, 'triage.issues'),
    assumptions: normalizeStringArrayOrValue(raw.assumptions, 'triage.assumptions'),
    recommended_changes: normalizeStringArrayOrValue(raw.recommended_changes ?? raw.recommendedChanges, 'triage.recommended_changes'),
    proposed_charter: raw.proposed_charter ?? raw.proposedCharter ?? raw.revised_charter ?? raw.revisedCharter ?? null,
    original_charter: raw.original_charter ?? null,
    capability_needs: normalizeCapabilityNeeds(raw.capability_needs ?? raw.capabilityNeeds, 'triage.capability_needs'),
    user_options: [],
  }
  if (verdict !== 'proceed') {
    const candidate = Array.isArray(raw.user_options) ? raw.user_options : []
    const options = []
    for (const [i, opt] of candidate.entries()) {
      if (!isObject(opt)) continue
      if (!ALLOWED_EFFECTS.includes(opt.effect)) continue
      const label = optionalText(opt.label, `triage.user_options[${i}].label`)
      if (!label || options.some(o => o.effect === opt.effect)) continue
      options.push({ label, effect: opt.effect, description: optionalText(opt.description, `triage.user_options[${i}].description`) })
    }
    const defaults = {
      approve_revised: { label: '采纳总裁的修订建议并继续', effect: 'approve_revised', description: '按修订后的任务目标、范围或约束执行。' },
      needs_more_info: { label: '暂缓，补充材料后再评估', effect: 'needs_more_info', description: '任务保持暂停，不启动专家执行。' },
      cancel: { label: '取消任务', effect: 'cancel', description: '本次任务不执行。' },
    }
    // Keep the Leader's labels/order; fill a missing decision path with safe defaults.
    for (const effect of ['approve_revised', 'needs_more_info', 'cancel']) {
      if (!options.some(o => o.effect === effect)) options.push(defaults[effect])
    }
    result.user_options = options
  }
  return result
}

function rewriteText(value) {
  return typeof value === 'string' ? value.trim() : JSON.stringify(value)
}

export function normalizePlan(raw, team, options) {
  if (!isObject(raw)) fail('总裁计划必须返回 JSON 对象')
  if (!Array.isArray(raw.nodes)) fail('plan.nodes 必须是数组')
  const maxNodes = options.max_nodes
  if (raw.nodes.length === 0) fail('plan.nodes 不能为空')
  if (raw.nodes.length > maxNodes) fail(`计划节点数 ${raw.nodes.length} 超过上限 ${maxNodes}`)
  const expertIds = new Set(team.experts.map(e => e.id))
  const seen = new Set()
  const nodes = []
  for (const [i, n] of raw.nodes.entries()) {
    if (!isObject(n)) fail(`plan.nodes[${i}] 必须是对象`)
    const id = requiredText(n.id, `plan.nodes[${i}].id`)
    if (!/^[A-Za-z][A-Za-z0-9_-]{0,19}$/.test(id)) fail(`节点 id 格式无效：${id}（字母开头，最多 20 位字母/数字/下划线/连字符）`)
    if (seen.has(id)) fail(`节点 id 重复：${id}`)
    seen.add(id)
    const owner = requiredText(n.owner, `${id}.owner`)
    if (!expertIds.has(owner)) fail(`节点 ${id} 的 owner=${owner} 不是已登记专家。可用专家：${[...expertIds].join(', ')}`)
    const dependsOn = n.depends_on ?? n.dependsOn ?? []
    if (!Array.isArray(dependsOn) || dependsOn.some(x => typeof x !== 'string')) fail(`节点 ${id}.depends_on 必须是字符串数组`)
    const deps = [...new Set(dependsOn)]
    if (deps.includes(id)) fail(`节点 ${id} 不能依赖自己`)
    for (const d of deps) if (!seen.has(d) && !raw.nodes.some(x => isObject(x) && x.id === d)) fail(`节点 ${id} 依赖不存在的节点 ${d}`)
    const criticalRaw = n.critical_depends_on ?? n.criticalDependsOn ?? n.hard_dependencies ?? n.hardDependencies ?? []
    if (!Array.isArray(criticalRaw) || criticalRaw.some(x => typeof x !== 'string')) fail(`节点 ${id}.critical_depends_on 必须是字符串数组`)
    const critical = [...new Set(criticalRaw)]
    for (const d of critical) if (!deps.includes(d)) fail(`节点 ${id}.critical_depends_on 只能包含 depends_on 中已声明的节点：${d}`)
    const acceptance = textList(n.acceptance_criteria ?? n.acceptanceCriteria, `${id}.acceptance_criteria`, { required: true })
    const task = requiredText(n.task ?? n.instructions ?? n.description, `${id}.task`)
    const title = requiredText(n.title, `${id}.title`)
    const deliverable = optionalText(n.deliverable ?? n.deliverable_format ?? n.output, `${id}.deliverable`, '书面分析与可核验成果')
    const estimatedMinutes = n.estimated_minutes ?? n.estimatedMinutes ?? 30
    if (!Number.isInteger(estimatedMinutes) || estimatedMinutes < 5 || estimatedMinutes > 480) fail(`节点 ${id}.estimated_minutes 必须是 5–480 的整数`)
    nodes.push({
      id,
      title,
      phase: optionalText(n.phase, `${id}.phase`, '执行'),
      owner,
      task,
      depends_on: deps,
      critical_depends_on: critical,
      acceptance_criteria: acceptance,
      deliverable,
      milestone_checkpoints: normalizeStringArrayOrValue(n.milestone_checkpoints ?? n.milestones, `${id}.milestones`),
      estimated_minutes: estimatedMinutes,
      ...(optionalText(n.technical_guidance ?? n.guidance, `${id}.technical_guidance`) ? { technical_guidance: optionalText(n.technical_guidance ?? n.guidance, `${id}.technical_guidance`) } : {}),
    })
  }
  // DAG cycle check.
  const byId = new Map(nodes.map(n => [n.id, n]))
  const color = new Map()
  const visit = (id) => {
    const c = color.get(id)
    if (c === 1) fail(`计划依赖图存在环，涉及节点 ${id}`)
    if (c === 2) return
    color.set(id, 1)
    for (const d of byId.get(id).depends_on) visit(d)
    color.set(id, 2)
  }
  for (const n of nodes) visit(n.id)
  for (const e of team.experts) {
    if (!nodes.some(n => n.owner === e.id)) fail(`专家 ${e.id}（${e.role}）没有任何实质任务节点。每位已选专家都必须有可检查的贡献；请补充分工或让使用者调整名单。`)
  }
  return {
    strategy: optionalText(raw.strategy, 'plan.strategy', '按节点依赖执行，总裁逐节点验收。'),
    restated_goal: optionalText(raw.restated_goal ?? raw.restatedGoal, 'plan.restated_goal'),
    quality_weights: raw.quality_weights ?? raw.qualityWeights ?? {},
    capability_needs: normalizeCapabilityNeeds(raw.capability_needs ?? raw.capabilityNeeds, 'plan.capability_needs'),
    nodes,
  }
}

export function normalizeReview(raw) {
  if (!isObject(raw)) fail('总裁评审必须返回 JSON 对象')
  const verdict = raw.verdict
  if (!['pass', 'pass_with_gaps', 'rework', 'reject', 'incomplete'].includes(verdict)) fail('review.verdict 必须是 pass / pass_with_gaps / rework / reject / incomplete')
  let score = raw.score
  if (score === undefined || score === null) score = null
  if (score !== null && (typeof score !== 'number' || !Number.isFinite(score) || score < 0 || score > 100)) fail('review.score 必须是 0–100 的数字或 null')
  const feedback = optionalText(raw.feedback ?? raw.guidance ?? raw.reason, 'review.feedback')
  if (['rework', 'reject', 'incomplete'].includes(verdict) && !feedback) fail('评审为 rework/reject/incomplete 时必须给出具体 feedback')
  return {
    verdict, score, feedback,
    strengths: normalizeStringArrayOrValue(raw.strengths, 'review.strengths'),
    defects: normalizeStringArrayOrValue(raw.defects, 'review.defects'),
    required_changes: normalizeStringArrayOrValue(raw.required_changes ?? raw.requiredChanges, 'review.required_changes'),
    criteria_results: Array.isArray(raw.criteria_results) ? raw.criteria_results : [],
    data_gaps: normalizeDataGaps(raw.data_gaps ?? raw.dataGaps, 'review.data_gaps'),
    capability_needs: normalizeCapabilityNeeds(raw.capability_needs ?? raw.capabilityNeeds, 'review.capability_needs'),
  }
}

export function normalizeResult(raw) {
  if (!isObject(raw)) fail('专家成果回执必须是 JSON 对象')
  const summary = optionalText(raw.summary ?? raw.conclusion, 'result.summary')
  const content = optionalText(raw.content ?? raw.content_markdown ?? raw.deliverable, 'result.content')
  const rawCompletion = raw.completion_status ?? raw.completionStatus ?? raw.status
  const completionStatus = ['completed_with_gaps', 'completedWithGaps', 'partial', 'completed-with-gaps'].includes(rawCompletion)
    ? 'completed_with_gaps'
    : ['cannot_complete', 'cannotComplete', 'incomplete', 'failed', 'blocked'].includes(rawCompletion)
      ? 'cannot_complete'
      : 'completed'
  const dataGaps = normalizeDataGaps(raw.data_gaps ?? raw.dataGaps, 'result.data_gaps')
  if (!summary && !content && completionStatus !== 'cannot_complete' && !dataGaps.length) {
    fail('专家成果必须包含 summary 或 content；只有明确报告无法完成或数据缺口时才可以用 data_gaps/limitations 说明')
  }
  return {
    summary: summary || content.slice(0, 280) || dataGaps[0]?.gap || '节点报告当前条件下无法完成，详见 limitations 与 data_gaps。',
    content,
    evidence: Array.isArray(raw.evidence) ? raw.evidence : [],
    artifacts: Array.isArray(raw.artifacts) ? raw.artifacts : [],
    limitations: normalizeStringArrayOrValue(raw.limitations, 'result.limitations'),
    unresolved: normalizeStringArrayOrValue(raw.unresolved, 'result.unresolved'),
    self_check: normalizeStringArrayOrValue(raw.self_check ?? raw.selfCheck, 'result.self_check'),
    requests: normalizeStringArrayOrValue(raw.requests ?? raw.needs, 'result.requests'),
    completion_status: completionStatus === 'completed' && dataGaps.length ? 'completed_with_gaps' : completionStatus,
    data_gaps: dataGaps,
    capability_needs: normalizeCapabilityNeeds(raw.capability_needs ?? raw.capabilityNeeds, 'result.capability_needs'),
    search_log: normalizeSearchLog(raw.search_log ?? raw.searchLog),
  }
}

/** Optional, bounded search telemetry used for evidence-cache hints. */
export function normalizeSearchLog(raw) {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) fail('result.search_log 必须是数组')
  if (raw.length > 100) fail('result.search_log 单次最多 100 项')
  return raw.map((item, i) => {
    if (typeof item === 'string') return { query: optionalText(item, `search_log[${i}]`, '') }
    if (!isObject(item)) fail(`result.search_log[${i}] 必须是字符串或对象`)
    const out = {}
    const query = optionalText(item.query ?? item.q, `search_log[${i}].query`)
    if (query) out.query = query.slice(0, 500)
    if (item.urls !== undefined || item.url !== undefined) {
      const urls = Array.isArray(item.urls) ? item.urls : (item.url ? [item.url] : [])
      out.urls = urls.filter(u => typeof u === 'string').slice(0, 20).map(u => u.slice(0, 1200))
    }
    if (typeof item.useful === 'boolean') out.useful = item.useful
    if (item.note !== undefined) out.note = optionalText(item.note, `search_log[${i}].note`).slice(0, 500)
    return out
  }).filter(x => x.query || x.urls?.length)
}

/** HTN subtask proposal used only after a repeated-failure circuit trip. */
export function normalizeSubtasks(raw, { max = 4 } = {}) {
  if (!isObject(raw)) fail('split.subtasks 必须是 JSON 对象')
  if (!Array.isArray(raw.subtasks)) fail('split.subtasks 必须是数组')
  if (raw.subtasks.length < 2 || raw.subtasks.length > max) fail(`split.subtasks 必须包含 2–${max} 个可独立执行的子任务`)
  const seen = new Set()
  const subtasks = raw.subtasks.map((s, i) => {
    if (!isObject(s)) fail(`split.subtasks[${i}] 必须是对象`)
    const title = requiredText(s.title, `split.subtasks[${i}].title`)
    const task = requiredText(s.task, `split.subtasks[${i}].task`)
    const acceptance = textList(s.acceptance_criteria ?? s.acceptanceCriteria, `split.subtasks[${i}].acceptance_criteria`, { required: true })
    const key = title.toLowerCase()
    if (seen.has(key)) fail(`split.subtasks 标题重复：${title}`)
    seen.add(key)
    const minutes = s.estimated_minutes ?? s.estimatedMinutes ?? 20
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 480) fail(`split.subtasks[${i}].estimated_minutes 必须是 5–480 的整数`)
    return {
      title, task, acceptance_criteria: acceptance,
      deliverable: optionalText(s.deliverable ?? s.output, `split.subtasks[${i}].deliverable`, '可核验子成果'),
      estimated_minutes: minutes,
      ...(optionalText(s.technical_guidance ?? s.guidance, `split.subtasks[${i}].technical_guidance`) ? { technical_guidance: optionalText(s.technical_guidance ?? s.guidance, `split.subtasks[${i}].technical_guidance`) } : {}),
    }
  })
  return { reason: optionalText(raw.reason, 'split.reason'), subtasks }
}

export function normalizeAdjudication(raw) {
  if (!isObject(raw)) fail('总裁裁决必须返回 JSON 对象')
  const candidateAssessments = raw.candidate_assessments ?? raw.candidateAssessments ?? raw.assessments
  if (!Array.isArray(candidateAssessments) || candidateAssessments.length === 0) fail('adjudication.candidate_assessments 至少需要一项')
  const backbone = requiredText(raw.backbone, 'adjudication.backbone')
  const adopted = raw.adopted
  const rejected = raw.rejected
  if (!Array.isArray(adopted)) fail('adjudication.adopted 必须是数组')
  if (!Array.isArray(rejected)) fail('adjudication.rejected 必须是数组')
  if (!Array.isArray(raw.conflicts)) fail('adjudication.conflicts 必须是数组；没有冲突时用空数组')
  return {
    ...cloneJson(raw, '裁决结果'),
    candidate_assessments: candidateAssessments,
    backbone,
    adopted,
    rejected,
    conflicts: raw.conflicts,
    unresolved_risks: normalizeStringArrayOrValue(raw.unresolved_risks ?? raw.unresolvedRisks, 'adjudication.unresolved_risks'),
    synthesis_brief: optionalText(raw.synthesis_brief ?? raw.synthesisBrief, 'adjudication.synthesis_brief'),
    data_gaps: normalizeDataGaps(raw.data_gaps ?? raw.dataGaps, 'adjudication.data_gaps'),
    capability_needs: normalizeCapabilityNeeds(raw.capability_needs ?? raw.capabilityNeeds, 'adjudication.capability_needs'),
  }
}

export function normalizeSynthesis(raw) {
  if (!isObject(raw)) fail('总裁综合必须返回 JSON 对象')
  const finalMarkdown = requiredText(raw.final_markdown ?? raw.finalMarkdown ?? raw.content_markdown, 'synthesis.final_markdown')
  return {
    title: optionalText(raw.title, 'synthesis.title', 'Zongcai Thinktank final deliverable'),
    final_markdown: finalMarkdown,
    artifacts: Array.isArray(raw.artifacts) ? raw.artifacts : [],
    executive_summary: optionalText(raw.executive_summary ?? raw.executiveSummary, 'synthesis.executive_summary'),
    source_map: Array.isArray(raw.source_map ?? raw.sourceMap) ? (raw.source_map ?? raw.sourceMap) : [],
    unresolved_risks: normalizeStringArrayOrValue(raw.unresolved_risks ?? raw.unresolvedRisks, 'synthesis.unresolved_risks'),
    quality_statement: optionalText(raw.quality_statement ?? raw.qualityStatement, 'synthesis.quality_statement'),
    verification: Array.isArray(raw.verification) ? raw.verification : [],
    data_gaps: normalizeDataGaps(raw.data_gaps ?? raw.dataGaps, 'synthesis.data_gaps'),
    capability_needs: normalizeCapabilityNeeds(raw.capability_needs ?? raw.capabilityNeeds, 'synthesis.capability_needs'),
  }
}

export { isObject, requiredText, optionalText }
