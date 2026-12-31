/** 总裁智囊团 coordinator: deterministic gates around real Leader/expert agents. */
import path from 'node:path'
import { promises as fs } from 'node:fs'
import { MissionStore } from './store.mjs'
import { MissionControl, TERMINAL_STATUSES, PAUSABLE_STATUSES } from './control.mjs'
import {
  MIN_EXPERTS, ALLOWED_EFFECTS, ZongcaiInputError,
  normalizeMission, normalizeTeam, normalizeOptions, normalizeTriage, normalizePlan,
  normalizeReview, normalizeResult, normalizeAdjudication, normalizeSynthesis, normalizeSubtasks, requiredText, isObject,
} from './validation.mjs'
import {
  leaderTriagePrompt, leaderPlanPrompt, expertPrompt, leaderReviewPrompt, leaderSplitPrompt,
  leaderAdjudicatePrompt, leaderSynthesizePrompt, directSolvePrompt,
} from './prompts.mjs'
import { CapabilityDiscovery, CAPABILITY_KIND_LABELS, eligible, riskFor, evaluateCandidates, autoApprovalPolicy } from './capabilities.mjs'
import { taskTextFromState } from './catalog.mjs'
import { expertForNode, modelLabel } from './assignment.mjs'
import { EvolutionEngine } from './evolution.mjs'
import { selectWorkflowStrategy, optimizeWorkflowPlan, isWorkflowAlgorithm, algorithmById, workflowAcquisitionNeeds, WORKFLOW_ALGORITHMS } from './workflow.mjs'
import { markDependencySkips, allNodesSettled, isTerminalNodeStatus, nodeHasResult, countNodeStatuses, readyNodeIds } from './resilience.mjs'
import { prioritizeReadyNodes, criticalPathAnalysis, failureSignature, shouldTripFailureBreaker } from './scheduler.mjs'
import { createEvidenceCache, addEvidence } from './evidence-cache.mjs'
import { AdaptiveLimiter, throttleInfo } from './rate-control.mjs'
import { AutoConcurrencyManager } from './auto-concurrency.mjs'
import { searchSaturated, lowScorePlateau, cheapReviewScreen } from './early-stop.mjs'
import { selectBanditArm, recordBanditPull, recordBanditOutcome } from './model-bandit.mjs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const PLUGIN_PACKAGE = require('../package.json')

function parseJsonArg(text, label) {
  if (isObject(text)) return text
  if (typeof text !== 'string' || !text.trim()) throw new ZongcaiInputError(`${label} 必须提供 JSON 对象字符串`)
  try {
    const value = JSON.parse(text)
    if (!isObject(value)) throw new Error('根值不是对象')
    return value
  } catch (error) {
    throw new ZongcaiInputError(`${label} 不是合法 JSON 对象：${error.message}`)
  }
}

/** Parse a model reply that should be JSON, tolerating one fenced block or surrounding prose. */
export function parseModelJson(text, label) {
  if (typeof text !== 'string' || !text.trim()) throw new ZongcaiInputError(`${label} 返回了空内容`)
  const raw = text.replace(/^\uFEFF/, '').trim()
  const attempts = [raw]
  const fence = raw.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fence) attempts.push(fence[1].trim())
  const first = raw.indexOf('{')
  const last = raw.lastIndexOf('}')
  if (first >= 0 && last > first) attempts.push(raw.slice(first, last + 1))
  for (const candidate of attempts) {
    try {
      const value = JSON.parse(candidate)
      if (!isObject(value)) throw new Error('根值不是对象')
      return value
    } catch { /* Try the next tolerant extraction. */ }
  }
  const error = new ZongcaiInputError(`${label} 没有返回可解析的 JSON 对象。原始回复预览：${raw.slice(0, 500)}`)
  error.rawText = text
  throw error
}

function safeWarn(ctx, message) {
  try { ctx.logger?.warn?.(`[zongcai-en] ${message}`) } catch { /* Logging is best effort. */ }
}

function roleModel(role) {
  const options = { provider: role.model.provider, model: role.model.model }
  if (role.model.reasoning_effort) options.reasoningEffort = role.model.reasoning_effort
  if (role.model.max_tokens) options.maxTokens = role.model.max_tokens
  return options
}

export class Coordinator {
  constructor(ctx, config = {}) {
    this.ctx = ctx
    this.store = new MissionStore(config)
    this.discovery = config.capabilityDiscovery ?? new CapabilityDiscovery(ctx, config.capability ?? {})
    this.controls = config.controls ?? new MissionControl(this)
    this.evolution = config.evolutionEngine ?? (config.evolution === false ? null : new EvolutionEngine({
      brand: 'zongcai-en', packageName: PLUGIN_PACKAGE.name, version: PLUGIN_PACKAGE.version,
      ...(config.evolution ?? {}),
    }))
    this.workflowAcquisitionEnabled = config.workflowAcquisition !== false
    this.adaptiveLimiter = config.adaptiveLimiter ?? config.limiter ?? new AdaptiveLimiter({ min: 1, max: 6, initial: 2, ...(config.rateControl ?? {}) })
    this.autoConcurrency = config.concurrencyManager ?? new AutoConcurrencyManager({ sampler: config.hardwareSampler, rateControl: config.rateControl ?? {} })
    const disposeDeadline = Number(config.roleDisposeDeadlineMs ?? 60_000)
    this.roleDisposeDeadlineMs = Number.isFinite(disposeDeadline) ? Math.max(1000, Math.min(60_000, disposeDeadline)) : 60_000
  }

  failurePolicy(state) {
    return state.options?.failure_policy === 'escalate' ? 'escalate' : 'continue'
  }

  maxGapReworks(state) {
    const value = state.options?.max_gap_reworks
    return Number.isInteger(value) ? value : 1
  }

  optimization(state) {
    const o = state?.options ?? {}
    return {
      max_parallel: Number.isInteger(o.max_parallel) ? o.max_parallel : 'auto',
      auto_ceiling: Number.isInteger(o.auto_ceiling) ? o.auto_ceiling : 6,
      provider_default_limit: Number.isInteger(o.provider_default_limit) ? o.provider_default_limit : 2,
      provider_limits: o.provider_limits && typeof o.provider_limits === 'object' ? o.provider_limits : {},
      attempt_timeout_ms: Number.isInteger(o.attempt_timeout_ms) ? o.attempt_timeout_ms : 1_800_000,
      max_search_queries: Number.isInteger(o.max_search_queries) ? o.max_search_queries : 8,
      max_fetched_pages: Number.isInteger(o.max_fetched_pages) ? o.max_fetched_pages : 20,
      max_same_failure: Number.isInteger(o.max_same_failure) ? o.max_same_failure : 2,
      evidence_cache: o.evidence_cache !== false,
      auto_split_on_failure: o.auto_split_on_failure === true,
      hedge_after_ms: Number.isInteger(o.hedge_after_ms) ? o.hedge_after_ms : 0,
      adaptive_rate_limit: o.adaptive_rate_limit !== false,
      saturation_queries: Number.isInteger(o.saturation_queries) ? o.saturation_queries : 2,
      max_low_score_reviews: Number.isInteger(o.max_low_score_reviews) ? o.max_low_score_reviews : 3,
      cheap_review_screen: o.cheap_review_screen !== false,
      bandit_routing: o.bandit_routing !== false,
    }
  }

  maxSameFailure(state) { return this.optimization(state).max_same_failure }

  /** DAAO-style initial difficulty route plus FrugalGPT-style retry escalation. */
  cascadeRouteForAttempt(state, node, attempt) {
    const cascade = state?.options?.model_cascade
    if (!Array.isArray(cascade) || !cascade.length) return null
    const tier = state.plan?.optimization?.difficulty?.[node.id]?.tier ?? 'medium'
    const base = tier === 'high' ? cascade.length - 1 : tier === 'low' ? 0 : Math.min(1, cascade.length - 1)
    const initialIndex = Math.min(cascade.length - 1, base + Math.max(0, attempt - 1))
    const index = attempt > 1 && state.options?.bandit_routing !== false
      ? selectBanditArm(node.route_stats, cascade.length, initialIndex)
      : initialIndex
    return cascade[Math.min(cascade.length - 1, index)]
  }

  /** User dashboard override > scheduler cascade > expert base model. */
  applyRouteForAttempt(state, node, attempt) {
    const route = this.cascadeRouteForAttempt(state, node, attempt)
    if (node.model_override) {
      node.routing = { source: 'user_override', attempt, model: node.model_override }
      return
    }
    if (route) {
      node.cascade_route = route
      const cascade = Array.isArray(state.options?.model_cascade) ? state.options.model_cascade : []
      const index = cascade.findIndex(m => m.provider === route.provider && m.model === route.model)
      node.route_stats = recordBanditPull(node.route_stats, cascade.length, Math.max(0, index), attempt)
      node.routing = { source: 'model_cascade', attempt, model: route, cascade_index: index >= 0 ? index : 0 }
      return
    }
    delete node.cascade_route
    const base = state.team.experts.find(r => r.id === node.owner)?.model
    node.routing = { source: 'expert_base', attempt, model: base ?? null }
  }

  async loadEvidenceCache(workspace, state) {
    if (!this.optimization(state).evidence_cache) return null
    try {
      const parsed = JSON.parse(await this.store.readText(workspace, state.id, 'evidence-cache.json'))
      if (parsed && Array.isArray(parsed.entries)) return parsed
    } catch { /* First attempt or unreadable cache: rebuild from this submission. */ }
    return createEvidenceCache()
  }

  recordRouteOutcome(node, success) {
    const index = node?.routing?.cascade_index
    if (!Number.isInteger(index)) return
    node.route_stats = recordBanditOutcome(node.route_stats, index, success, node.last_attempt_metrics?.duration_ms ?? 0, node.attempts)
  }

  async rememberEvidence(workspace, state, node, attempt, result, cache) {
    if (!cache) return 0
    const added = addEvidence(cache, node.id, attempt, result)
    await this.store.writeJson(workspace, state.id, 'evidence-cache.json', cache)
    state.evidence_cache = { entries: cache.entries.length, updated_at: cache.updated_at }
    return added
  }

  budgetSummary(state) {
    const o = this.optimization(state)
    return {
      ...o,
      model_cascade_count: Array.isArray(state?.options?.model_cascade) ? state.options.model_cascade.length : 0,
      rate_control: state?.concurrency?.global_window ?? this.adaptiveLimiter?.snapshot?.() ?? null,
      auto_concurrency: state?.concurrency?.decision ?? null,
    }
  }

  /** Provider used by the next attempt, including user override / cascade route. */
  providerForNodeAttempt(state, node, attempt = node.attempts + 1) {
    if (node?.model_override?.provider) return node.model_override.provider
    const route = this.cascadeRouteForAttempt(state, node, attempt)
    if (route?.provider) return route.provider
    return state.team.experts.find(r => r.id === node.owner)?.model?.provider ?? 'unknown'
  }

  async selectAutoConcurrentNodes(args, exec) {
    const { workspace, state } = await this.loadForExec({ mission_id: requiredText(args.mission_id, 'mission_id') }, exec)
    const orderedIds = Array.isArray(args.ordered_ids) ? [...new Set(args.ordered_ids)] : []
    const entries = orderedIds.filter(id => state.nodes?.[id]).map(id => {
      const node = state.nodes[id]
      return { id, provider: this.providerForNodeAttempt(state, node) }
    })
    const otherActiveTasks = [...this.controls.runs.values()].filter(run => run.missionId !== state.id && run.sessionId === state.controller_agent_id).length
    const decision = this.autoConcurrency.decide({
      state, ordered: entries, remaining: args.remaining_steps ?? Infinity, otherActiveTasks,
    })
    await this.save(workspace, state)
    return decision
  }

  markNodeIncomplete(node, reason, code) {
    node.status = 'incomplete'
    node.incomplete_reason = reason
    node.incomplete_code = code
    node.last_error = { message: reason, time: new Date().toISOString() }
  }

  reconcileNodeState(state) {
    const skipped = markDependencySkips(state)
    const settled = allNodesSettled(state)
    const readyForAdjudication = state.status === 'executing' && settled
    if (readyForAdjudication) state.status = 'ready_for_adjudication'
    return { skipped, allSettled: settled, readyForAdjudication }
  }

  async settleNodeChanges(workspace, state) {
    const settle = this.reconcileNodeState(state)
    for (const id of settle.skipped) {
      await this.event(workspace, state, 'node/skipped', {
        node: id, reason: state.nodes[id]?.skip_reason, blocked_by: state.nodes[id]?.blocked_by ?? [],
      })
    }
    if (settle.readyForAdjudication) {
      await this.event(workspace, state, 'mission/ready-for-adjudication', {
        reason: 'all_nodes_settled', counts: countNodeStatuses(state),
      })
    }
    this.enterCapabilityGate(state)
    return settle
  }

  dataGapsForState(state) {
    const gaps = []
    for (const node of Object.values(state.nodes ?? {})) {
      for (const gap of node.result?.data_gaps ?? []) gaps.push({ node_id: node.id, ...gap })
    }
    for (const gap of state.synthesis?.data_gaps ?? []) gaps.push({ node_id: 'synthesis', ...gap })
    return gaps
  }

  gapLines(state) {
    const lines = []
    const nodes = Object.values(state.nodes ?? {})
    for (const node of nodes) {
      if (['incomplete', 'rejected', 'blocked'].includes(node.status)) {
        lines.push(`- Incomplete node ${node.id} ${node.title}: ${node.incomplete_reason || node.last_error?.message || 'No specific reason recorded'}`)
      }
    }
    for (const node of nodes) {
      if (node.status === 'skipped') {
        lines.push(`- Skipped node ${node.id} ${node.title}: ${node.skip_reason || node.incomplete_reason || 'A critical prerequisite was not completed'}`)
      }
    }
    for (const node of nodes) {
      const gaps = node.result?.data_gaps ?? []
      if (!gaps.length && node.status === 'passed_with_gaps') {
        lines.push(`- Node passed with gaps ${node.id} ${node.title}: ${node.last_review?.feedback || 'The review accepted disclosed gaps'}`)
      }
      for (const gap of gaps) {
        const details = [gap.gap]
        if (gap.why_unavailable) details.push(`Why unavailable: ${gap.why_unavailable}`)
        if (gap.impact) details.push(`Impact: ${gap.impact}`)
        if (gap.severity) details.push(`Severity: ${gap.severity}`)
        lines.push(`- Data/evidence gap ${node.id} ${node.title}: ${details.join('; ')}`)
      }
    }
    for (const gap of state.synthesis?.data_gaps ?? []) {
      const details = [gap.gap]
      if (gap.why_unavailable) details.push(`Why unavailable: ${gap.why_unavailable}`)
      if (gap.impact) details.push(`Impact: ${gap.impact}`)
      if (gap.severity) details.push(`Severity: ${gap.severity}`)
      lines.push(`- Additional gap reported at synthesis: ${details.join('; ')}`)
    }
    return [...new Set(lines)]
  }

  appendGapAppendix(state) {
    if (!state.synthesis) return
    const lines = this.gapLines(state)
    if (!lines.length) return
    if (String(state.synthesis.final_markdown ?? '').includes('Data gaps and unfinished items (system record)')) return
    const appendix = [
      '---', '',
      '## Data gaps and unfinished items (system record)', '',
      '> The host appended this section from node execution, review and dependency records so that gaps and unfinished work are disclosed completely. It does not replace the conclusions in the body.', '',
      ...lines,
    ].join('\n')
    state.synthesis.final_markdown = `${String(state.synthesis.final_markdown ?? '').trimEnd()}\n\n${appendix}\n`
  }

  workspace(exec) {
    if (!exec?.agent) throw new Error('总裁智囊团工具必须由任务主持人会话调用')
    return this.ctx.workingDirectory.ensure(exec.agent, exec.signal)
  }

  /**
   * Run one state-mutating tool under a child signal linked to the parent.
   * Immediate interrupt / abort-node cancel only this child role; a safe pause
   * never aborts the role and applies after its committed result is saved.
   */
  async controlled(args, exec, label, kind, fn) {
    const workspace = await this.workspace(exec)
    const run = this.controls.begin(args, exec, label, kind, workspace)
    if (!run) return fn(args, exec)
    this.controls.rememberWorkspace(run.sessionId, workspace)
    const effectiveExec = { ...exec, signal: run.signal }
    const stopRequested = () => Boolean(run.userInterrupted || run.userCancelled || run.abortedNode || run.externalAborted || run.signal.aborted)
    try {
      if (run.signal.aborted) throw run.signal.reason ?? new Error('任务被实时打断')
      const result = await fn(args, effectiveExec)
      if (stopRequested()) return await this.finishInterruption(run, result)
      if (run.pauseRequested) return await this.finishSafePause(run, result)
      return result
    } catch (error) {
      if (stopRequested()) {
        const result = await this.finishInterruption(run, undefined, error)
        if (run.userInterrupted || run.userCancelled || run.abortedNode) return result
      }
      if (run.pauseRequested) return await this.finishSafePause(run, undefined, error)
      throw error
    } finally {
      this.controls.end(run)
    }
  }

  async finishInterruption(run, priorResult, error) {
    const workspace = run.workspace
    const state = await this.store.load(workspace, run.missionId)
    const terminal = TERMINAL_STATUSES.has(state.status)
    if (run.userCancelled) {
      if (!terminal) await this.controls.markCancelled(workspace, state, 'active')
      return { ok: true, message: '用户已通过图形看板实时终止本次任务。任务已关闭，不继续后续节点；已产出的中间文件保留，不可当作最终交付。', data: this.summary(state) }
    }
    if (terminal) return priorResult ?? { ok: true, message: `任务已到终态 ${state.status}。`, data: this.summary(state) }
    // An interruption may happen just after a role committed its result. In
    // that case keep the committed result and pause the next safe boundary.
    if (error) {
      state.last_error = null
      for (const node of Object.values(state.nodes ?? {})) {
        if (node.last_error && ['pending', 'needs_rework', 'submitted', 'in_progress'].includes(node.status)) node.last_error = null
      }
    }
    const from = state.status === 'paused' ? state.paused_from_status : state.status
    let mode = 'active'
    let reason = run.userInterrupted ? 'user_interrupt' : run.abortedNode ? 'node_aborted' : 'external_cancel_signal'
    let nodeId = null
    if (run.abortedNode) {
      nodeId = run.abortedNode.nodeId
      const node = state.nodes?.[nodeId]
      if (node && node.status !== 'passed') {
        node.aborted_from_status = node.status
        node.status = 'aborted'
        node.last_error = null
        await this.event(workspace, state, 'node/aborted', { node: nodeId, from: node.aborted_from_status, mode: 'active_abort', requested_at: run.abortedNode.at })
      }
    }
    const roleInfo = run.role ?? run.lastRole
    const pause = {
      at: new Date().toISOString(), reason, mode, label: run.label, role: roleInfo?.role ?? null, model: roleInfo?.model ?? null,
      ...(nodeId ? { node_id: nodeId } : {}),
      interrupted: Boolean(error), committed_before_interrupt: !error,
    }
    state.paused_from_status = PAUSABLE_STATUSES.has(from) ? from : 'executing'
    state.status = 'paused'
    state.pause = pause
    await this.store.writeJson(workspace, state.id, 'pause.json', pause)
    await this.event(workspace, state, 'mission/paused', { ...pause, from: state.paused_from_status })
    await this.save(workspace, state)
    if (run.externalAborted && !run.userInterrupted && !run.abortedNode) {
      const wrapped = new Error('任务被取消信号中断；已保存可恢复的暂停状态。请先调用 zongcai_en_status 查看。')
      wrapped.code = 'ZONGCAI_EN_INTERRUPTED'
      wrapped.cause = error
      throw wrapped
    }
    const message = run.abortedNode
      ? `用户已通过图形看板立即中止节点 ${nodeId}。该节点标记为 aborted，整个任务停在 paused；未完成调用未消耗有效尝试。请停止调用 zongcai_en_*，等待用户在看板调整并重新启用该节点后继续，或中止整个任务；不要绕过该节点。`
      : `用户已通过图形看板实时打断当前角色调用。任务停在 paused，可恢复阶段 ${state.paused_from_status}；此前已提交成果保留，未完成调用不算有效尝试。用户可先调整任务内容、验收或提示词，再点击继续。请停止调用 zongcai_en_* 推进工具，向用户如实说明已打断，不要重复或编造成果。`
    return { ok: true, message, data: { ...this.summary(state), interrupted: Boolean(error), aborted_node_id: nodeId } }
  }

  async finishSafePause(run, priorResult, error) {
    const workspace = run.workspace
    const state = await this.store.load(workspace, run.missionId)
    if (TERMINAL_STATUSES.has(state.status)) return priorResult ?? { ok: true, message: `任务已到终态 ${state.status}。`, data: this.summary(state) }
    const from = state.status === 'paused' ? state.paused_from_status : state.status
    const roleInfo = run.role ?? run.lastRole
    const pause = {
      at: new Date().toISOString(), reason: 'user_pause_safe', mode: 'safe_boundary',
      label: run.label, role: roleInfo?.role ?? null, model: roleInfo?.model ?? null,
      interrupted: false, committed_before_pause: !error, ...(error ? { completed_with_error: true } : {}),
    }
    state.paused_from_status = PAUSABLE_STATUSES.has(from) ? from : 'executing'
    state.status = 'paused'
    state.pause = pause
    await this.store.writeJson(workspace, state.id, 'pause.json', pause)
    await this.event(workspace, state, 'mission/paused', { ...pause, from: state.paused_from_status })
    await this.save(workspace, state)
    if (error) throw error
    return { ok: true, message: `用户请求安全暂停：当前角色步骤已正常完成并保存，任务现已暂停在下一节点启动前（可恢复阶段 ${state.paused_from_status}）。请停止调用 zongcai_en_*；等待用户在看板查看已保存成果、决定是否调整，再点击继续。`, data: { ...this.summary(state), safe_pause: true, committed_before_pause: true } }
  }

  async event(workspace, state, type, data = {}) {
    await this.store.appendEvent(workspace, state.id, { type, ...data })
  }

  async preflight(team, signal, options = {}) {
    const llm = this.ctx.get?.('llm')
    if (!llm) throw new Error('模型路由预检不可用：DSH 的 llm 服务未装载')
    const checks = []
    for (const role of [team.leader, ...team.experts]) {
      const config = { provider: role.model.provider, model: role.model.model, ...(role.model.reasoning_effort ? { reasoningEffort: role.model.reasoning_effort } : {}), ...(role.model.max_tokens ? { maxTokens: role.model.max_tokens } : {}) }
      try {
        await llm.resolveCallConfig(config, signal)
        checks.push({ role_id: role.id, provider: role.model.provider, model: role.model.model, effort: role.model.reasoning_effort ?? null, ok: true })
      } catch (error) {
        const hint = `角色 ${role.id}（${role.role}）的模型路由不可用：${role.model.provider} / ${role.model.model}${role.model.reasoning_effort ? ` / effort=${role.model.reasoning_effort}` : ''}。请让用户在 DSH 中接入或选择已授权模型，勿在对话中发送 API 密钥。原因：${error?.message ?? error}`
        const wrapped = new Error(hint)
        wrapped.code = 'ZONGCAI_EN_MODEL_ROUTE_UNAVAILABLE'
        wrapped.cause = error
        throw wrapped
      }
    }
    for (const [i, model] of (options.model_cascade ?? []).entries()) {
      try {
        await llm.resolveCallConfig(roleModel({ model }), signal)
        checks.push({ role_id: `cascade-${i + 1}`, scope: 'model_cascade', provider: model.provider, model: model.model, effort: model.reasoning_effort ?? null, ok: true })
      } catch (error) {
        const hint = `options.model_cascade[${i}] 的模型路由不可用：${model.provider} / ${model.model}。请先在 DSH 接入/授权该模型，或从级联中移除它。原因：${error?.message ?? error}`
        const wrapped = new Error(hint)
        wrapped.code = 'ZONGCAI_EN_MODEL_ROUTE_UNAVAILABLE'
        wrapped.cause = error
        throw wrapped
      }
    }
    return checks
  }

  async assertNodeModelRoute(model, nodeId) {
    const llm = this.ctx.get?.('llm')
    if (!llm) throw new Error('模型路由预检不可用：DSH 的 llm 服务未装载')
    try {
      await llm.resolveCallConfig(roleModel({ model }))
    } catch (error) {
      const hint = `节点 ${nodeId} 的新模型路由不可用：${model.provider} / ${model.model}${model.reasoning_effort ? ` / effort=${model.reasoning_effort}` : ''}。请选择当前 DSH 已接入并已授权的其他模型；该次改派未保存，节点和任务仍保持原状。原因：${error?.message ?? error}`
      const wrapped = new Error(hint)
      wrapped.code = 'ZONGCAI_EN_MODEL_ROUTE_UNAVAILABLE'
      wrapped.cause = error
      throw wrapped
    }
  }

  async callRole(role, { label, prompt, parent, signal, isLeader = false, runSignal, timeoutMs = 0 }) {
    const config = { provider: this.store.provider || 'spawn', rolePreset: this.store.rolePreset || undefined }
    const subagents = this.ctx.get?.('subagents')
    if (!subagents) throw new Error('DSH 子代理服务不可用，无法启动总裁/专家角色')
    const provider = subagents.getProvider(config.provider)
    if (!provider) throw new Error(`DSH 子代理提供者 "${config.provider}" 未注册，无法启动总裁/专家角色`)
    if (!provider.capabilities?.agentOptions) throw new Error(`子代理提供者 "${config.provider}" 不支持独立模型选择`)
    if (config.rolePreset && !provider.capabilities?.agentPreset) throw new Error(`子代理提供者 "${config.provider}" 不支持独立角色预设`)
    const liveRun = this.controls.runForSignal(runSignal ?? signal)
    if (liveRun) this.controls.setRole(liveRun, { roleId: role.id, role: role.role, label, model: `${role.model.provider} / ${role.model.model}`, isLeader })
    let onAbort
    const abortPromise = new Promise((_, reject) => {
      onAbort = () => reject(signal?.reason instanceof Error ? signal.reason : new Error('任务已取消，角色调用中止'))
      if (signal?.aborted) onAbort()
      else signal?.addEventListener?.('abort', onAbort, { once: true })
    })
    let activation
    try {
      const starting = subagents.startActivation({
        provider: config.provider,
        label,
        prompt: [{ type: 'text', text: prompt }],
        parent,
        ...(config.rolePreset ? { agentPreset: config.rolePreset } : {}),
        agentOptions: roleModel(role),
        // Leader/expert children live at absolute depth 1. The role preset has
        // no delegation tools, so they cannot recruit additional agents.
        maxDepth: 1,
        signal,
        delivery: 'caller',
      })
      activation = await Promise.race([starting, abortPromise])
      if (signal?.aborted) starting.then(value => value?.dispose?.()).catch(() => {})
    } catch (error) {
      signal?.removeEventListener?.('abort', onAbort)
      if (liveRun) this.controls.clearRole(liveRun, label)
      const wrapped = new Error(`启动${isLeader ? '总裁' : '专家'}角色 ${role.id} 失败（${role.model.provider}/${role.model.model}）：${error?.message ?? error}`)
      wrapped.code = error?.code ?? 'ZONGCAI_EN_ACTIVATION_FAILED'
      wrapped.cause = error
      throw wrapped
    }
    let result
    let timedOut = false
    let timeoutTimer
    const timeoutPromise = new Promise((_, reject) => {
      if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return
      timeoutTimer = setTimeout(() => {
        timedOut = true
        const timeoutError = new Error(`${role.id} 的本次尝试超过 ${Math.round(timeoutMs / 1000)} 秒硬预算，已中止并回收角色资源`)
        timeoutError.code = 'ZONGCAI_EN_ROLE_TIMEOUT'
        reject(timeoutError)
      }, timeoutMs)
      timeoutTimer.unref?.()
    })
    try {
      result = await Promise.race([activation.result, abortPromise, timeoutPromise])
    } finally {
      clearTimeout(timeoutTimer)
      signal?.removeEventListener?.('abort', onAbort)
      if (signal?.aborted) {
        // Responsiveness beats waiting for a provider that ignores cancellation.
        // The UI/mission records the stop immediately; release resources in the
        // background and cap our wait for resource cleanup at 60 seconds.
        let deadlineTimer
        const deadline = new Promise(resolve => {
          deadlineTimer = setTimeout(() => { safeWarn(this.ctx, `角色 ${role.id} 的资源释放超过 ${Math.round(this.roleDisposeDeadlineMs / 1000)} 秒上限；任务已停止，不再等待提供者收尾`); resolve('dispose-deadline') }, this.roleDisposeDeadlineMs)
          deadlineTimer.unref?.()
        })
        Promise.race([Promise.resolve().then(() => activation.dispose()), deadline])
          .catch(error => safeWarn(this.ctx, `释放角色 ${role.id} 失败：${error?.message ?? error}`))
          .finally(() => clearTimeout(deadlineTimer))
      } else {
        try { await activation.dispose() } catch (error) { safeWarn(this.ctx, `释放角色 ${role.id} 失败：${error?.message ?? error}`) }
      }
      if (liveRun) this.controls.clearRole(liveRun, label)
    }
    if (signal?.aborted) throw new Error('任务已取消，角色调用中止')
    if (timedOut) {
      const timeoutError = new Error(`${role.id} 的本次尝试超过 ${Math.round(timeoutMs / 1000)} 秒硬预算，已中止并记录为一次失败尝试`)
      timeoutError.code = 'ZONGCAI_EN_ROLE_TIMEOUT'
      throw timeoutError
    }
    const stop = typeof result?.stopReason === 'string' ? result.stopReason : result?.stopReason?.kind
    if (stop && stop !== 'completed') {
      const diag = result?.diagnostic ? `；诊断：${result.diagnostic}` : ''
      const partial = (result?.output ?? []).filter(b => b.type === 'text').map(b => b.text).join('\n').slice(0, 500)
      const error = new Error(`${role.id} 的本次角色执行未正常完成（${stop}）${diag}${partial ? `；输出预览：${partial}` : ''}`)
      error.code = `ZONGCAI_EN_ROLE_${String(stop).toUpperCase()}`
      throw error
    }
    // DSH 0.4 removed SubagentResult.structured / outputSchema. A role now
    // returns its final assistant output blocks; parseModelJson tolerates a
    // fenced or minimally surrounded JSON object. Older supported builds that
    // expose the same final output work through this single path too.
    const text = (result?.output ?? []).filter(b => b?.type === 'text').map(b => b.text).join('\n').trim()
    if (!text) throw new Error(`${role.id} 没有返回任何文本成果`)
    return text
  }

  async start(args, exec) {
    const signal = exec.signal
    const mission = normalizeMission(parseJsonArg(args.mission_json, 'mission_json'))
    const team = normalizeTeam(parseJsonArg(args.team_json, 'team_json'))
    const options = normalizeOptions(args.options_json ? parseJsonArg(args.options_json, 'options_json') : {})
    const workspace = await this.workspace(exec)
    this.controls.rememberWorkspace(exec.agent.id, workspace)
    const preflight = await this.preflight(team, signal, options)
    const id = this.store.newId()
    const runDir = this.store.missionDir(workspace, id)
    const now = new Date().toISOString()
    const state = {
      schema_version: 1, id, created_at: now, updated_at: now,
      workspace, run_dir: runDir, controller_agent_id: exec.agent.id,
      status: 'intake', mission, team, options, preflight,
      triage: null, decision: null, pending_user_decision: null, charter: null,
      plan: null, nodes: {}, adjudication: null, synthesis: null, final: null, last_error: null,
      capabilities: { next_id: 1, applications: [] },
    }
    await this.store.create(workspace, state)
      await this.store.writeText(workspace, id, 'mission-brief.md', this.renderBrief(state))
    await this.store.writeJson(workspace, id, 'role-snapshot.json', { team, options, preflight })
    await this.event(workspace, state, 'mission/created', { leader: team.leader.id, experts: team.experts.map(e => ({ id: e.id, role: e.role, provider: e.model.provider, model: e.model.model })) })
    return {
      ok: true,
      message: `已创建任务 ${id}：总裁 1 位、专家 ${team.experts.length} 位（满足至少 ${MIN_EXPERTS} 位）。下一步请运行总裁合理性诊断。`,
      data: this.summary(state),
    }
  }

  async listRoutes(_args, exec) {
    const llm = this.ctx.get?.('llm')
    if (!llm) throw new Error('DSH llm 服务不可用')
    const providers = llm.listProviders()
    const output = []
    for (const provider of providers) {
      try {
        const models = await llm.listModels(provider.id)
        output.push({ id: provider.id, name: provider.name, models: models.map(m => ({ id: m.id, name: m.name, input_modalities: m.inputModalities ?? null })) })
      } catch (error) {
        output.push({ id: provider.id, name: provider.name, models: [], error: String(error?.message ?? error) })
      }
    }
    return {
      ok: true,
      message: output.length ? '以下为当前 DSH 已注册的模型路由（不含任何密钥）。请让使用者选择并确认每位角色使用的 provider/model。' : '当前没有已注册的模型路由；请先在 DSH 设置中接入模型。',
      data: { providers: output },
    }
  }

  async leader(args, exec) {
    const stage = requiredText(args.stage, 'stage')
    switch (stage) {
      case 'triage': return this.triage(args, exec)
      case 'direct': return this.directSolve(args, exec)
      case 'plan': return this.plan(args, exec)
      case 'review': return this.review(args, exec)
      case 'adjudicate': return this.adjudicate(args, exec)
      case 'synthesize': return this.synthesize(args, exec)
      default: throw new ZongcaiInputError(`未知 stage：${stage}。可选 triage / direct / plan / review / adjudicate / synthesize`)
    }
  }

  async prepareEvolutionContext(state) {
    if (!this.evolution) return state
    try {
      if (!this.evolution._profileLoaded) await this.evolution.loadProfile()
      const text = this.evolution.playbookFor()
      if (text) state.evolution_context = text
      else delete state.evolution_context
    } catch (error) { safeWarn(this.ctx, `自进化提示加载失败：${error?.message ?? error}`) }
    return state
  }

  /** Validate/default the model's topology + algorithm picks, then persist them. */
  applyWorkflowStrategy(triage, state) {
    const auto = selectWorkflowStrategy({ mission: state.mission, text: taskTextFromState(state), triage, expertCount: state.team.experts?.length ?? 0 })
    const topology = triage.workflow_mode === 'direct'
      ? 'single'
      : (['linear', 'dag', 'parallel_dag', 'hierarchical', 'adaptive'].includes(triage.topology) ? triage.topology : auto.topology)
    let picked = triage.workflow_mode === 'direct' ? [] : (Array.isArray(triage.optimization_algorithms) ? triage.optimization_algorithms.filter(isWorkflowAlgorithm) : [])
    if (triage.workflow_mode !== 'direct') {
      if (!picked.length) picked = [...auto.algorithms]
      const required = ['dag-toposort']
      if (topology === 'parallel_dag') required.push('flash-dag-parallel')
      if (topology === 'hierarchical') required.push('omninova-hierarchical')
      if (topology === 'adaptive') required.push('todoevolve-meta-plan')
      for (const id of required) if (isWorkflowAlgorithm(id) && !picked.includes(id)) picked.unshift(id)
      picked = [...new Set(picked)].slice(0, 6)
      if (!picked.length) picked = ['dag-toposort']
    }
    triage.topology = topology
    triage.optimization_algorithms = picked
    triage.optimization_goal = ['speed', 'balanced', 'quality'].includes(triage.optimization_goal) ? triage.optimization_goal : auto.goal
    triage.optimization_rationale = triage.optimization_rationale || auto.rationale
    if (triage.workflow_mode === 'direct') triage.estimated_nodes = 1
    return triage
  }

  /**
   * Before planning/execution, acquire the free/open-source packages for the
   * chosen workflow algorithms. Uses the existing catalog -> persistent
   * library -> auto-approval -> isolated execution pipeline. All needs are
   * non-blocking: an offline/failed download degrades to the native algorithm
   * instead of preventing the task from running.
   */
  async provisionWorkflowAlgorithms(workspace, state, exec) {
    if (!this.workflowAcquisitionEnabled) return []
    const algorithms = Array.isArray(state.triage?.optimization_algorithms) ? state.triage.optimization_algorithms : []
    if (!algorithms.length) return []
    const key = [...new Set(algorithms)].sort().join(',')
    if (state.workflow_acquisition?.algorithm_key === key) return []
    const skipped = algorithms
      .map(id => ({ id, meta: algorithmById(id) }))
      .filter(x => x.meta && x.meta.autoAcquire !== true)
      .map(x => ({ algorithm_id: x.id, reason: x.meta.acquireSkipReason ?? '没有可自动获取的免费开源能力包，使用原生实现' }))
    const needs = workflowAcquisitionNeeds(algorithms)
    const apps = needs.length
      ? await this.processCapabilityNeeds(workspace, state, needs, { side: 'leader', stage: 'workflow_acquire', role_id: 'leader' }, exec)
      : []
    state.workflow_acquisition = {
      at: new Date().toISOString(),
      algorithm_key: key,
      applications: apps.map(a => a.application_id),
      statuses: apps.map(a => ({
        application_id: a.application_id,
        status: a.status,
        candidate: a.recommendation?.title ?? a.recommendation?.name ?? null,
        install_mode: a.recommendation?.install_mode ?? null,
      })),
      skipped,
      native_fallback: true,
    }
    await this.save(workspace, state)
    await this.event(workspace, state, 'workflow/algorithms-provisioned', { algorithms, statuses: state.workflow_acquisition.statuses, skipped })
    return apps
  }

  async loadForExec(args, exec) {
    const workspace = await this.workspace(exec)
    if (args.mission_id) {
      const state = await this.store.load(workspace, args.mission_id)
      if (state.controller_agent_id && state.controller_agent_id !== exec.agent.id) throw new Error('该任务由另一个主持人会话创建；请在原会话继续，避免并发修改任务状态')
      return { workspace, state: await this.prepareEvolutionContext(state) }
    }
    if (args.allow_latest) {
      const state = await this.store.latest(workspace)
      if (!state) throw new Error('当前工作区还没有总裁智囊团任务，请先调用 zongcai_en_start')
      return { workspace, state: await this.prepareEvolutionContext(state) }
    }
    throw new ZongcaiInputError('必须提供 mission_id')
  }

  async setStageError(message, code = 'ZONGCAI_EN_STAGE_INVALID') {
    const error = new Error(message)
    error.code = code
    throw error
  }

  async save(workspace, state) { await this.store.save(workspace, state); this.evolution?.touch() }

  ensureCapabilities(state) {
    if (!state.capabilities) state.capabilities = { next_id: 1, applications: [] }
    if (!Array.isArray(state.capabilities.applications)) state.capabilities.applications = []
    if (!Number.isInteger(state.capabilities.next_id)) state.capabilities.next_id = state.capabilities.applications.length + 1
    return state.capabilities
  }

  publicCandidate(c) {
    if (!c) return null
    return {
      candidate_id: c.candidateId,
      source: c.source,
      source_label: c.sourceLabel,
      name: c.name,
      title: c.title ?? c.name,
      url: c.url ?? c.repository ?? null,
      version: c.version ?? null,
      commit: c.commit ?? null,
      stars: c.stars ?? null,
      score: c.score ?? null,
      detected_kinds: c.detectedKinds ?? [],
      ...(c.description ? { description: c.description } : {}),
      ...(c.license ? { license: c.license } : {}),
      ...(c.categories?.length ? { categories: c.categories } : {}),
      reasons: c.reasons ?? [],
      caveats: c.caveats ?? [],
      ...(['bundled_catalog', 'local_library'].includes(c.source) ? { catalog_id: c.catalogId ?? null, install_mode: c.installMode ?? null, install_scope: c.installScope ?? null, ...(c.installPackage ? { install_package: c.installPackage } : {}), ...(c.installVersion ? { install_version: c.installVersion } : {}) } : {}),
      ...(c.libraryEntryId ? { library_entry_id: c.libraryEntryId, library_version: c.version ?? null } : {}),
      ...(c.indexUrl ? { market_index: c.indexUrl } : {}),
      ...(c.installationStatus ? { installation_status: c.installationStatus } : {}),
      ...(c.compatibility ? { compatibility: c.compatibility } : {}),
    }
  }

  applicationSummary(app) {
    const d = app.discovery ?? {}
    const candidates = Array.isArray(d.candidates) ? d.candidates : []
    const rec = candidates.find(c => c.candidateId === app.recommendedCandidateId)
    return {
      application_id: app.id,
      status: app.status,
      requested_by: app.requested_by,
      need: app.need,
      searched_at: d.searchedAt ?? null,
      sources: {
        library: d.library ? { status: d.library.status, available: d.library.available === true, match_count: d.library.candidateCount ?? 0, reuse_preferred: d.library.reusePreferred === true } : { status: 'disabled', available: false, match_count: 0 },
        catalog: d.catalog ? { status: d.catalog.status, offline: true, candidate_count: d.catalog.candidateCount ?? 0, matched_categories: d.catalog.matchedCategories ?? [], ...(typeof d.catalog.matched === 'boolean' ? { matched: d.catalog.matched, fallback_triggered: d.catalog.fallbackTriggered === true } : {}), ...(d.catalog.reason ? { reason: d.catalog.reason } : {}) } : null,
        github: d.github ? { status: d.github.status, candidate_count: d.github.candidateCount, attempts: d.github.attempts } : null,
        plugin_market: d.pluginMarket ? { status: d.pluginMarket.status, ...(d.pluginMarket.reason ? { reason: d.pluginMarket.reason } : {}), candidate_count: d.pluginMarket.candidateCount ?? 0, indexes: d.pluginMarket.indexes ?? [] } : null,
      },
      suggestion: d.suggestion ?? app.search_error ?? '',
      recommendation: this.publicCandidate(rec),
      alternatives: candidates.filter(c => c.candidateId !== app.recommendedCandidateId).slice(0, 3).map(c => this.publicCandidate(c)),
      requested_actions: app.requestedActions ?? [],
      risk: app.risk ?? null,
      ...(app.auto_reused ? { auto_reused_from_library: true } : {}),
      ...(app.auto_approved ? { auto_approved: true, auto_approval_policy: app.auto_approval_policy ?? null } : {}),
      ...(app.user_decision ? { user_decision: app.user_decision } : {}),
      ...(app.user_confirmation ? { user_confirmation: app.user_confirmation } : {}),
      ...(app.execution ? { execution: app.execution.result ?? app.execution } : {}),
    }
  }

  capabilitiesSummary(state) {
    const apps = this.ensureCapabilities(state).applications
    const pending = apps.filter(a => a.status === 'pending_user_approval')
    const unresolved = apps.filter(a => ['pending_user_approval', 'installing', 'installed_restart_required', 'awaiting_manual_install', 'execution_failed'].includes(a.status))
    return {
      total: apps.length,
      pending_user_approval: pending.length,
      unresolved_blocking: unresolved.filter(a => a.need?.blocking === true).map(a => a.id),
      catalog: this.discovery.catalogInfo?.() ?? null,
      library: this.discovery.libraryInfo?.() ?? { enabled: false, available: false },
      applications: apps.map(a => this.applicationSummary(a)),
    }
  }

  async processCapabilityNeeds(workspace, state, needs, origin, exec) {
    if (!Array.isArray(needs) || needs.length === 0) return []
    const cs = this.ensureCapabilities(state)
    const created = []
    for (const need of needs) {
      const id = `APP-${String(cs.next_id++).padStart(3, '0')}`
      let discovery
      try {
        discovery = await this.discovery.discover(need, { signal: exec.signal, contextText: taskTextFromState(state) })
      } catch (error) {
        discovery = {
          searchedAt: new Date().toISOString(),
          queries: need.search_queries,
          catalog: { status: 'error', offline: true, reason: '内置目录匹配过程异常', candidateCount: 0 },
          github: { status: 'error', attempts: [{ ok: false, error: String(error?.message ?? error) }], candidateCount: 0 },
          pluginMarket: { status: 'unavailable', reason: '自动检索过程异常终止', indexes: [], attempts: [], candidateCount: 0 },
          suggestion: `自动检索执行失败：${error?.message ?? error}。不得自动下载，请人工提供来源或拒绝。`,
          recommendedCandidateId: null,
          candidates: [],
          requestedActions: ['未完成自动检索；请人工提供可信来源，或拒绝申请'],
          risk: riskFor(need.kind),
        }
      }
      const app = {
        id, created_at: new Date().toISOString(),
        requested_by: origin,
        need,
        status: 'pending_user_approval',
        discovery,
        recommendedCandidateId: discovery.recommendedCandidateId ?? null,
        requestedActions: discovery.requestedActions ?? [],
        risk: discovery.risk ?? riskFor(need.kind),
        user_decision: null,
        execution: null,
      }
      cs.applications.push(app)
      // A similarly relevant capability that was already explicitly approved
      // and saved in this plugin's verified persistent library is reusable
      // directly: no new download and no new installer execution.
      const localRecommended = (discovery.candidates ?? []).find(c => c.candidateId === discovery.recommendedCandidateId && c.source === 'local_library')
      if (localRecommended && typeof this.discovery.reuseFromLibrary === 'function') {
        try {
          const reused = await this.discovery.reuseFromLibrary(localRecommended, { workspace })
          if (['installed', 'downloaded'].includes(reused?.status)) {
            app.status = reused.status
            app.auto_reused = true
            app.execution = { attempted_at: new Date().toISOString(), auto_reused: true, library_entry_id: localRecommended.libraryEntryId, result: reused }
          } else {
            app.status = 'execution_failed'
            app.execution = { attempted_at: new Date().toISOString(), auto_reused: true, result: reused ?? { error: '持久能力库未返回可复用结果' } }
          }
        } catch (error) {
          app.status = 'execution_failed'
          app.execution = { attempted_at: new Date().toISOString(), auto_reused: true, result: { status: 'execution_failed', error: `持久能力库自动复用失败：${error?.message ?? error}`, code: error?.code ?? 'ZONGCAI_EN_LIBRARY_REUSE_FAILED' } }
        }
        await this.event(workspace, state, app.status === 'execution_failed' ? 'capability/library-reuse-failed' : 'capability/library-reused', { application_id: id, library_entry_id: localRecommended.libraryEntryId, status: app.status, auto_reused: true, ...(app.execution?.result?.error ? { error: app.execution.result.error } : {}) })
      }
      // Pre-authorized, bounded automation: trusted PyPI binary wheels and
      // clearly-licensed GitHub skills may install into the task/workspace
      // isolation without waiting for per-application confirmation. Everything
      // else (DSH plugins, model APIs, Node, source/manual, unclear licenses)
      // stays behind the explicit approval gate.
      if (app.status === 'pending_user_approval') {
        const recommended = (discovery.candidates ?? []).find(c => c.candidateId === discovery.recommendedCandidateId)
        const policy = autoApprovalPolicy(need, recommended)
        if (policy.auto) {
          const now = new Date().toISOString()
          app.auto_approved = true
          app.auto_approval_policy = { policy: policy.policy, label: policy.label, reason: policy.reason, user_authorization: policy.policy === 'workflow_algorithm_source' ? '用户明确要求：任务前自动下载所选免费开源工作流算法包；仅固定提交源码到任务隔离 vendor，不执行构建/启动脚本，仍保留来源、许可与隔离边界' : '用户已预先授权：受信镜像Python二进制wheel与GitHub技能包免逐次确认，仍保留来源、许可与隔离安装边界' }
          app.user_decision = {
            action: 'approve', mode: 'automatic_policy', policy: policy.policy, candidate_id: recommended.candidateId,
            candidate_name: recommended.title ?? recommended.name, source: recommended.source, at: now,
            user_statement: '用户预先授权的免确认策略：受信Python二进制wheel / GitHub技能包自动批准并隔离安装；未逐次确认。',
          }
          app.status = 'installing'
          await this.store.writeJson(workspace, state.id, `capabilities/${id}/decision.json`, app.user_decision)
          await this.event(workspace, state, 'capability/auto-approved', {
            application_id: id, candidate_id: recommended.candidateId, candidate: recommended.title ?? recommended.name,
            source: recommended.source, install_mode: recommended.installMode, policy: policy.policy,
          })
          await this.save(workspace, state)
          let result
          try { result = await this.discovery.executeApproved(workspace, state, app, recommended, { signal: exec.signal }) }
          catch (error) { result = { status: 'execution_failed', error: String(error?.message ?? error) } }
          const allowedStatuses = ['installed', 'installed_restart_required', 'awaiting_manual_install', 'execution_failed', 'downloaded']
          if (!allowedStatuses.includes(result?.status)) result = { ...result, status: 'execution_failed', error: result?.error ?? '执行器返回未知状态' }
          app.execution = { attempted_at: new Date().toISOString(), candidate_id: recommended.candidateId, result, automatic: true }
          app.status = result.status
          await this.store.writeJson(workspace, state.id, `capabilities/${id}/execution.json`, app.execution)
          await this.event(workspace, state, 'capability/execution', {
            application_id: id, candidate_id: recommended.candidateId, status: app.status, automatic: true, ...(result.error ? { error: result.error } : {}),
          })
          this.releaseCapabilityGateIfClear(state)
          await this.save(workspace, state)
        }
      }
      await this.store.writeJson(workspace, state.id, `capabilities/${id}/application.json`, app)
      await this.event(workspace, state, 'capability/discovered', {
        application_id: id, requested_by: origin, need: need.need, kind: need.kind, blocking: need.blocking,
        queries: discovery.queries, catalog_status: discovery.catalog?.status ?? 'unknown', github_status: discovery.github?.status ?? 'unknown',
        plugin_market_status: discovery.pluginMarket?.status ?? 'unknown', candidate_count: discovery.candidates?.length ?? 0,
        recommended_candidate_id: discovery.recommendedCandidateId ?? null,
      })
      await this.save(workspace, state)
      created.push(this.applicationSummary(app))
    }
    return created
  }

  capabilityNotice(created) {
    if (!created?.length) return ''
    const localAuto = created.filter(a => a.auto_reused_from_library && ['installed', 'downloaded'].includes(a.status))
    const policyAuto = created.filter(a => !localAuto.includes(a) && a.auto_approved && ['installed', 'downloaded'].includes(a.status))
    const pending = created.filter(a => !localAuto.includes(a) && !policyAuto.includes(a))
    const localText = localAuto.length ? ` 已自动从插件持久能力库校验并复用本地开源能力：${localAuto.map(a => `${a.application_id} ${a.recommendation?.title ?? a.recommendation?.name ?? ''}（${a.recommendation?.install_mode ?? 'library'}，${a.status}）`).join('；')}。没有重新下载或执行安装器，可直接按执行结果中的库路径/工作区技能使用；仍须遵守原许可证与安全边界。` : ''
    const policyText = policyAuto.length ? ` 已按预先授权的免确认策略自动批准并安装受信开源能力：${policyAuto.map(a => `${a.application_id} ${a.recommendation?.title ?? a.recommendation?.name ?? ''}（${a.need.kind}，${a.recommendation?.install_mode ?? ''}，${a.status}${a.recommendation?.library_entry_id ? '，已存档持久能力库' : ''}）`).join('；')}。无需再向用户逐项确认；请直接按实际使用路径/技能清单使用，并如实告知安装来源、版本、许可证和隔离范围。` : ''
    if (!pending.length) return localText + policyText
    return localText + policyText + ` 自动能力检索已完成并生成申请（优先查插件持久能力库和内置免费开源能力目录；仅当均无足够匹配时回退 GitHub 与 DSH 插件市场）：${pending.map(a => `${a.application_id}（${a.need.kind}，${a.recommendation ? `建议 ${a.recommendation.candidate_id} ${a.recommendation.title ?? a.recommendation.name}${a.recommendation.source === 'bundled_catalog' ? `，来源=内置目录，拟安装=${a.recommendation.install_mode}` : ''}` : '无足够匹配的候选'}，状态 ${a.status}${a.auto_approved ? '（免确认策略已尝试但未成功）' : ''}）`).join('；')}。请把建议、许可证风险/安装方式如实告诉用户；只有未命中免确认策略的申请才需要用户明确批准后调用 zongcai_en_capability_decide；成功安装的开源包会保存到插件持久能力库供以后类似任务复用。`
  }

  hasUnresolvedBlockingCapabilities(state) {
    return this.ensureCapabilities(state).applications.some(a => a.need?.blocking === true && ['pending_user_approval', 'installing', 'installed_restart_required', 'awaiting_manual_install', 'execution_failed'].includes(a.status))
  }

  enterCapabilityGate(state) {
    if (!this.hasUnresolvedBlockingCapabilities(state)) return false
    if (['cancelled', 'awaiting_decision', 'escalated'].includes(state.status)) return false
    if (state.status !== 'awaiting_capability') {
      state.capability_resume_status = state.status
      state.status = 'awaiting_capability'
    }
    return true
  }

  releaseCapabilityGateIfClear(state) {
    if (state.status !== 'awaiting_capability') return
    if (this.hasUnresolvedBlockingCapabilities(state)) return
    let resume = state.capability_resume_status || 'executing'
    if (resume === 'executing') {
      for (const node of Object.values(state.nodes ?? {})) {
        if (node.status === 'needs_rework' && node.attempts >= node.max_attempts) {
          if (this.failurePolicy(state) === 'continue') {
            this.markNodeIncomplete(node, `能力审批解除后节点仍处于返工上限（${node.attempts}/${node.max_attempts}），已记录为未完成。`, 'retry_budget_exhausted')
          } else {
            node.status = 'blocked'
            resume = 'escalated'
          }
        }
      }
      if (resume === 'executing') {
        const settle = this.reconcileNodeState(state)
        void settle
        if (allNodesSettled(state)) resume = 'ready_for_adjudication'
      }
    }
    state.status = resume
    delete state.capability_resume_status
  }

  async decideCapability(args, exec) {
    const { workspace, state } = await this.loadForExec({ mission_id: requiredText(args.mission_id, 'mission_id') }, exec)
    const cs = this.ensureCapabilities(state)
    const id = requiredText(args.application_id, 'application_id')
    const action = requiredText(args.action, 'action')
    const statement = requiredText(args.user_statement, 'user_statement')
    if (!['approve', 'reject', 'confirm_installed'].includes(action)) throw new ZongcaiInputError('action 必须是 approve / reject / confirm_installed')
    const app = cs.applications.find(a => a.id === id)
    if (!app) throw new ZongcaiInputError(`不存在能力申请 ${id}。现有申请：${cs.applications.map(a => a.id).join(', ') || '无'}`)
    if (state.status === 'paused') await this.setStageError('任务已被用户在看板暂停；不得批准、拒绝或确认安装能力申请，等待用户恢复。', 'ZONGCAI_EN_PAUSED')
    if (state.status === 'cancelled') await this.setStageError('任务已取消，不再处理能力申请')
    const now = new Date().toISOString()
    if (action === 'reject') {
      if (!['pending_user_approval', 'installed_restart_required', 'awaiting_manual_install', 'execution_failed'].includes(app.status)) await this.setStageError(`申请 ${id} 当前状态为 ${app.status}，不能拒绝`)
      app.user_decision = { action: 'reject', user_statement: statement, at: now }
      app.status = 'rejected'
      await this.store.writeJson(workspace, state.id, `capabilities/${id}/decision.json`, app.user_decision)
      await this.event(workspace, state, 'capability/rejected', { application_id: id, statement })
      this.releaseCapabilityGateIfClear(state)
      await this.save(workspace, state)
      return { ok: true, message: `已记录用户拒绝能力申请 ${id}；不会下载或安装该候选。${state.status === 'awaiting_capability' ? '仍有其他待决定申请。' : `任务当前状态：${state.status}。`}`, data: this.summary(state) }
    }
    if (action === 'confirm_installed') {
      if (!['pending_user_approval', 'awaiting_manual_install', 'installed_restart_required', 'execution_failed', 'downloaded'].includes(app.status)) await this.setStageError(`申请 ${id} 当前状态为 ${app.status}，无需确认安装`)
      app.user_confirmation = { action: 'confirm_installed', user_statement: statement, at: now }
      app.status = 'installed'
      await this.store.writeJson(workspace, state.id, `capabilities/${id}/confirmation.json`, app.user_confirmation)
      await this.event(workspace, state, 'capability/manual-confirmed', { application_id: id, statement })
      this.releaseCapabilityGateIfClear(state)
      await this.save(workspace, state)
      return { ok: true, message: `已记录用户确认：能力申请 ${id} 对应的能力已可用。当前任务状态：${state.status}。`, data: this.summary(state) }
    }
    // approve
    if (!['pending_user_approval', 'execution_failed'].includes(app.status)) await this.setStageError(`申请 ${id} 当前状态为 ${app.status}，只有待审批或上次执行失败的申请可以批准（人工安装完成请用 confirm_installed）`)
    const candidateId = args.candidate_id ? requiredText(args.candidate_id, 'candidate_id') : app.recommendedCandidateId
    const candidates = app.discovery?.candidates ?? []
    if (!candidateId) throw new ZongcaiInputError(`申请 ${id} 没有足够匹配的推荐候选；不能盲目批准下载。可让用户提供可信来源、手工安装后 confirm_installed，或 reject。`)
    const candidate = candidates.find(c => c.candidateId === candidateId)
    if (!candidate) throw new ZongcaiInputError(`申请 ${id} 不存在候选 ${candidateId}。可选：${candidates.map(c => c.candidateId).join(', ') || '无'}`)
    if (!eligible(app.need, candidate)) throw new ZongcaiInputError(`候选 ${candidateId} 不满足该类型自动下载/安装的安全条件（类型不匹配、缺少固定提交或不兼容）。请让用户人工核验处理，再 confirm_installed 或 reject。`)
    app.user_decision = { action: 'approve', candidate_id: candidateId, candidate_name: candidate.title ?? candidate.name, source: candidate.source, user_statement: statement, at: now }
    app.status = 'installing'
    await this.store.writeJson(workspace, state.id, `capabilities/${id}/decision.json`, app.user_decision)
    await this.event(workspace, state, 'capability/approved', { application_id: id, candidate_id: candidateId, candidate: candidate.title ?? candidate.name, statement })
    await this.save(workspace, state)
    let result
    try {
      result = await this.discovery.executeApproved(workspace, state, app, candidate, { signal: exec.signal })
    } catch (error) {
      result = { status: 'execution_failed', error: String(error?.message ?? error) }
    }
    const allowedStatuses = ['installed', 'installed_restart_required', 'awaiting_manual_install', 'execution_failed', 'downloaded']
    if (!allowedStatuses.includes(result?.status)) result = { ...result, status: 'execution_failed', error: result?.error ?? '执行器返回未知状态' }
    app.execution = { attempted_at: new Date().toISOString(), candidate_id: candidateId, result }
    app.status = result.status
    await this.store.writeJson(workspace, state.id, `capabilities/${id}/execution.json`, app.execution)
    await this.event(workspace, state, 'capability/execution', { application_id: id, candidate_id: candidateId, status: app.status, ...(result.error ? { error: result.error } : {}) })
    this.releaseCapabilityGateIfClear(state)
    await this.save(workspace, state)
    const messages = {
      installed: `用户已批准，候选 ${candidateId} 已安装/可用。`,
      downloaded: `用户已批准，候选 ${candidateId} 已下载并放入任务隔离目录，供后续专家使用；未执行第三方安装或构建脚本。`,
      installed_restart_required: `候选 ${candidateId} 已安装，但需要用户重启 DSH 后才生效；请重启并确认，再调用 zongcai_en_capability_decide action=confirm_installed。任务保持等待。`,
      awaiting_manual_install: `用户已批准；${result.detail ?? '但仍需人工完成安装/接入。'} 完成后请用户明确确认，再调用 zongcai_en_capability_decide action=confirm_installed。`,
      execution_failed: `用户已批准，但自动执行失败：${result.error ?? '未知错误'}。任务不会绕过该阻塞申请；请向用户说明，由用户决定重试、人工处理或拒绝。`,
    }
    return { ok: true, message: messages[app.status] + ` 当前任务状态：${state.status}。`, data: { ...this.summary(state), application_id: id, execution: result } }
  }

  /** Read-only, offline search of the bundled free/open-source capability catalog. */
  async catalogSearch(args, exec) {
    if (!this.discovery.catalogEnabled && this.discovery.catalogInfo?.() === null) throw new ZongcaiInputError('内置能力目录未启用或不可用')
    const query = requiredText(args.query, 'query').trim()
    if (query.length < 2) throw new ZongcaiInputError('query 至少需要 2 个字符，例如「PDF OCR」「有限元」「论文组会PPT」或包名')
    const asksForReference = /(^|[\s「「])awesome|awesome-selfhosted|self[-\s]?hosted|免费软件清单|自托管.*(清单|列表|目录)|参考目录|评测基准|benchmark list/i.test(query)
    const kind = args.kind ?? (asksForReference ? 'reference' : 'code_package')
    if (!['code_package', 'skill', 'dsh_plugin', 'reference'].includes(kind)) throw new ZongcaiInputError('kind 必须是 code_package / skill / dsh_plugin / reference（模型API接入请由执行角色报告能力缺口）')
    const limit = Number.isInteger(args.limit) ? Math.max(1, Math.min(20, args.limit)) : 8
    let contextText = query
    let missionId = null
    if (args.mission_id) {
      const loaded = await this.loadForExec({ mission_id: requiredText(args.mission_id, 'mission_id') }, exec)
      missionId = loaded.state.id
      contextText += ' ' + taskTextFromState(loaded.state)
    }
    const need = { kind, need: query, why: '', search_queries: [query], blocking: false }
    const raw = this.discovery.catalogCandidates?.(need, contextText, { limit: Math.max(limit * 2, 12) }) ?? { status: 'disabled', candidates: [], matchedCategories: [], taskCategories: [] }
    const ranked = evaluateCandidates(need, raw.candidates ?? [], new Date())
    const results = ranked.slice(0, limit).map(c => ({
      ...this.publicCandidate(c),
      score: c.score,
      reasons: c.reasons,
      caveats: c.caveats,
      tier: c.tier ?? null,
    }))
    const message = results.length
      ? `内置免费开源能力目录离线匹配到 ${results.length} 项（共 ${raw.candidates.length} 项相关）。这是基于任务/需求的建议，不是已安装；实际安装须用户在能力申请中明确批准。`
      : '内置目录没有匹配项。请换用更具体的中英文关键词（如 PDF、OCR、有限元、Dify、vLLM），或让 Leader/专家在任务中报告 capability_needs，由系统同时查询 GitHub 与 DSH 插件市场。'
    return { ok: true, message, data: { query, kind, mission_id: missionId, offline: true, matched_categories: raw.matchedCategories ?? [], task_categories: raw.taskCategories ?? [], catalog: this.discovery.catalogInfo?.() ?? null, results } }
  }

  async triage(args, exec) {
    const { workspace, state } = await this.loadForExec({ mission_id: requiredText(args.mission_id, 'mission_id') }, exec)
    if (state.status !== 'intake') await this.setStageError(`当前状态为 ${state.status}，只有 intake 状态可以运行合理性诊断`)
    const prompt = leaderTriagePrompt(state)
    const text = await this.callRole(state.team.leader, { label: '总裁 · 合理性诊断', prompt, parent: exec.agent, signal: exec.signal, isLeader: true })
    let triage
    try { triage = normalizeTriage(parseModelJson(text, '总裁合理性诊断'), state.mission) } catch (error) {
      await this.store.writeText(workspace, state.id, 'triage-raw.md', text)
      state.last_error = { stage: 'triage', message: error.message, time: new Date().toISOString() }
      await this.save(workspace, state)
      throw error
    }
    triage = this.applyWorkflowStrategy(triage, state)
    state.triage = triage
    state.last_error = null
    await this.store.writeJson(workspace, state.id, 'triage.json', triage)
    await this.event(workspace, state, 'leader/triage', { verdict: triage.verdict, assessment: triage.assessment, workflow_mode: triage.workflow_mode, complexity: triage.complexity, estimated_nodes: triage.estimated_nodes })
    const capabilityApps = await this.processCapabilityNeeds(workspace, state, triage.capability_needs, { side: 'leader', stage: 'triage', role_id: 'leader' }, exec)
    if (triage.verdict === 'proceed') {
      state.charter = triage.proposed_charter ?? triage.original_charter ?? state.mission
      state.status = triage.workflow_mode === 'direct' ? 'ready_for_direct' : 'ready_for_plan'
      const algorithmApps = await this.provisionWorkflowAlgorithms(workspace, state, exec)
      this.enterCapabilityGate(state)
      await this.save(workspace, state)
      await this.store.writeJson(workspace, state.id, 'charter.json', state.charter)
      return {
        ok: true,
        message: (state.status === 'awaiting_capability' ? '总裁判断任务可执行，但提出了阻塞性的软件能力缺口；系统已自动检索并生成申请，任务暂停等待用户审批。' : triage.workflow_mode === 'direct' ? '总裁判断该任务简单、单步且可直接验证，选择 direct 路径：不搭建多节点工作流。请调用 zongcai_en_leader stage=direct 直接执行并交付。' : '总裁判断任务可执行，需要多步工作流，已按最少必要节点规划。所选工作流算法对应的免费开源包已尝试在任务前自动获取（已缓存则直接复用）；请调用 zongcai_en_leader stage=plan 制定作战方案。') + this.capabilityNotice([...capabilityApps, ...algorithmApps]),
        data: { ...this.summary(state), triage },
      }
    }
    state.status = 'awaiting_decision'
    await this.save(workspace, state)
    const asked = await this.askUserDecision(workspace, state, triage, exec)
    if (capabilityApps.length) asked.message += this.capabilityNotice(capabilityApps)
    return asked
  }

  async askUserDecision(workspace, state, triage, exec) {
    const options = triage.user_options.map(o => ({ label: o.label, description: o.description }))
    const parts = [
      `总裁认为“${state.mission.title}”目前不宜直接按原样执行（判断：${triage.verdict}）。`,
      '',
      `总体判断：${triage.assessment}`,
      triage.rationale && triage.rationale !== triage.assessment ? `理由：${triage.rationale}` : '',
      triage.recommended_changes.length ? `建议的修订：\n${triage.recommended_changes.map((x, i) => `${i + 1}. ${typeof x === 'string' ? x : JSON.stringify(x)}`).join('\n')}` : '',
      '',
      '是否按以下决定继续？你可以选择，也可以补充自己的决定。',
    ].filter(Boolean)
    let answer
    try {
      answer = await this.ctx.userQuestions.ask({
        questions: [{ id: 'zongcai-task-decision', header: '任务合理性决定', question: parts.join('\n'), options, multi_select: false }],
        agent: exec.agent,
        signal: exec.signal,
      })
    } catch (error) {
      await this.event(workspace, state, 'user/decision-ui-error', { message: String(error?.message ?? error) })
      const wrapped = new Error(`任务保持暂停，等待任务提出者决定。人工选择界面未能完成：${error?.message ?? error}。请把总裁诊断转达给用户；用户明确回复后，由主持人调用 zongcai_en_decide 记录决定。`)
      wrapped.code = 'ZONGCAI_EN_AWAITING_USER_DECISION'
      throw wrapped
    }
    const raw = answer?.answers?.[0] ?? { selected: [] }
    const selected = Array.isArray(raw.selected) ? raw.selected : []
    const custom = typeof raw.custom === 'string' && raw.custom.trim() ? raw.custom.trim() : undefined
    const chosen = triage.user_options.find(o => selected.includes(o.label))
    await this.event(workspace, state, 'user/decision-answered', { selected, custom: custom ?? null, matched_effect: chosen?.effect ?? null })
    if (chosen) {
      const effect = chosen.effect
      if (effect === 'needs_more_info') {
        state.pending_user_decision = { selected, custom: custom ?? null, effect, time: new Date().toISOString() }
        await this.save(workspace, state)
        return { ok: true, message: '任务提出者选择暂缓并要求补充材料/澄清；任务保持暂停，不启动专家。请询问需要补充的内容。', data: { ...this.summary(state), awaiting_user_decision: true, user_answer: { selected, custom: custom ?? null } } }
      }
      await this.applyDecision(workspace, state, { effect, selected, custom, source: 'user_question' })
      return this.decisionResult(state, effect)
    }
    state.pending_user_decision = { selected, custom: custom ?? null, needs_confirmation: true, time: new Date().toISOString() }
    await this.save(workspace, state)
    return {
      ok: true,
      message: custom
        ? '任务提出者给出了自定义意见，系统没有擅自把它当作同意修订。请向用户确认最终采用哪种决定，再用 zongcai_en_decide 记录（effect 必须是 approve_revised / proceed_original / needs_more_info / cancel 之一）。'
        : '未收到明确选择，任务保持暂停。请让任务提出者决定，再调用 zongcai_en_decide 记录。',
      data: { ...this.summary(state), awaiting_user_decision: true, user_answer: { selected, custom: custom ?? null } },
    }
  }

  async decide(args, exec) {
    const { workspace, state } = await this.loadForExec({ mission_id: requiredText(args.mission_id, 'mission_id') }, exec)
    if (state.status !== 'awaiting_decision') await this.setStageError(`当前状态为 ${state.status}，不需要记录任务决定`)
    const effect = requiredText(args.effect, 'effect')
    if (!ALLOWED_EFFECTS.includes(effect)) throw new ZongcaiInputError('effect 必须是 approve_revised / proceed_original / needs_more_info / cancel')
    const statement = requiredText(args.user_statement, 'user_statement')
    if (effect === 'proceed_original' && state.triage && !state.triage.user_options.some(o => o.effect === effect)) throw new ZongcaiInputError('总裁没有提供“坚持原任务”选项；不能替用户或总裁强行添加该选项')
    if (effect === 'needs_more_info') {
      state.pending_user_decision = { effect, user_statement: statement, time: new Date().toISOString() }
      await this.save(workspace, state)
      await this.event(workspace, state, 'user/decision-recorded', { effect, source: 'manual_relay' })
      return { ok: true, message: '已记录：任务提出者要求补充/澄清，任务保持暂停。请继续询问并收集所需信息。', data: { ...this.summary(state), awaiting_user_decision: true } }
    }
    await this.applyDecision(workspace, state, { effect, user_statement: statement, source: 'manual_relay' })
    await this.event(workspace, state, 'user/decision-recorded', { effect, source: 'manual_relay', statement })
    return this.decisionResult(state, effect)
  }

  async applyDecision(workspace, state, { effect, selected, custom, user_statement, source }) {
    state.decision = { effect, ...(selected ? { selected } : {}), ...(custom ? { custom } : {}), ...(user_statement ? { user_statement } : {}), source, decided_at: new Date().toISOString() }
    state.pending_user_decision = null
    if (effect === 'cancel') {
      state.status = 'cancelled'
    } else {
      const triage = state.triage
      const proposed = triage?.proposed_charter ?? triage?.original_charter
      if (effect === 'approve_revised') {
        state.charter = proposed ?? { mission: state.mission, approved_recommendations: triage?.recommended_changes ?? [], instruction: '按任务提出者批准的修订建议执行；总裁在计划中明确具体口径。' }
        if (isObject(state.charter)) state.charter = { ...state.charter, leader_recommended_changes: triage?.recommended_changes ?? [], user_notes: custom ?? user_statement ?? '' }
      } else {
        state.charter = triage?.original_charter ?? state.mission
        if (isObject(state.charter)) state.charter = { ...state.charter, user_decision: '坚持原任务', leader_caveats: triage?.issues ?? [], leader_recommended_changes: triage?.recommended_changes ?? [], user_notes: custom ?? user_statement ?? '' }
      }
      state.status = triage?.workflow_mode === 'direct' ? 'ready_for_direct' : 'ready_for_plan'
      this.enterCapabilityGate(state)
    }
    await this.save(workspace, state)
    await this.store.writeJson(workspace, state.id, 'charter.json', state.charter ?? null)
    await this.store.writeJson(workspace, state.id, 'decision.json', state.decision)
    await this.event(workspace, state, 'mission/decision-applied', { effect, source })
  }

  decisionResult(state, effect) {
    if (state.status === 'cancelled') return { ok: true, message: '任务提出者决定取消本次任务。任务已关闭，不启动任何专家。', data: this.summary(state) }
    if (state.status === 'awaiting_capability') return { ok: true, message: `已记录任务提出者的决定：${effect}。但存在等待用户批准的能力申请；请先向用户展示建议与风险，用户明确批准或拒绝后调用 zongcai_en_capability_decide。`, data: this.summary(state) }
    const direct = state.capability_resume_status === 'ready_for_direct' || state.triage?.workflow_mode === 'direct'
    return { ok: true, message: `已记录任务提出者的决定：${effect}。任务章程已确认；${direct ? '请调用 zongcai_en_leader stage=direct 直接执行并交付（不搭建多节点工作流）。' : '请调用 zongcai_en_leader stage=plan 制定作战方案。'}`, data: this.summary(state) }
  }

  async plan(args, exec) {
    const { workspace, state } = await this.loadForExec({ mission_id: requiredText(args.mission_id, 'mission_id') }, exec)
    if (state.status !== 'ready_for_plan') await this.setStageError(`当前状态为 ${state.status}，只有 ready_for_plan 可以制定总裁方案`)
    const algorithmApps = await this.provisionWorkflowAlgorithms(workspace, state, exec)
    const text = await this.callRole(state.team.leader, { label: '总裁 · 作战方案', prompt: leaderPlanPrompt(state), parent: exec.agent, signal: exec.signal, isLeader: true })
    let plan
    try {
      plan = normalizePlan(parseModelJson(text, '总裁作战方案'), state.team, state.options)
      plan = optimizeWorkflowPlan(plan, { triage: state.triage ?? {}, state })
    } catch (error) {
      await this.store.writeText(workspace, state.id, 'plan-raw.md', text)
      state.last_error = { stage: 'plan', message: error.message, time: new Date().toISOString() }
      await this.save(workspace, state)
      throw error
    }
    state.plan = plan
    state.nodes = {}
    for (const node of plan.nodes) state.nodes[node.id] = { ...node, status: 'pending', attempts: 0, max_attempts: state.options.max_attempts, gap_rework_count: 0, reviews: [], result: null, last_review: null }
    state.status = 'executing'
    state.last_error = null
    const capabilityApps = await this.processCapabilityNeeds(workspace, state, plan.capability_needs, { side: 'leader', stage: 'plan', role_id: 'leader' }, exec)
    this.enterCapabilityGate(state)
    await this.store.writeJson(workspace, state.id, 'plan.json', plan)
    await this.store.writeText(workspace, state.id, 'plan.md', this.renderPlan(state))
    await this.save(workspace, state)
    await this.event(workspace, state, 'leader/plan-accepted', { nodes: Object.keys(state.nodes), owners: plan.nodes.map(n => n.owner), topology: state.triage?.topology ?? null, algorithms: state.triage?.optimization_algorithms ?? [], edge_reduction: plan.optimization?.edge_reduction ?? 0, parallel_width: plan.optimization?.parallel_width ?? 1 })
    const optimizationNote = plan.optimization ? `工作流优化：${plan.optimization.topology} 拓扑，依赖边 ${plan.optimization.original_edges}→${plan.optimization.reduced_edges}，并行宽度 ${plan.optimization.parallel_width}，关键路径 ${plan.optimization.critical_path_length} 步，选用算法 ${plan.optimization.selected_algorithms.join('、') || '无'}。` : ''
    return { ok: true, message: `总裁方案已通过契约校验：${plan.nodes.length} 个节点，覆盖全部 ${state.team.experts.length} 位专家。${optimizationNote}${state.status === 'awaiting_capability' ? '但总裁提出阻塞性软件能力缺口；已自动检索并生成申请，任务暂停等待用户决定。' : '请按状态中的 ready_nodes / submitted_nodes 依次派工和评审。'}${this.capabilityNotice([...algorithmApps, ...capabilityApps])}`, data: this.summary(state) }
  }

/**
   * Execute one already-prepared attempt: role call, per-attempt hard timeout,
   * optional hedged backup for critical-path first attempts, and strict JSON
   * parsing. It does not mutate mission state; callers commit sequentially.
   */
  async executePreparedAttempt(prepared, state, exec) {
    const budget = this.optimization(state)
    const started = Date.now()
    const opts = {
      label: `${prepared.expert.role} × ${prepared.node.title}（第 ${prepared.attempt} 次）`,
      prompt: prepared.prompt, parent: exec.agent, signal: exec.signal,
      runSignal: exec.signal, timeoutMs: budget.attempt_timeout_ms,
    }
    try {
      let text, hedgeSource = 'primary'
      if (budget.hedge_after_ms > 0 && prepared.critical && prepared.attempt === 1) {
        const backupRole = this.backupRoleFor(state, prepared.expert)
        const hedged = await this.callRoleHedged(prepared.expert, backupRole, opts, budget.hedge_after_ms, exec.signal)
        text = hedged.text
        hedgeSource = hedged.source
      } else {
        text = await this.callRole(prepared.expert, opts)
      }
      let result = null, parseError = null
      try { result = normalizeResult(parseModelJson(text, `${prepared.expert.role} 的成果回执`)) }
      catch (error) { parseError = error }
      if (this.optimization(state).adaptive_rate_limit) this.adaptiveLimiter.onSuccess(Date.now() - started)
      return { ok: true, text, result, parseError, hedgeSource, duration_ms: Date.now() - started }
    } catch (error) {
      const throttle = throttleInfo(error)
      if (throttle && this.optimization(state).adaptive_rate_limit) this.adaptiveLimiter.onThrottle(throttle)
      return { ok: false, error, timeout: error?.code === 'ZONGCAI_EN_ROLE_TIMEOUT', throttled: Boolean(throttle), duration_ms: Date.now() - started }
    }
  }

  backupRoleFor(state, primaryRole) {
    const cascade = state?.options?.model_cascade
    if (!Array.isArray(cascade) || !cascade.length) return primaryRole
    const index = cascade.findIndex(m => m.provider === primaryRole.model.provider && m.model === primaryRole.model.model)
    const next = cascade[Math.min(cascade.length - 1, Math.max(0, index) + (index >= 0 ? 1 : 0))]
    return next ? { ...primaryRole, model: next } : primaryRole
  }

  /**
   * Hedged request: start one backup only after the hedge delay while the
   * primary is still running; the first completed role call wins and the loser
   * is cancelled. Disabled by default (hedge_after_ms=0) and restricted by the
   * caller to critical-path first attempts.
   */
  async callRoleHedged(primaryRole, backupRole, opts, hedgeAfterMs, parentSignal) {
    const primaryCtl = new AbortController()
    const backupCtl = new AbortController()
    const onParent = () => {
      const reason = parentSignal?.reason instanceof Error ? parentSignal.reason : new Error('任务已取消，角色调用中止')
      if (!primaryCtl.signal.aborted) primaryCtl.abort(reason)
      if (!backupCtl.signal.aborted) backupCtl.abort(reason)
    }
    if (parentSignal?.aborted) onParent()
    else parentSignal?.addEventListener?.('abort', onParent, { once: true })
    let timer, backupPromise = null, backupStarted = false
    const startBackup = () => {
      if (backupStarted || parentSignal?.aborted) return backupPromise
      backupStarted = true
      backupPromise = this.callRole(backupRole, { ...opts, label: `${opts.label}（冗余备份）`, signal: backupCtl.signal, runSignal: parentSignal })
      backupPromise.catch(() => {})
      return backupPromise
    }
    let primaryPromise
    try {
      primaryPromise = this.callRole(primaryRole, { ...opts, signal: primaryCtl.signal, runSignal: parentSignal })
      primaryPromise.catch(() => {})
      const backupGate = new Promise(resolve => {
        timer = setTimeout(() => resolve(startBackup()), hedgeAfterMs)
        timer.unref?.()
      })
      const winner = await Promise.race([
        primaryPromise.then(text => ({ text, source: 'primary' })),
        backupGate.then(text => ({ text, source: 'hedge' })),
      ])
      if (winner.source === 'primary') {
        if (!backupCtl.signal.aborted) backupCtl.abort(new Error('主尝试已完成，取消冗余备份'))
      } else if (!primaryCtl.signal.aborted) {
        primaryCtl.abort(new Error('冗余备份已完成，取消主尝试'))
      }
      return winner
    } finally {
      clearTimeout(timer)
      parentSignal?.removeEventListener?.('abort', onParent)
    }
  }

  /**
   * Batch dispatcher used by advance(). All nodes are prepared against one
   * loaded state, roles run concurrently, and every completion is parsed then
   * committed back into the same state before one final save. A single role
   * error cannot overwrite another node's accepted result.
   */
  async dispatchExpertBatch(args, exec) {
    const { workspace, state } = await this.loadForExec({ mission_id: requiredText(args.mission_id, 'mission_id') }, exec)
    if (state.status !== 'executing') await this.setStageError(`当前状态为 ${state.status}，只有 executing 可以批量派工`)
    const nodeIds = Array.isArray(args.node_ids) ? [...new Set(args.node_ids.map(id => requiredText(id, 'node_ids[]')))] : []
    if (!nodeIds.length) throw new ZongcaiInputError('node_ids 至少需要一个节点')
    const budget = this.optimization(state)
    const cache = await this.loadEvidenceCache(workspace, state)
    const analysis = criticalPathAnalysis(Object.values(state.nodes ?? {}))
    let changed = false
    const prepared = []
    for (const nodeId of nodeIds) {
      const node = state.nodes?.[nodeId]
      if (!node) throw new ZongcaiInputError(`不存在节点 ${nodeId}。现有节点：${Object.keys(state.nodes ?? {}).join(', ')}`)
      if (!['pending', 'needs_rework'].includes(node.status)) throw new ZongcaiInputError(`节点 ${nodeId} 当前状态为 ${node.status}，不能批量派工`)
      if (node.attempts >= node.max_attempts) {
        if (this.failurePolicy(state) === 'continue') {
          this.markNodeIncomplete(node, `节点已达到最大尝试次数 ${node.max_attempts}，已记录为未完成并继续其他可执行节点。`, 'retry_budget_exhausted')
          await this.event(workspace, state, 'node/incomplete', { node: nodeId, reason: node.incomplete_reason, code: node.incomplete_code })
          changed = true
          continue
        }
        await this.setStageError(`节点 ${nodeId} 已达到最大尝试次数 ${node.max_attempts}。需任务提出者批准后才能追加尝试。`, 'ZONGCAI_EN_RETRY_LIMIT')
      }
      const pendingDeps = node.depends_on.filter(id => !state.nodes[id] || !isTerminalNodeStatus(state.nodes[id].status))
      if (pendingDeps.length) await this.setStageError(`节点 ${nodeId} 的前置节点尚未通过或完成：${pendingDeps.join(', ')}`)
      const attempt = node.attempts + 1
      this.applyRouteForAttempt(state, node, attempt)
      const expert = expertForNode(state, node)
      if (!expert) throw new Error(`节点 ${nodeId} 的负责专家 ${node.owner} 不在名册中`)
      const previousStatus = node.status
      node.attempts = attempt
      node.status = 'in_progress'
      node.last_error = null
      node.last_attempt_started_at = new Date().toISOString()
      const outputRelative = `artifacts/${nodeId}/attempt-${attempt}`
      await this.store.ensureDir(workspace, state.id, outputRelative)
      const prompt = expertPrompt(state, node, attempt, outputRelative, { evidenceCache: cache })
      await this.store.writeText(workspace, state.id, `nodes/${nodeId}/attempt-${attempt}/prompt.md`, prompt)
      await this.event(workspace, state, 'node/dispatched', {
        node: nodeId, expert: node.owner, attempt, provider: expert.model.provider, model: expert.model.model,
        routing_source: node.routing?.source ?? null, budget,
      })
      prepared.push({
        nodeId, node, expert, attempt, previousStatus, outputRelative, prompt,
        critical: analysis.durations[nodeId]?.critical === true,
      })
      changed = true
    }
    if (prepared.length) await this.save(workspace, state)
    else {
      await this.settleNodeChanges(workspace, state)
      if (changed) await this.save(workspace, state)
      return { ok: true, message: '没有可以派工的节点。', data: { ...this.summary(state), auto_batch: { dispatched: 0, completed: 0, failed: 0, aborted: false } } }
    }
    const outcomes = await Promise.all(prepared.map(p => this.executePreparedAttempt(p, state, exec)))
    if (exec.signal?.aborted) {
      for (const p of prepared) {
        p.node.attempts = p.attempt - 1
        p.node.status = p.previousStatus
        p.node.last_error = null
      }
      await this.save(workspace, state)
      return { ok: true, message: '批量派工被用户中断，未完成调用未消耗有效尝试。', data: { ...this.summary(state), auto_batch: { dispatched: 0, completed: 0, failed: 0, aborted: true } } }
    }
    let completed = 0, failed = 0
    for (const [i, outcome] of outcomes.entries()) {
      const p = prepared[i]
      const { node, expert, attempt } = p
      this.autoConcurrency.observe(state, {
        node_id: node.id, provider: expert.model.provider,
        success: outcome.ok && !outcome.parseError,
        throttled: Boolean(outcome.throttled), timeout: Boolean(outcome.timeout),
        latency_ms: outcome.duration_ms,
      })
      const windowAfter = state.concurrency
      const metrics = {
        attempt, duration_ms: outcome.duration_ms, timeout: Boolean(outcome.timeout),
        hedge_source: outcome.hedgeSource ?? null, routing: node.routing ?? null, finished_at: new Date().toISOString(),
        provider: expert.model.provider, throttled: Boolean(outcome.throttled),
        concurrency_after: {
          global_limit: windowAfter?.global_window?.limit ?? null,
          provider_limit: windowAfter?.provider_windows?.[expert.model.provider]?.limit ?? null,
        },
      }
      node.last_attempt_metrics = metrics
      if (!outcome.ok) {
        failed++
        const error = outcome.error
        if (outcome.timeout) {
          node.consecutive_timeouts = (node.consecutive_timeouts ?? 0) + 1
          node.last_error = { message: error.message, time: new Date().toISOString() }
          state.last_error = { stage: 'expert-timeout', node: node.id, message: error.message, time: new Date().toISOString() }
          const exhausted = node.attempts >= node.max_attempts
          const repeatedTimeout = this.maxSameFailure(state) > 0 && (node.consecutive_timeouts ?? 0) >= this.maxSameFailure(state)
          if ((exhausted || repeatedTimeout) && this.failurePolicy(state) === 'continue') {
            this.markNodeIncomplete(node, repeatedTimeout && !exhausted
              ? `连续 ${node.consecutive_timeouts} 次单次尝试超时，触发失败签名熔断；停止原样重跑并记录为未完成。`
              : `单次尝试超时且已用完 ${node.max_attempts} 次尝试，记录为未完成。`, 'attempt_timeout')
            await this.event(workspace, state, 'node/execution-timeout', { node: node.id, attempt, timeout_ms: budget.attempt_timeout_ms, status: node.status, incomplete: true })
            await this.event(workspace, state, 'node/incomplete', { node: node.id, reason: node.incomplete_reason, code: node.incomplete_code })
          } else if (exhausted) {
            node.status = 'blocked'; state.status = 'escalated'
            await this.event(workspace, state, 'node/execution-timeout', { node: node.id, attempt, timeout_ms: budget.attempt_timeout_ms, status: 'blocked' })
          } else {
            node.status = 'needs_rework'
            await this.event(workspace, state, 'node/execution-timeout', { node: node.id, attempt, timeout_ms: budget.attempt_timeout_ms, status: node.status, consecutive_timeouts: node.consecutive_timeouts })
          }
          continue
        }
        // Transport/route failure: did not consume a valid attempt.
        node.attempts = attempt - 1
        node.status = p.previousStatus
        node.last_error = { message: error.message, time: new Date().toISOString() }
        state.last_error = { stage: 'expert', node: node.id, message: error.message, time: new Date().toISOString() }
        await this.event(workspace, state, 'node/execution-error', { node: node.id, attempt, message: error.message })
        continue
      }
      if (outcome.parseError) {
        failed++
        await this.store.writeText(workspace, state.id, `nodes/${node.id}/attempt-${attempt}/result.raw.md`, outcome.text)
        await this.store.writeText(workspace, state.id, `${p.outputRelative}/raw_response.md`, outcome.text)
        const exhausted = node.attempts >= node.max_attempts
        node.last_error = { message: outcome.parseError.message, time: new Date().toISOString() }
        state.last_error = { stage: 'expert-format', node: node.id, message: outcome.parseError.message, time: new Date().toISOString() }
        if (exhausted && this.failurePolicy(state) === 'continue') {
          this.markNodeIncomplete(node, `连续 ${node.attempts} 次回执不符合 JSON 契约：${outcome.parseError.message}`, 'invalid_output')
          await this.event(workspace, state, 'node/submission-invalid', { node: node.id, attempt, message: outcome.parseError.message, status: node.status, incomplete: true })
          await this.event(workspace, state, 'node/incomplete', { node: node.id, reason: node.incomplete_reason, code: node.incomplete_code })
        } else {
          node.status = exhausted ? 'blocked' : 'needs_rework'
          if (node.status === 'blocked') state.status = 'escalated'
          await this.event(workspace, state, 'node/submission-invalid', { node: node.id, attempt, message: outcome.parseError.message, status: node.status })
        }
        continue
      }
      completed++
      node.consecutive_timeouts = 0
      const result = outcome.result
      const blockingCapability = result.capability_needs.some(n => n.blocking === true)
      const capabilityApps = await this.processCapabilityNeeds(workspace, state, result.capability_needs, { side: 'expert', node_id: node.id, expert_id: expert.id, attempt, role_id: expert.id }, exec)
      node.result = result
      node.status = blockingCapability ? 'needs_rework' : 'submitted'
      node.last_error = null
      state.last_error = null
      await this.store.writeJson(workspace, state.id, `nodes/${node.id}/attempt-${attempt}/result.json`, result)
      await this.store.writeText(workspace, state.id, `nodes/${node.id}/attempt-${attempt}/result.md`, this.renderResult(node))
      let evidenceAdded = 0
      try { evidenceAdded = await this.rememberEvidence(workspace, state, node, attempt, result, cache) }
      catch (error) { safeWarn(this.ctx, `证据缓存写入失败：${error?.message ?? error}`) }
      metrics.search_observed = Array.isArray(result.search_log) && result.search_log.length > 0
      metrics.search_novelty = evidenceAdded
      node.last_attempt_metrics = metrics
      node.search_history = [...(node.search_history ?? []).slice(-19), { attempt, observed: metrics.search_observed, novelty: evidenceAdded }]
      await this.event(workspace, state, 'node/submitted', {
        node: node.id, expert: node.owner, attempt, summary: result.summary, artifact_count: result.artifacts.length,
        evidence_count: result.evidence.length, blocking_capability: blockingCapability,
        capability_applications: capabilityApps.map(a => a.application_id),
        duration_ms: outcome.duration_ms, hedge_source: outcome.hedgeSource ?? null,
      })
      if (blockingCapability) {
        state.status = 'executing'
        this.enterCapabilityGate(state)
      }
    }
    const settled = await this.settleNodeChanges(workspace, state)
    await this.save(workspace, state)
    return {
      ok: true,
      message: `批量派工完成 ${prepared.length} 个节点：提交/解析成功 ${completed}，失败 ${failed}${settled.readyForAdjudication ? '；全部节点已终态，可进入裁决。' : ''}`,
      data: { ...this.summary(state), auto_batch: { dispatched: prepared.length, completed, failed, aborted: false, max_parallel: budget.max_parallel } },
    }
  }

  async expert(args, exec) {
    const { workspace, state } = await this.loadForExec({ mission_id: requiredText(args.mission_id, 'mission_id') }, exec)
    const nodeId = requiredText(args.node_id, 'node_id')
    if (state.status === 'escalated') await this.setStageError('任务因节点被阻塞/拒绝而暂停，等待任务提出者决定是否追加尝试。请使用 zongcai_en_allow_retry。', 'ZONGCAI_EN_ESCALATED')
    if (state.status === 'executing') {
      const settled = await this.settleNodeChanges(workspace, state)
      if (settled.skipped.length || settled.readyForAdjudication) await this.save(workspace, state)
    }
    if (state.nodes[nodeId]?.status === 'skipped') {
      return {
        ok: true,
        message: `节点 ${nodeId} 已因关键前置未完成而跳过：${state.nodes[nodeId].skip_reason}。${state.status === 'ready_for_adjudication' ? '全部节点已终态，请进入裁决。' : '其余可执行节点会继续。'}`,
        data: this.summary(state),
      }
    }
    if (state.status !== 'executing') await this.setStageError(`当前状态为 ${state.status}，只有 executing 可以派工`)
    const node = state.nodes[nodeId]
    if (!node) throw new ZongcaiInputError(`不存在节点 ${nodeId}。现有节点：${Object.keys(state.nodes).join(', ')}`)
    if (!['pending', 'needs_rework'].includes(node.status)) await this.setStageError(`节点 ${nodeId} 当前状态为 ${node.status}，不能派工。只有 pending 或 needs_rework 可执行。`)
    if (node.attempts >= node.max_attempts) {
      if (this.failurePolicy(state) === 'continue') {
        this.markNodeIncomplete(node, `节点已达到最大尝试次数 ${node.max_attempts}，已记录为未完成并继续其他可执行节点。`, 'retry_budget_exhausted')
        await this.settleNodeChanges(workspace, state)
        await this.save(workspace, state)
        await this.event(workspace, state, 'node/incomplete', { node: nodeId, reason: node.incomplete_reason, code: node.incomplete_code })
        return { ok: true, message: `节点 ${nodeId} 已用完尝试次数，已记录为未完成；任务会继续处理可执行节点。`, data: this.summary(state) }
      }
      await this.setStageError(`节点 ${nodeId} 已达到最大尝试次数 ${node.max_attempts}。需任务提出者批准后才能追加尝试。`, 'ZONGCAI_EN_RETRY_LIMIT')
    }
    const pendingDeps = node.depends_on.filter(id => {
      const dep = state.nodes[id]
      return !dep || !isTerminalNodeStatus(dep.status)
    })
    if (pendingDeps.length) await this.setStageError(`节点 ${nodeId} 的前置节点尚未通过或完成：${pendingDeps.join(', ')}`)
    const cache = await this.loadEvidenceCache(workspace, state)
    const attempt = node.attempts + 1
    this.applyRouteForAttempt(state, node, attempt)
    const expert = expertForNode(state, node)
    if (!expert) throw new Error(`节点 ${nodeId} 的负责专家 ${node.owner} 不在名册中`)
    const previousStatus = node.status
    node.attempts = attempt
    node.status = 'in_progress'
    node.last_error = null
    const outputRelative = `artifacts/${nodeId}/attempt-${attempt}`
    await this.store.ensureDir(workspace, state.id, outputRelative)
    const prompt = expertPrompt(state, node, attempt, outputRelative, { evidenceCache: cache })
    await this.store.writeText(workspace, state.id, `nodes/${nodeId}/attempt-${attempt}/prompt.md`, prompt)
    await this.save(workspace, state)
    await this.event(workspace, state, 'node/dispatched', { node: nodeId, expert: node.owner, attempt, provider: expert.model.provider, model: expert.model.model, routing_source: node.routing?.source ?? null, budget: this.optimization(state) })
    let text
    const started = Date.now()
    try {
      text = await this.callRole(expert, { label: `${expert.role} × ${node.title}（第 ${attempt} 次）`, prompt, parent: exec.agent, signal: exec.signal, isLeader: false, runSignal: exec.signal, timeoutMs: this.optimization(state).attempt_timeout_ms })
      if (this.optimization(state).adaptive_rate_limit) this.adaptiveLimiter.onSuccess(Date.now() - started)
    } catch (error) {
      const throttle = throttleInfo(error)
      if (throttle && this.optimization(state).adaptive_rate_limit) this.adaptiveLimiter.onThrottle(throttle)
      if (error?.code === 'ZONGCAI_EN_ROLE_TIMEOUT') {
        node.consecutive_timeouts = (node.consecutive_timeouts ?? 0) + 1
        node.last_error = { message: error.message, time: new Date().toISOString() }
        node.last_attempt_metrics = { attempt, duration_ms: Date.now() - started, timeout: true, routing: node.routing ?? null, finished_at: new Date().toISOString() }
        state.last_error = { stage: 'expert-timeout', node: nodeId, message: error.message, time: new Date().toISOString() }
        const exhausted = node.attempts >= node.max_attempts
        const repeated = this.maxSameFailure(state) > 0 && (node.consecutive_timeouts ?? 0) >= this.maxSameFailure(state)
        if ((exhausted || repeated) && this.failurePolicy(state) === 'continue') {
          this.markNodeIncomplete(node, `单次尝试超时（${Math.round(this.optimization(state).attempt_timeout_ms / 1000)} 秒硬预算）；${repeated ? '连续超时触发失败熔断' : '尝试次数已用尽'}，记录为未完成。`, 'attempt_timeout')
          await this.settleNodeChanges(workspace, state)
          await this.save(workspace, state)
          await this.event(workspace, state, 'node/execution-timeout', { node: nodeId, attempt, timeout_ms: this.optimization(state).attempt_timeout_ms, status: node.status, incomplete: true })
          await this.event(workspace, state, 'node/incomplete', { node: nodeId, reason: node.incomplete_reason, code: node.incomplete_code })
          return { ok: true, message: `节点 ${nodeId} 连续 ${node.consecutive_timeouts} 次候选尝试超时或已用完尝试次数，已记录为未完成；任务继续处理其他可执行节点。`, data: this.summary(state) }
        }
        if (exhausted) { node.status = 'blocked'; state.status = 'escalated' } else node.status = 'needs_rework'
        await this.save(workspace, state)
        await this.event(workspace, state, 'node/execution-timeout', { node: nodeId, attempt, timeout_ms: this.optimization(state).attempt_timeout_ms, status: node.status })
        throw error
      }
      // A transport/route failure did not consume a valid attempt; keep the node retryable.
      node.attempts = attempt - 1
      node.status = previousStatus
      node.last_error = { message: error.message, time: new Date().toISOString() }
      state.last_error = { stage: 'expert', node: nodeId, message: error.message, time: new Date().toISOString() }
      await this.save(workspace, state)
      await this.event(workspace, state, 'node/execution-error', { node: nodeId, attempt, message: error.message })
      throw error
    }
    let result
    try {
      result = normalizeResult(parseModelJson(text, `${expert.role} 的成果回执`))
    } catch (error) {
      const raw = error.rawText ?? text
      await this.store.writeText(workspace, state.id, `nodes/${nodeId}/attempt-${attempt}/result.raw.md`, raw)
      await this.store.writeText(workspace, state.id, `${outputRelative}/raw_response.md`, raw)
      const exhausted = node.attempts >= node.max_attempts
      node.last_error = { message: error.message, time: new Date().toISOString() }
      state.last_error = { stage: 'expert-format', node: nodeId, message: error.message, time: new Date().toISOString() }
      if (exhausted && this.failurePolicy(state) === 'continue') {
        this.markNodeIncomplete(node, `连续 ${node.attempts} 次回执不符合 JSON 契约：${error.message}`, 'invalid_output')
        await this.settleNodeChanges(workspace, state)
        await this.save(workspace, state)
        await this.event(workspace, state, 'node/submission-invalid', { node: nodeId, attempt, message: error.message, status: node.status, incomplete: true })
        await this.event(workspace, state, 'node/incomplete', { node: nodeId, reason: node.incomplete_reason, code: node.incomplete_code })
        return { ok: true, message: `专家 ${expert.id} 第 ${attempt} 次回执仍不符合 JSON 契约，已保存原始回复并将节点 ${nodeId} 记录为未完成；任务会继续处理可执行节点。原因：${error.message}`, data: this.summary(state) }
      }
      node.status = exhausted ? 'blocked' : 'needs_rework'
      if (node.status === 'blocked') state.status = 'escalated'
      await this.save(workspace, state)
      await this.event(workspace, state, 'node/submission-invalid', { node: nodeId, attempt, message: error.message, status: node.status })
      throw new Error(`专家 ${expert.id} 第 ${attempt} 次回执不符合 JSON 契约，已保存原始回复。节点状态：${node.status}。${node.status === 'blocked' ? '需任务提出者决定是否追加尝试。' : '请重新派工并明确要求返回合法 JSON。'} 原因：${error.message}`)
    }
    const blockingCapability = result.capability_needs.some(n => n.blocking === true)
    const capabilityApps = await this.processCapabilityNeeds(workspace, state, result.capability_needs, { side: 'expert', node_id: nodeId, expert_id: expert.id, attempt, role_id: expert.id }, exec)
    node.result = result
    node.status = blockingCapability ? 'needs_rework' : 'submitted'
    node.last_error = null
    state.last_error = null
    await this.store.writeJson(workspace, state.id, `nodes/${nodeId}/attempt-${attempt}/result.json`, result)
    await this.store.writeText(workspace, state.id, `nodes/${nodeId}/attempt-${attempt}/result.md`, this.renderResult(node))
    node.consecutive_timeouts = 0
    let evidenceAdded = 0
    try { evidenceAdded = await this.rememberEvidence(workspace, state, node, attempt, result, cache) }
    catch (error) { safeWarn(this.ctx, `证据缓存写入失败：${error?.message ?? error}`) }
    const searchObserved = Array.isArray(result.search_log) && result.search_log.length > 0
    node.last_attempt_metrics = { attempt, duration_ms: Date.now() - started, timeout: false, routing: node.routing ?? null, finished_at: new Date().toISOString(), search_observed: searchObserved, search_novelty: evidenceAdded }
    node.search_history = [...(node.search_history ?? []).slice(-19), { attempt, observed: searchObserved, novelty: evidenceAdded }]
    await this.event(workspace, state, 'node/submitted', { node: nodeId, expert: node.owner, attempt, summary: result.summary, artifact_count: result.artifacts.length, evidence_count: result.evidence.length, blocking_capability: blockingCapability, capability_applications: capabilityApps.map(a => a.application_id) })
    if (blockingCapability) {
      state.status = 'executing'
      this.enterCapabilityGate(state)
    }
    await this.save(workspace, state)
    return { ok: true, message: `${blockingCapability ? `专家 ${expert.id} 提交了节点 ${nodeId} 的第 ${attempt} 次工作，但报告了阻塞性的软件能力缺口。系统已自动在 GitHub 和 DSH 插件市场检索并生成申请，任务暂停等待用户审批；解决后需重新派工该节点。` : `专家 ${expert.id} 已提交节点 ${nodeId} 的第 ${attempt} 次成果。下一步由总裁评审；不要直接宣布通过。`}${this.capabilityNotice(capabilityApps)}`, data: { ...this.summary(state), node: { id: nodeId, status: node.status, attempts: node.attempts, summary: result.summary, artifacts: result.artifacts }, capability_applications: capabilityApps } }
  }

/**
   * P2 failure-driven HTN split. The failing node becomes a merge node, and
   * 2-4 independent children inherit its old dependencies. This runs only when
   * auto_split_on_failure is explicitly enabled and the same failure signature
   * has tripped the breaker.
   */
  async tryAutoSplitNode(workspace, state, node, review, exec) {
    const maxNodes = state.options?.max_nodes ?? 24
    const available = Math.min(4, maxNodes - Object.keys(state.nodes ?? {}).length)
    if (available < 2) {
      await this.event(workspace, state, 'node/htn-split-failed', { node: node.id, reason: `节点容量不足：最多 ${maxNodes} 个，当前已有 ${Object.keys(state.nodes ?? {}).length} 个` })
      return { ok: false, reason: '节点容量不足，无法拆成至少两个子节点' }
    }
    let text
    try {
      text = await this.callRole(state.team.leader, {
        label: `总裁 · HTN 失败拆分 ${node.id}`,
        prompt: leaderSplitPrompt(state, node, review), parent: exec.agent, signal: exec.signal,
        isLeader: true, runSignal: exec.signal, timeoutMs: this.optimization(state).attempt_timeout_ms,
      })
    } catch (error) {
      await this.event(workspace, state, 'node/htn-split-failed', { node: node.id, reason: `拆分调用失败：${error?.message ?? error}` })
      return { ok: false, reason: error?.message ?? String(error) }
    }
    let proposal
    try {
      proposal = normalizeSubtasks(parseModelJson(text, 'HTN 子任务拆分'), { max: available })
    } catch (error) {
      await this.event(workspace, state, 'node/htn-split-failed', { node: node.id, reason: error.message })
      return { ok: false, reason: error.message }
    }
    const original = {
      title: node.title, task: node.task, deliverable: node.deliverable,
      acceptance_criteria: [...(node.acceptance_criteria ?? [])],
      technical_guidance: node.technical_guidance ?? '', milestone_checkpoints: [...(node.milestone_checkpoints ?? [])],
      estimated_minutes: node.estimated_minutes ?? 30,
    }
    const oldDeps = [...new Set(node.depends_on ?? [])]
    const oldCritical = [...new Set(node.critical_depends_on ?? [])]
    const prefix = node.id.length <= 16 ? node.id : node.id.slice(0, 15)
    const children = []
    proposal.subtasks.forEach((subtask, index) => {
      let id = `${prefix}-${index + 1}`
      let suffix = index + 1
      while (state.nodes[id]) { suffix++; id = `${prefix.slice(0, 15)}-${suffix}` }
      const child = {
        ...subtask, id, phase: node.phase ?? '子任务', owner: node.owner,
        depends_on: [...oldDeps], critical_depends_on: [...oldCritical],
        milestone_checkpoints: [], status: 'pending', attempts: 0,
        max_attempts: state.options?.max_attempts ?? 2, gap_rework_count: 0,
        reviews: [], result: null, last_review: null, parent_id: node.id,
        htn_level: (node.htn_level ?? 0) + 1,
      }
      state.nodes[id] = child
      state.plan.nodes.push({
        id, title: child.title, phase: child.phase, owner: child.owner, task: child.task,
        depends_on: [...oldDeps], critical_depends_on: [...oldCritical],
        deliverable: child.deliverable, acceptance_criteria: [...child.acceptance_criteria],
        milestone_checkpoints: [], estimated_minutes: child.estimated_minutes,
        ...(child.technical_guidance ? { technical_guidance: child.technical_guidance } : {}),
      })
      children.push(child.id)
    })
    node.htn = {
      split_at: new Date().toISOString(), reason: review.feedback,
      failure_signature: review.failure_signature, children: [...children],
      original, previous_attempts: node.attempts, previous_reviews: node.reviews.length,
      split_rationale: proposal.reason ?? '',
    }
    node.title = `整合：${original.title}`.slice(0, 240)
    node.task = `基于子节点 ${children.join('、')} 的成果完成原节点的最终整合、交叉核对与统一论证；只做必要的补充，不重复全量检索。原任务：${original.task}`
    node.depends_on = [...new Set([...oldDeps, ...children])]
    node.critical_depends_on = [...new Set([...oldCritical, ...children])]
    node.status = 'pending'
    node.attempts = 0
    node.max_attempts = state.options?.max_attempts ?? 2
    node.gap_rework_count = 0
    node.reviews = []
    node.last_review = null
    node.result = null
    node.last_error = null
    delete node.incomplete_reason
    delete node.incomplete_code
    delete node.cascade_route
    delete node.routing
    const parentPlan = state.plan.nodes.find(n => n.id === node.id)
    if (parentPlan) {
      Object.assign(parentPlan, {
        title: node.title, task: node.task, depends_on: [...node.depends_on],
        critical_depends_on: [...node.critical_depends_on], acceptance_criteria: [...(node.acceptance_criteria ?? [])],
        deliverable: node.deliverable, estimated_minutes: original.estimated_minutes ?? 30,
      })
    }
    await this.save(workspace, state)
    await this.event(workspace, state, 'node/htn-split', {
      node: node.id, children, failure_signature: review.failure_signature,
      previous_attempts: node.htn.previous_attempts, reason: review.feedback,
    })
    return {
      ok: true, children,
      message: `节点 ${node.id} 连续出现相同失败，已触发重试熔断并自动做 HTN 拆分：新增 ${children.join('、')} 并行子节点，节点 ${node.id} 改为只做整合的归并节点。请调用 zongcai_en_advance 并行执行子节点；不要重建任务或重复已通过成果。`,
    }
  }

  async review(args, exec) {
    const { workspace, state } = await this.loadForExec({ mission_id: requiredText(args.mission_id, 'mission_id') }, exec)
    const nodeId = requiredText(args.node_id, 'node_id')
    if (state.status !== 'executing') await this.setStageError(`当前状态为 ${state.status}，只有 executing 可以评审节点（ escalated 时先处理阻塞节点）`)
    const node = state.nodes[nodeId]
    if (!node) throw new ZongcaiInputError(`不存在节点 ${nodeId}`)
    if (node.status !== 'submitted') await this.setStageError(`节点 ${nodeId} 当前状态为 ${node.status}，只有 submitted 可以评审`)
    const cheapScreen = this.optimization(state).cheap_review_screen ? cheapReviewScreen(node.result) : null
    if (cheapScreen) {
      const strict = this.failurePolicy(state) === 'escalate'
      const reason = cheapScreen.reason
      if (strict) {
        node.status = 'blocked'
        node.incomplete_reason = reason
        node.incomplete_code = cheapScreen.code
        node.last_error = { message: reason, time: new Date().toISOString() }
        state.status = 'escalated'
        await this.save(workspace, state)
        await this.event(workspace, state, 'leader/review-screened', { node: nodeId, decision: 'blocked', code: cheapScreen.code, reason, next_status: state.status })
        return { ok: true, message: `低成本预筛判定节点 ${nodeId} 成果不可用（${reason}），未调用完整复核；任务暂停等待任务提出者决定。`, data: { ...this.summary(state), cheap_screen: cheapScreen, escalated: true } }
      }
      this.markNodeIncomplete(node, reason, cheapScreen.code)
      await this.settleNodeChanges(workspace, state)
      await this.save(workspace, state)
      await this.event(workspace, state, 'leader/review-screened', { node: nodeId, decision: 'incomplete', code: cheapScreen.code, reason, next_status: state.status })
      await this.event(workspace, state, 'node/incomplete', { node: nodeId, reason, code: cheapScreen.code })
      return { ok: true, message: `低成本预筛判定节点 ${nodeId} 成果不可用（${reason}），未调用完整复核即可记录为未完成；任务继续其他可执行节点，最终说明将披露原因。`, data: { ...this.summary(state), cheap_screen: cheapScreen, incomplete: true } }
    }
    const text = await this.callRole(state.team.leader, { label: `总裁 · 评审 ${nodeId} ${node.title}`, prompt: leaderReviewPrompt(state, node), parent: exec.agent, signal: exec.signal, isLeader: true })
    let review
    try {
      // A malformed model reply must not corrupt the submitted state.
      review = normalizeReview(parseModelJson(text, '总裁节点评审'))
    } catch (error) {
      await this.store.writeText(workspace, state.id, `nodes/${nodeId}/attempt-${node.attempts}/review.raw.md`, text)
      state.last_error = { stage: 'review', node: nodeId, message: error.message, time: new Date().toISOString() }
      await this.save(workspace, state)
      throw error
    }
    if (review.verdict === 'pass_with_gaps') {
      const merged = []
      const seen = new Set()
      for (const gap of [...(node.result?.data_gaps ?? []), ...review.data_gaps]) {
        const key = JSON.stringify(gap)
        if (seen.has(key)) continue
        seen.add(key)
        merged.push(gap)
      }
      review.data_gaps = merged
      if (!merged.length) review.verdict = 'pass'
      else if (node.result) {
        node.result = {
          ...node.result,
          data_gaps: merged,
          completion_status: node.result.completion_status === 'completed' ? 'completed_with_gaps' : node.result.completion_status,
        }
      }
    }
    review.failure_signature = failureSignature(review)
    const record = { attempt: node.attempts, time: new Date().toISOString(), ...review }
    node.reviews.push(record)
    node.last_review = review
    this.recordRouteOutcome(node, review.verdict === 'pass' || review.verdict === 'pass_with_gaps')
    state.last_error = null
    await this.store.writeJson(workspace, state.id, `nodes/${nodeId}/attempt-${node.attempts}/review.json`, record)
    const capabilityApps = await this.processCapabilityNeeds(workspace, state, review.capability_needs, { side: 'leader', stage: 'review', node_id: nodeId, role_id: 'leader' }, exec)
    const strict = this.failurePolicy(state) === 'escalate'
    if (review.verdict === 'pass' || review.verdict === 'pass_with_gaps') {
      node.status = review.verdict === 'pass_with_gaps' ? 'passed_with_gaps' : 'passed'
      await this.settleNodeChanges(workspace, state)
      await this.event(workspace, state, 'leader/review', { node: nodeId, attempt: node.attempts, verdict: review.verdict, score: review.score, gap_count: review.data_gaps.length, next_status: state.status })
      await this.save(workspace, state)
      const gapNote = review.verdict === 'pass_with_gaps' ? `，带 ${review.data_gaps.length} 项数据/证据缺口` : ''
      return { ok: true, message: `总裁评审通过节点 ${nodeId}${gapNote}（分数 ${review.score ?? '未给'}）。${state.status === 'awaiting_capability' ? '但评审提出了阻塞性软件能力缺口；已自动检索并生成申请，任务暂停等待用户审批。' : state.status === 'ready_for_adjudication' ? '全部节点已终态（含带缺口、未完成或跳过），可进入总裁裁决。请调用 zongcai_en_leader stage=adjudicate；最终说明必须披露缺口与未完成原因。' : '请查看下一步可派工节点。'}${this.capabilityNotice(capabilityApps)}`, data: { ...this.summary(state), review } }
    }
    if (review.verdict === 'rework') {
      const resultHasGaps = (node.result?.data_gaps?.length ?? 0) > 0 || ['completed_with_gaps', 'cannot_complete'].includes(node.result?.completion_status)
      let gapLimitHit = false
      if (resultHasGaps) {
        node.gap_rework_count = (node.gap_rework_count ?? 0) + 1
        gapLimitHit = node.gap_rework_count > this.maxGapReworks(state)
      }
      const exhausted = node.attempts >= node.max_attempts
      const repeatedFailure = !exhausted && !gapLimitHit && shouldTripFailureBreaker({
        reviews: node.reviews, signature: review.failure_signature, maxSameFailure: this.maxSameFailure(state),
      })
      const saturationHit = resultHasGaps && !gapLimitHit && searchSaturated(node, { window: this.optimization(state).saturation_queries })
      const lowScoreStop = !saturationHit && this.optimization(state).max_low_score_reviews > 0 && lowScorePlateau(node, { threshold: 60, count: this.optimization(state).max_low_score_reviews })
      if (exhausted || gapLimitHit || repeatedFailure || saturationHit || lowScoreStop) {
        const reason = gapLimitHit
          ? `数据/证据缺口返工已达上限（允许 ${this.maxGapReworks(state)} 次），停止继续搜索/返工，记录为未完成。最近反馈：${review.feedback}`
          : repeatedFailure
            ? `相同失败签名连续出现 ${this.maxSameFailure(state)} 次，触发重试熔断，停止原样重跑整个节点。最近反馈：${review.feedback}`
          : saturationHit
            ? `连续 ${this.optimization(state).saturation_queries} 次检索没有新增有效来源/事实（VOI 饱和），停止继续搜索并记录为未完成。最近反馈：${review.feedback}`
          : lowScoreStop
            ? `连续 ${this.optimization(state).max_low_score_reviews} 次复核评分不高于 60（顺序低质量早停），停止原样重跑。最近反馈：${review.feedback}`
          : `节点已用完 ${node.max_attempts} 次尝试，记录为未完成。最近反馈：${review.feedback}`
        if (repeatedFailure && this.optimization(state).auto_split_on_failure) {
          const split = await this.tryAutoSplitNode(workspace, state, node, review, exec)
          if (split.ok) return { ok: true, message: split.message, data: { ...this.summary(state), review, htn_split: { node: node.id, children: split.children } } }
        }
        if (strict) {
          node.status = 'blocked'
          node.incomplete_reason = reason
          node.last_error = { message: reason, time: new Date().toISOString() }
          state.status = 'escalated'
          await this.event(workspace, state, 'leader/review', { node: nodeId, attempt: node.attempts, verdict: 'rework', score: review.score, exhausted: true, gap_limit_hit: gapLimitHit, repeated_failure: repeatedFailure, saturation: saturationHit, low_score_plateau: lowScoreStop, failure_signature: review.failure_signature, next_status: state.status })
          await this.save(workspace, state)
          return { ok: true, message: `总裁要求返工，但${gapLimitHit ? `节点 ${nodeId} 的数据缺口返工已达上限（允许 ${this.maxGapReworks(state)} 次）` : `节点 ${nodeId} 已用完 ${node.max_attempts} 次尝试`}，任务暂停等待任务提出者决定是否追加尝试或取消。`, data: { ...this.summary(state), review, escalated: true } }
        }
        this.markNodeIncomplete(node, reason, gapLimitHit ? 'gap_rework_limit' : repeatedFailure ? 'repeated_failure' : saturationHit ? 'search_saturation' : lowScoreStop ? 'low_score_plateau' : 'retry_budget_exhausted')
        await this.settleNodeChanges(workspace, state)
        await this.event(workspace, state, 'leader/review', { node: nodeId, attempt: node.attempts, verdict: 'rework', score: review.score, exhausted: true, gap_limit_hit: gapLimitHit, repeated_failure: repeatedFailure, saturation: saturationHit, low_score_plateau: lowScoreStop, failure_signature: review.failure_signature, next_status: state.status })
        await this.save(workspace, state)
        return { ok: true, message: `${gapLimitHit ? '节点数据缺口返工已达上限' : '节点已用完尝试次数'}，已记录为未完成，不再继续搜索/返工；任务会继续处理可执行节点，最终说明将披露缺口。${state.status === 'ready_for_adjudication' ? '全部节点已终态，可进入总裁裁决。' : ''}${this.capabilityNotice(capabilityApps)}`, data: { ...this.summary(state), review, incomplete: true } }
      }
      node.status = 'needs_rework'
      this.enterCapabilityGate(state)
      await this.event(workspace, state, 'leader/review', { node: nodeId, attempt: node.attempts, verdict: 'rework', score: review.score, exhausted: false, gap_rework_count: node.gap_rework_count, next_status: state.status })
      await this.save(workspace, state)
      return { ok: true, message: (state.status === 'awaiting_capability' ? `总裁要求返工节点 ${nodeId}，并提出阻塞性软件能力缺口；系统已自动检索并生成申请，任务暂停等待用户审批。` : `总裁要求返工节点 ${nodeId}。下一次派工会自动附上本轮反馈。`) + this.capabilityNotice(capabilityApps), data: { ...this.summary(state), review } }
    }
    if (review.verdict === 'incomplete') {
      const reason = review.feedback || review.defects.join('；') || '评审判定当前条件下无法完成'
      if (strict) {
        node.status = 'blocked'
        node.incomplete_reason = reason
        node.incomplete_code = 'review_incomplete'
        node.last_error = { message: reason, time: new Date().toISOString() }
        state.status = 'escalated'
        await this.event(workspace, state, 'leader/review', { node: nodeId, attempt: node.attempts, verdict: 'incomplete', score: review.score, next_status: state.status })
        await this.save(workspace, state)
        return { ok: true, message: `总裁判定节点 ${nodeId} 当前条件下无法完成：${reason}。任务暂停等待任务提出者决定是否追加尝试或取消。`, data: { ...this.summary(state), review, escalated: true } }
      }
      this.markNodeIncomplete(node, reason, 'review_incomplete')
      await this.settleNodeChanges(workspace, state)
      await this.event(workspace, state, 'leader/review', { node: nodeId, attempt: node.attempts, verdict: 'incomplete', score: review.score, next_status: state.status })
      await this.save(workspace, state)
      return { ok: true, message: `总裁判定节点 ${nodeId} 当前条件下无法完成，已记录为未完成并继续其他可执行节点；关键依赖该节点的后续节点将自动跳过。${state.status === 'ready_for_adjudication' ? '全部节点已终态，可进入总裁裁决。' : ''}${this.capabilityNotice(capabilityApps)}`, data: { ...this.summary(state), review, incomplete: true } }
    }
    if (strict) {
      node.status = 'rejected'
      state.status = 'escalated'
      await this.event(workspace, state, 'leader/review', { node: nodeId, attempt: node.attempts, verdict: 'reject', score: review.score, next_status: state.status })
      await this.save(workspace, state)
      return { ok: true, message: `总裁拒绝节点 ${nodeId} 的成果。任务暂停等待任务提出者决定；不能用该成果进入最终综合。${this.capabilityNotice(capabilityApps)}`, data: { ...this.summary(state), review, escalated: true } }
    }
    const rejectReason = review.feedback || review.defects.join('；') || '评审判定成果方向/方法不可用'
    this.markNodeIncomplete(node, rejectReason, 'rejected')
    await this.settleNodeChanges(workspace, state)
    await this.event(workspace, state, 'leader/review', { node: nodeId, attempt: node.attempts, verdict: 'reject', score: review.score, next_status: state.status })
    await this.save(workspace, state)
    return { ok: true, message: `总裁拒绝节点 ${nodeId} 的成果，已记录为未完成并继续其他可执行节点（不采用该成果作为通过结果）；关键依赖该节点的后续节点将自动跳过，最终说明将披露原因。${state.status === 'ready_for_adjudication' ? '全部节点已终态，可进入总裁裁决。' : ''}${this.capabilityNotice(capabilityApps)}`, data: { ...this.summary(state), review, incomplete: true } }
  }

  async allowRetry(args, exec) {
    const { workspace, state } = await this.loadForExec({ mission_id: requiredText(args.mission_id, 'mission_id') }, exec)
    if (state.status !== 'escalated') await this.setStageError(`当前状态为 ${state.status}，没有等待追加尝试授权的阻塞节点`)
    const nodeId = requiredText(args.node_id, 'node_id')
    const statement = requiredText(args.user_statement, 'user_statement')
    const node = state.nodes[nodeId]
    if (!node) throw new ZongcaiInputError(`不存在节点 ${nodeId}`)
    if (!['blocked', 'rejected'].includes(node.status)) await this.setStageError(`节点 ${nodeId} 状态为 ${node.status}，不是阻塞节点`)
    const extra = args.extra_attempts ?? 1
    if (!Number.isInteger(extra) || extra < 1 || extra > 5) throw new ZongcaiInputError('extra_attempts 必须是 1–5 的整数')
    node.max_attempts = node.attempts + extra
    node.status = 'needs_rework'
    state.status = 'executing'
    await this.store.writeText(workspace, state.id, `nodes/${nodeId}/retry-authorization-${Date.now()}.md`, `任务提出者批准追加尝试：\n\n${statement}\n\n追加次数：${extra}；新的上限：${node.max_attempts}`)
    await this.event(workspace, state, 'user/retry-authorized', { node: nodeId, extra, max_attempts: node.max_attempts, statement })
    await this.save(workspace, state)
    return { ok: true, message: `已记录任务提出者批准，为节点 ${nodeId} 追加 ${extra} 次尝试。请重新派工。`, data: this.summary(state) }
  }

  /**
   * Advance the current mission without returning to the moderator after every
   * node. Ready experts run in the deterministic plan order; each submission is
   * immediately reviewed; rework is re-dispatched while attempts remain. Any
   * permission gate, blocker, pause, cancellation or step budget stops the loop.
   */
  async advance(args, exec) {
    const missionId = requiredText(args.mission_id, 'mission_id')
    const maxSteps = args.max_steps === undefined ? 12 : args.max_steps
    if (!Number.isInteger(maxSteps) || maxSteps < 1 || maxSteps > 60) throw new ZongcaiInputError('max_steps 必须是 1–60 的整数')
    let steps = 0
    let dispatches = 0
    let reviews = 0
    let current
    let stopped = 'step_budget'
    while (steps < maxSteps) {
      current = (await this.status({ mission_id: missionId }, exec)).data
      if (current.status !== 'executing') { stopped = current.status; break }
      const run = this.controls.runForSignal(exec.signal)
      if (exec.signal?.aborted || run?.userInterrupted || run?.pauseRequested || run?.userCancelled || run?.abortedNode || run?.externalAborted) { stopped = 'control_requested'; break }
      if (current.submitted_nodes.length) {
        await this.review({ mission_id: missionId, node_id: current.submitted_nodes[0] }, exec)
        reviews++
      } else if (current.ready_nodes.length) {
        const remaining = Math.max(1, maxSteps - steps)
        const planningState = {
          nodes: Object.fromEntries((current.nodes ?? []).map(n => [n.id, n])),
          plan: { optimization: current.workflow_optimization, nodes: current.nodes ?? [] },
        }
        const ordered = prioritizeReadyNodes(planningState, current.ready_nodes)
        const selection = await this.selectAutoConcurrentNodes({
          mission_id: missionId, ordered_ids: ordered, remaining_steps: remaining,
        }, exec)
        const selected = selection.selected
        const batch = await this.dispatchExpertBatch({ mission_id: missionId, node_ids: selected }, exec)
        const dispatchedNow = batch.data.auto_batch?.dispatched ?? 0
        dispatches += dispatchedNow
        steps += Math.max(0, dispatchedNow - 1)
      } else { stopped = 'no_action'; break }
      steps++
    }
    const final = (await this.status({ mission_id: missionId }, exec)).data
    if (stopped === 'step_budget' && final.status !== 'executing') stopped = final.status
    const counts = { steps, dispatches, reviews, max_steps: maxSteps, stopped_reason: stopped }
    const message = steps === 0
      ? `自动推进没有执行新的步骤：任务状态为 ${final.status}，stopped_reason=${stopped}。`
      : `已在同一任务内自动推进 ${steps} 步（专家派工 ${dispatches} 次、总裁评审 ${reviews} 次），当前状态 ${final.status}，停止原因 ${stopped}。${final.status === 'ready_for_adjudication' ? '全部节点已进入终态（含带缺口通过、未完成或跳过），可进入总裁裁决；最终说明必须披露缺口与未完成原因。' : final.status === 'executing' ? '仍有可继续节点；可再次调用 zongcai_en_advance。' : ''}`
    return { ok: true, message, data: { ...final, auto_advance: counts } }
  }

  async deliverUnfinishedReport(workspace, state) {
    const nodes = Object.values(state.nodes ?? {})
    const counts = countNodeStatuses(state)
    const nodeLines = nodes.map(node => `- **${node.id} ${node.title}** (${node.status}): ${node.incomplete_reason || node.skip_reason || node.last_error?.message || 'No reason recorded'}`)
    const gaps = this.gapLines(state)
    const finalMarkdown = [
      `# ${state.mission.title}: Mission incomplete`, '',
      '> No node produced a synthesizable result in this mission. The host generated this report from node execution and dependency records; it does not substitute speculation for actual results.', '',
      '## Overall conclusion', 'The mission could not produce a deliverable professional result under the current conditions.', '',
      '## Results by node', ...nodeLines, '',
      '## Data gaps and unfinished items', ...(gaps.length ? gaps : ['- No additional gaps recorded']), '',
      '## Next steps', '- Provide the missing data sources, access permissions or required capabilities, then start a new related mission. Do not treat this report as a completed deliverable.', '',
    ].join('\n')
    const unresolved = nodes.flatMap(node => [node.incomplete_reason || node.skip_reason].filter(Boolean))
    const synthesis = {
      title: `${state.mission.title}: Mission incomplete`,
      final_markdown: finalMarkdown,
      artifacts: [],
      executive_summary: 'None of the planned nodes produced a synthesizable result.',
      source_map: [],
      unresolved_risks: unresolved,
      quality_statement: 'The mission did not meet its acceptance criteria. This report discloses only the reasons for non-completion, critical-dependency skips and data gaps.',
      verification: ['The host checked all node statuses, completion progress and critical-dependency skip records.'],
      data_gaps: [],
      capability_needs: [],
    }
    state.synthesis = synthesis
    state.adjudication = {
      candidate_assessments: nodes.map(node => ({
        source_id: node.id, strengths: [], weaknesses: [node.incomplete_reason || node.skip_reason || 'No usable result'],
        recommended_for_backbone: false, reason: 'No usable result',
      })),
      backbone: null,
      adopted: [],
      rejected: [],
      conflicts: [],
      unresolved_risks: unresolved,
      synthesis_brief: 'No node produced a usable result; generate the incomplete-mission report directly.',
      data_gaps: [],
      capability_needs: [],
    }
    state.final = {
      title: synthesis.title,
      deliverable_path: `${state.run_dir}/final/deliverable.md`,
      decision_record_path: `${state.run_dir}/final/adjudication-and-synthesis.md`,
      run_dir: state.run_dir,
      workflow_mode: 'workflow',
      unfinished: true,
    }
    state.status = 'delivered'
    state.last_error = null
    await this.store.writeText(workspace, state.id, 'final/deliverable.md', `${synthesis.final_markdown.endsWith('\n') ? synthesis.final_markdown : `${synthesis.final_markdown}\n`}`)
    await this.store.writeText(workspace, state.id, 'final/adjudication-and-synthesis.md', this.renderDecisionRecord(state))
    await this.store.writeJson(workspace, state.id, 'synthesis.json', synthesis)
    const checks = await this.verifyArtifacts(workspace, state)
    state.final.artifact_checks = checks
    await this.store.writeJson(workspace, state.id, 'manifest.json', {
      mission_id: state.id, title: state.mission.title, delivered_at: new Date().toISOString(),
      workflow_mode: 'workflow', unfinished: true,
      leader: { id: state.team.leader.id, model: state.team.leader.model },
      experts: state.team.experts.map(e => ({ id: e.id, role: e.role, model: e.model })),
      deliverables: [state.final.deliverable_path, state.final.decision_record_path],
      artifacts: checks,
      node_status_counts: counts,
      data_gaps: this.dataGapsForState(state),
      capabilities: this.capabilitiesSummary(state).applications.map(a => ({ id: a.application_id, status: a.status, kind: a.need?.kind, request: a.need?.need, recommendation: a.recommendation ? { candidate_id: a.recommendation.candidate_id, name: a.recommendation.name, source: a.recommendation.source } : null })),
    })
    await this.save(workspace, state)
    await this.event(workspace, state, 'mission/delivered', {
      deliverable: state.final.deliverable_path, decision_record: state.final.decision_record_path,
      workflow_mode: 'workflow', unfinished: true,
    })
    try { await this.evolution?.recordOutcome(workspace, state) } catch (error) { safeWarn(this.ctx, `自进化经验记录失败：${error?.message ?? error}`) }
    return { ok: true, message: '没有任何节点形成可综合的成果；已生成《任务未完成说明》，列出原因、数据缺口与关键依赖跳过。请用 present 交付并如实说明未完成任务。', data: this.summary(state) }
  }

  async adjudicate(args, exec) {
    const { workspace, state } = await this.loadForExec({ mission_id: requiredText(args.mission_id, 'mission_id') }, exec)
    if (state.status !== 'ready_for_adjudication') await this.setStageError(`当前状态为 ${state.status}，只有 ready_for_adjudication 可以裁决`)
    if (!Object.values(state.nodes ?? {}).some(nodeHasResult)) return this.deliverUnfinishedReport(workspace, state)
    const text = await this.callRole(state.team.leader, { label: '总裁 · 综合评判与裁决', prompt: leaderAdjudicatePrompt(state), parent: exec.agent, signal: exec.signal, isLeader: true })
    let adj
    try {
      adj = normalizeAdjudication(parseModelJson(text, '总裁裁决'))
      if (!state.nodes[adj.backbone]) throw new ZongcaiInputError(`adjudication.backbone=${adj.backbone} 不是有效节点编号`)
      if (!nodeHasResult(state.nodes[adj.backbone])) throw new ZongcaiInputError(`adjudication.backbone=${adj.backbone} 没有可用的实际成果；必须选择有成果回执的节点`)
    } catch (error) {
      await this.store.writeText(workspace, state.id, 'adjudication-raw.md', text)
      state.last_error = { stage: 'adjudicate', message: error.message, time: new Date().toISOString() }
      await this.save(workspace, state)
      throw error
    }
    state.adjudication = adj
    state.status = 'adjudicated'
    state.last_error = null
    const capabilityApps = await this.processCapabilityNeeds(workspace, state, adj.capability_needs, { side: 'leader', stage: 'adjudicate', role_id: 'leader' }, exec)
    this.enterCapabilityGate(state)
    await this.store.writeJson(workspace, state.id, 'adjudication.json', adj)
    await this.save(workspace, state)
    await this.event(workspace, state, 'leader/adjudicated', { backbone: adj.backbone, adopted_count: adj.adopted.length, rejected_count: adj.rejected.length, conflict_count: adj.conflicts.length })
    return { ok: true, message: `总裁裁决已完成并冻结，主干为 ${adj.backbone}。${state.status === 'awaiting_capability' ? '但裁决提出阻塞性软件能力缺口；已自动检索并生成申请，任务暂停等待用户审批。' : '请调用 zongcai_en_leader stage=synthesize 生成最终综合成品；综合必须包含数据缺口与未完成/跳过节点说明。'}${this.capabilityNotice(capabilityApps)}`, data: { ...this.summary(state), adjudication: adj } }
  }

  async directSolve(args, exec) {
    const { workspace, state } = await this.loadForExec({ mission_id: requiredText(args.mission_id, 'mission_id') }, exec)
    if (state.status !== 'ready_for_direct') await this.setStageError(`当前状态为 ${state.status}，只有 ready_for_direct 可以直接执行`)
    const pendingPath = 'direct-pending.json'
    let synthesis = null
    try { synthesis = normalizeSynthesis(parseJsonArg(await fs.readFile(this.store.filePath(workspace, state.id, pendingPath), 'utf8'), '待处理的直接执行成品')) } catch { synthesis = null }
    if (!synthesis) {
      const text = await this.callRole(state.team.leader, { label: '总裁 · 直接执行', prompt: directSolvePrompt(state), parent: exec.agent, signal: exec.signal, isLeader: true })
      try {
        synthesis = normalizeSynthesis(parseModelJson(text, '总裁直接执行成品'))
      } catch (error) {
        await this.store.writeText(workspace, state.id, 'direct-raw.md', text)
        state.last_error = { stage: 'direct', message: error.message, time: new Date().toISOString() }
        await this.save(workspace, state)
        throw error
      }
    }
    const capabilityApps = await this.processCapabilityNeeds(workspace, state, synthesis.capability_needs, { side: 'leader', stage: 'direct', role_id: 'leader' }, exec)
    if (this.hasUnresolvedBlockingCapabilities(state)) {
      state.status = 'awaiting_capability'
      state.capability_resume_status = 'ready_for_direct'
      state.last_error = null
      await this.store.writeJson(workspace, state.id, pendingPath, synthesis)
      await this.save(workspace, state)
      return { ok: true, message: `总裁直接执行时发现阻塞性的软件能力缺口；系统已自动检索并生成申请，尚未交付最终稿。任务暂停等待用户审批，解决后需要重新调用 zongcai_en_leader stage=direct。${this.capabilityNotice(capabilityApps)}`, data: { ...this.summary(state), capability_applications: capabilityApps } }
    }
    state.synthesis = synthesis
    this.appendGapAppendix(state)
    synthesis = state.synthesis
    state.last_error = null
    await this.store.writeText(workspace, state.id, 'final/deliverable.md', synthesis.final_markdown.endsWith('\n') ? synthesis.final_markdown : `${synthesis.final_markdown}\n`)
    await this.store.writeText(workspace, state.id, 'final/adjudication-and-synthesis.md', this.renderDecisionRecord(state))
    await this.store.writeJson(workspace, state.id, 'synthesis.json', synthesis)
    await this.store.writeJson(workspace, state.id, pendingPath, null)
    state.final = {
      title: synthesis.title,
      deliverable_path: `${state.run_dir}/final/deliverable.md`,
      decision_record_path: `${state.run_dir}/final/adjudication-and-synthesis.md`,
      run_dir: state.run_dir,
      workflow_mode: 'direct',
    }
    state.status = 'delivered'
    const checks = await this.verifyArtifacts(workspace, state)
    state.final.artifact_checks = checks
    await this.store.writeJson(workspace, state.id, 'manifest.json', {
      mission_id: state.id, title: state.mission.title, delivered_at: new Date().toISOString(), workflow_mode: 'direct',
      leader: { id: state.team.leader.id, model: state.team.leader.model },
      experts: state.team.experts.map(e => ({ id: e.id, role: e.role, model: e.model })),
      deliverables: [state.final.deliverable_path, state.final.decision_record_path],
      artifacts: checks,
      node_status_counts: countNodeStatuses(state),
      data_gaps: this.dataGapsForState(state),
      capabilities: this.capabilitiesSummary(state).applications.map(a => ({ id: a.application_id, status: a.status, kind: a.need?.kind, request: a.need?.need, recommendation: a.recommendation ? { candidate_id: a.recommendation.candidate_id, name: a.recommendation.name, source: a.recommendation.source } : null })),
    })
    await this.save(workspace, state)
    await this.event(workspace, state, 'mission/delivered', { deliverable: state.final.deliverable_path, decision_record: state.final.decision_record_path, workflow_mode: 'direct' })
    try { await this.evolution?.recordOutcome(workspace, state) } catch (error) { safeWarn(this.ctx, `自进化经验记录失败：${error?.message ?? error}`) }
    const gapNote = this.dataGapsForState(state).length ? '最终稿已附加数据/证据缺口说明；汇报时请如实说明，不要将缺口写成已核实事实。' : ''
    return { ok: true, message: `总裁已按 direct 模式直接执行并交付（未搭建多节点工作流）。主成果：${state.final.deliverable_path}；执行说明：${state.final.decision_record_path}。请用 present 向用户交付文件，并在回复中给出结论摘要、局限与真实文件路径。${gapNote}${this.capabilityNotice(capabilityApps)}`, data: this.summary(state) }
  }

  async synthesize(args, exec) {
    const { workspace, state } = await this.loadForExec({ mission_id: requiredText(args.mission_id, 'mission_id') }, exec)
    if (state.status !== 'adjudicated') await this.setStageError(`当前状态为 ${state.status}，只有 adjudicated 可以综合交付`)
    const text = await this.callRole(state.team.leader, { label: '总裁 · 综合成稿与交付', prompt: leaderSynthesizePrompt(state), parent: exec.agent, signal: exec.signal, isLeader: true })
    let synthesis
    try {
      synthesis = normalizeSynthesis(parseModelJson(text, '总裁综合成品'))
    } catch (error) {
      await this.store.writeText(workspace, state.id, 'synthesis-raw.md', text)
      state.last_error = { stage: 'synthesize', message: error.message, time: new Date().toISOString() }
      await this.save(workspace, state)
      throw error
    }
    const capabilityApps = await this.processCapabilityNeeds(workspace, state, synthesis.capability_needs, { side: 'leader', stage: 'synthesize', role_id: 'leader' }, exec)
    if (this.hasUnresolvedBlockingCapabilities(state)) {
      state.status = 'awaiting_capability'
      state.capability_resume_status = 'adjudicated'
      state.last_error = null
      await this.store.writeJson(workspace, state.id, 'synthesis-pending.json', synthesis)
      await this.save(workspace, state)
      return { ok: true, message: `总裁综合时发现阻塞性的软件能力缺口；系统已自动在 GitHub 和 DSH 插件市场检索并生成申请，尚未交付最终稿。任务暂停等待用户审批，解决后需要重新调用 zongcai_en_leader stage=synthesize。${this.capabilityNotice(capabilityApps)}`, data: { ...this.summary(state), capability_applications: capabilityApps } }
    }
    state.synthesis = synthesis
    this.appendGapAppendix(state)
    synthesis = state.synthesis
    state.last_error = null
    await this.store.writeText(workspace, state.id, 'final/deliverable.md', synthesis.final_markdown.endsWith('\n') ? synthesis.final_markdown : `${synthesis.final_markdown}\n`)
    await this.store.writeText(workspace, state.id, 'final/adjudication-and-synthesis.md', this.renderDecisionRecord(state))
    await this.store.writeJson(workspace, state.id, 'synthesis.json', synthesis)
    state.final = {
      title: synthesis.title,
      deliverable_path: `${state.run_dir}/final/deliverable.md`,
      decision_record_path: `${state.run_dir}/final/adjudication-and-synthesis.md`,
      run_dir: state.run_dir,
    }
    state.status = 'delivered'
    const checks = await this.verifyArtifacts(workspace, state)
    state.final.artifact_checks = checks
    await this.store.writeJson(workspace, state.id, 'manifest.json', {
      mission_id: state.id, title: state.mission.title, delivered_at: new Date().toISOString(),
      leader: { id: state.team.leader.id, model: state.team.leader.model },
      experts: state.team.experts.map(e => ({ id: e.id, role: e.role, model: e.model })),
      deliverables: [state.final.deliverable_path, state.final.decision_record_path],
      artifacts: checks,
      node_status_counts: countNodeStatuses(state),
      data_gaps: this.dataGapsForState(state),
      capabilities: this.capabilitiesSummary(state).applications.map(a => ({ id: a.application_id, status: a.status, kind: a.need?.kind, request: a.need?.need, recommendation: a.recommendation ? { candidate_id: a.recommendation.candidate_id, name: a.recommendation.name, source: a.recommendation.source } : null })),
    })
    await this.save(workspace, state)
    await this.event(workspace, state, 'mission/delivered', { deliverable: state.final.deliverable_path, decision_record: state.final.decision_record_path })
    try { await this.evolution?.recordOutcome(workspace, state) } catch (error) { safeWarn(this.ctx, `自进化经验记录失败：${error?.message ?? error}`) }
    const gapNote = this.gapLines(state).length ? '最终稿已附加数据缺口与未完成事项；汇报时请如实说明，不要将带缺口结论写成完全核实。' : ''
    return { ok: true, message: `总裁已综合成稿并交付。主成果：${state.final.deliverable_path}；裁决说明：${state.final.decision_record_path}。请用 present 向用户交付文件，并在回复中给出结论摘要、局限与真实文件路径。${gapNote}${this.capabilityNotice(capabilityApps)}`, data: this.summary(state) }
  }

  async verifyArtifacts(workspace, state) {
    const checks = []
    for (const node of Object.values(state.nodes)) {
      for (const artifact of node.result?.artifacts ?? []) {
        if (!artifact || typeof artifact.path !== 'string') continue
        const abs = path.resolve(workspace, artifact.path)
        if (!abs.startsWith(path.resolve(workspace) + path.sep) && abs !== path.resolve(workspace)) {
          checks.push({ node: node.id, path: artifact.path, exists: false, reason: '路径位于工作区之外，不能在交付中验证' })
          continue
        }
        try {
          const stat = await fs.stat(abs)
          checks.push({ node: node.id, path: artifact.path, exists: stat.isFile(), bytes: stat.size })
        } catch {
          checks.push({ node: node.id, path: artifact.path, exists: false })
        }
      }
    }
    for (const artifact of state.synthesis?.artifacts ?? []) {
      if (!artifact || typeof artifact.path !== 'string') continue
      const abs = path.resolve(workspace, artifact.path)
      if (!abs.startsWith(path.resolve(workspace) + path.sep) && abs !== path.resolve(workspace)) {
        checks.push({ node: 'synthesis', path: artifact.path, exists: false, reason: '路径位于工作区之外，不能在交付中验证' })
        continue
      }
      try {
        const stat = await fs.stat(abs)
        checks.push({ node: 'synthesis', path: artifact.path, exists: stat.isFile(), bytes: stat.size })
      } catch { checks.push({ node: 'synthesis', path: artifact.path, exists: false }) }
    }
    return checks
  }

  async status(args, exec) {
    const { workspace, state } = await this.loadForExec({ mission_id: args.mission_id, allow_latest: !args.mission_id }, exec)
    if (state.status === 'executing') {
      const settled = await this.settleNodeChanges(workspace, state)
      if (settled.skipped.length || settled.readyForAdjudication) await this.save(workspace, state)
    }
    return { ok: true, message: `任务 ${state.id} 当前状态：${state.status}`, data: this.summary(state) }
  }

  async workflowStrategy(args, exec) {
    const textArg = typeof args.task === 'string' ? args.task.trim() : ''
    let state = null
    if (args.mission_id || !textArg) {
      try {
        const loaded = await this.loadForExec({ mission_id: args.mission_id, allow_latest: !args.mission_id }, exec)
        state = loaded.state
      } catch (error) { if (!textArg) throw error }
    }
    const text = textArg || (state ? taskTextFromState(state) : '')
    if (!text) throw new ZongcaiInputError('workflow_strategy 需要提供 task 文本或已存在的 mission_id')
    const triage = { ...(state?.triage ?? {}) }
    if (args.workflow_mode && !['direct', 'workflow'].includes(args.workflow_mode)) throw new ZongcaiInputError('workflow_mode 必须是 direct 或 workflow')
    if (args.workflow_mode) triage.workflow_mode = args.workflow_mode
    if (args.complexity) triage.complexity = args.complexity
    if (Number.isInteger(args.estimated_nodes)) triage.estimated_nodes = args.estimated_nodes
    if (args.optimization_goal) triage.optimization_goal = args.optimization_goal
    const strategy = selectWorkflowStrategy({ mission: state?.mission ?? null, text, triage, expertCount: state?.team?.experts?.length ?? 0 })
    const detail = strategy.algorithms.map(id => {
      const a = algorithmById(id)
      return { id, name: a?.name ?? id, source: a?.source ?? null, repo: a?.repo ?? null, url: a?.repo ? `https://github.com/${a.repo}` : null, catalogId: a?.catalogId ?? null, altCatalogIds: a?.altCatalogIds ?? [], license: a?.license ?? null, when: a?.when ?? null, effect: a?.effect ?? null, autoAcquire: a?.autoAcquire === true, acquireSkipReason: a?.acquireSkipReason ?? null }
    })
    const available = WORKFLOW_ALGORITHMS.map(a => ({ id: a.id, name: a.name, source: a.source, repo: a.repo, url: a.repo ? `https://github.com/${a.repo}` : null, catalogId: a.catalogId ?? null, altCatalogIds: a.altCatalogIds ?? [], license: a.license, selectable: a.selectable !== false, when: a.when, effect: a.effect, autoAcquire: a.autoAcquire === true, acquireSkipReason: a.acquireSkipReason ?? null }))
    const autoAcquire = strategy.algorithms.filter(id => algorithmById(id)?.autoAcquire === true)
    const nativeOnly = strategy.algorithms.filter(id => algorithmById(id)?.autoAcquire !== true).map(id => ({ id, reason: algorithmById(id)?.acquireSkipReason ?? '没有可自动获取的免费开源包，使用原生实现' }))
    return { ok: true, message: `建议执行路径=${strategy.mode}，拓扑=${strategy.topology}，优化目标=${strategy.goal}，从 ${available.filter(a => a.selectable).length} 个可开源借鉴算法中选 ${strategy.algorithms.length} 个。此查询只读；任务开始前会自动获取所选算法对应的免费开源包（缓存优先），无许可/超大/商业项降级为原生算法。`, data: { mission_id: state?.id ?? null, ...strategy, algorithms_detail: detail, available_algorithms: available, auto_acquire_algorithms: autoAcquire, native_only_algorithms: nativeOnly } }
  }

  async evolve(args, exec) {
    const action = requiredText(args.action, 'action')
    if (!this.evolution) throw new ZongcaiInputError('自进化引擎已禁用（config.evolution=false）')
    if (action === 'status') return { ok: true, message: '已读取自进化引擎状态。', data: await this.evolution.cycleSummary() }
    if (action === 'run') {
      const data = await this.evolution.runCycle('manual', { force: true })
      return {
        ok: true,
        message: data.changed ? `自进化规则已更新到 r${data.revision}。` : data.rolledBack ? '检测到质量回退，已回滚自进化规则。' : '已完成一次低资源统计与规则检查，无需变更。',
        data,
      }
    }
    if (action === 'rollback_profile') return { ok: true, message: '已回滚到上一版自进化规则。', data: await this.evolution.rollbackProfile('manual') }
    if (action === 'kit') return { ok: true, message: '自进化能力包登记（外部仓库仅按需安装或参考，不随插件激活启动）。', data: await this.evolution.kit() }
    if (action === 'check_update') {
      const data = await this.evolution.checkUpdate()
      return { ok: true, message: data.available ? `发现更新 ${data.latest}（当前 ${data.current}），来源 ${data.source}；需先 stage_update 验证。` : `没有可用更新（原因：${data.reason}）。`, data }
    }
    if (action === 'stage_update') {
      const found = await this.evolution.checkUpdate()
      if (!found.available) return { ok: true, message: `没有可暂存的更新（原因：${found.reason}）。`, data: found }
      const data = await this.evolution.stageUpdate(found)
      return { ok: true, message: `更新 ${found.latest} 已下载并通过 doctor 与完整测试，暂存但未替换；用户明确要求后再调用 apply_update。`, data }
    }
    if (action === 'apply_update') return { ok: true, message: '已应用暂存更新并通过应用前测试；必须重启 DSH 才会加载新代码。已自动备份，可用 rollback 恢复。', data: await this.evolution.applyStagedUpdate() }
    if (action === 'rollback') return { ok: true, message: '已恢复最近一次插件备份；必须重启 DSH 才会生效。', data: await this.evolution.rollbackPackage() }
    throw new ZongcaiInputError('action 必须是 status / run / check_update / stage_update / apply_update / rollback / rollback_profile / kit')
  }

  summary(state) {
    const nodes = Object.values(state.nodes ?? {}).map(n => {
      const expert = expertForNode(state, n)
      return {
        id: n.id, title: n.title, owner: n.owner, owner_model: modelLabel(expert?.model), status: n.status, attempts: n.attempts, max_attempts: n.max_attempts,
        estimated_minutes: n.estimated_minutes ?? 30, routing: n.routing ?? null,
        last_attempt_metrics: n.last_attempt_metrics ?? null, failure_signature: n.last_review?.failure_signature ?? null,
        depends_on: n.depends_on, critical_depends_on: n.critical_depends_on ?? [], last_score: n.last_review?.score ?? null,
        last_feedback: n.last_review?.feedback || undefined,
        summary: n.result?.summary || undefined,
        completion_status: n.result?.completion_status ?? undefined,
        data_gaps: n.result?.data_gaps ?? [],
        gap_rework_count: n.gap_rework_count ?? 0,
        ...(n.incomplete_reason ? { incomplete_reason: n.incomplete_reason } : {}),
        ...(n.incomplete_code ? { incomplete_code: n.incomplete_code } : {}),
        ...(n.skip_reason ? { skip_reason: n.skip_reason } : {}),
        ...(n.blocked_by?.length ? { blocked_by: n.blocked_by } : {}),
        ...(n.model_override ? { model_override: n.model_override } : {}),
        ...(n.reassignments?.length ? { reassignments: n.reassignments } : {}),
      }
    })
    const readyNodes = readyNodeIds(state)
    const submittedNodes = nodes.filter(n => n.status === 'submitted').map(n => n.id)
    const nodeCounts = countNodeStatuses(state)
    const incompleteNodes = nodes.filter(n => ['incomplete', 'rejected', 'blocked'].includes(n.status)).map(n => ({
      id: n.id, title: n.title, status: n.status, reason: n.incomplete_reason || n.last_feedback || '',
    }))
    const skippedNodes = nodes.filter(n => n.status === 'skipped').map(n => ({
      id: n.id, title: n.title, reason: n.skip_reason || n.incomplete_reason || '', blocked_by: n.blocked_by ?? [],
    }))
    const dataGaps = this.dataGapsForState(state)
    const capabilities = this.capabilitiesSummary(state)
    const pendingCapabilityActions = capabilities.applications.filter(a => ['pending_user_approval', 'installed_restart_required', 'awaiting_manual_install', 'execution_failed'].includes(a.status)).map(a => {
      if (a.status === 'pending_user_approval') return `向用户展示能力申请 ${a.application_id} 的自动检索结果、推荐、替代候选与风险；用户明确批准或拒绝后调用 zongcai_en_capability_decide（action=approve/reject${a.recommendation ? `，candidate_id 可指定 ${a.recommendation.candidate_id} 或其他候选` : ''}）。`
      if (a.status === 'installed_restart_required') return `申请 ${a.application_id}：请用户重启 DSH 使插件生效并确认，之后调用 zongcai_en_capability_decide action=confirm_installed。`
      if (a.status === 'awaiting_manual_install') return `申请 ${a.application_id}：等待用户完成人工安装/模型接入，完成后调用 zongcai_en_capability_decide action=confirm_installed。`
      return `申请 ${a.application_id} 自动执行失败：向用户说明错误；由用户决定再次 approve 重试、人工处理后 confirm_installed，或 reject。`
    })
    let next = []
    switch (state.status) {
      case 'intake': next = ['zongcai_en_leader stage="triage"（可选：先用 zongcai_en_catalog_search 按任务关键词查看内置免费能力目录；搜索不代表已安装）']; break
      case 'awaiting_capability': next = [
        '任务暂停在能力审批门：必须把 summary.capabilities 中的检索结果、建议、候选理由/风险如实展示给用户。',
        '只有用户明确批准某候选、拒绝，或说已人工完成后，才调用 zongcai_en_capability_decide 记录并执行；不得自行同意或绕过。',
        ...capabilities.unresolved_blocking.map(id => `待用户决定：能力申请 ${id}`),
      ]; break
      case 'awaiting_decision': next = ['把总裁诊断和选项转达给任务提出者；用户明确回复后调用 zongcai_en_decide 记录（或重试弹出人工选择）']; break
      case 'ready_for_direct': next = ['zongcai_en_leader stage="direct"（直接执行并交付；不搭建多节点工作流）']; break
      case 'ready_for_plan': next = ['zongcai_en_leader stage="plan"']; break
      case 'executing': {
        const perCall = submittedNodes.length
          ? submittedNodes.map(id => `zongcai_en_leader stage="review" node_id="${id}"（单步调用）`)
          : readyNodes.map(id => `zongcai_en_expert node_id="${id}"（单步调用；负责专家 ${state.nodes[id].owner}，模型 ${modelLabel(expertForNode(state, state.nodes[id])?.model) ?? '未知'}）`)
        if (submittedNodes.length || readyNodes.length) {
          next = ['zongcai_en_advance（推荐：在当前任务内自动连续评审待评节点、派工就绪节点，并在剩余尝试内自动返工重试；节点未完成/数据缺口超限时会记录原因并继续可执行节点，遇到能力门、暂停、取消或终态即停）', ...perCall]
        } else next = ['没有可立即执行的节点；若存在未完成/跳过节点，主机将自动收敛到裁决阶段并披露缺口']
        if (incompleteNodes.length || skippedNodes.length) {
          next.push(`已记录未完成/跳过节点：${[...incompleteNodes, ...skippedNodes].map(n => `${n.id}（${n.status}）`).join('、')}。不要要求用户必须追加尝试后才能继续；其余就绪节点会继续执行。`)
        }
        for (const id of readyNodes.filter(nodeId => state.nodes[nodeId].last_error)) {
          next.push(`节点 ${id} 上次派工失败：保留同一任务，向用户说明错误；请用户在看板该节点详情点“原地换人 / 换模型”（选团队其他专家或本机可解析的 provider/model），不要新建任务重来。`)
        }
        break
      }
      case 'escalated': next = ['向任务提出者说明阻塞/拒绝原因；只有用户明确同意追加尝试后，调用 zongcai_en_allow_retry，或让用户取消本次结果']; break
      case 'ready_for_adjudication': next = [
        'zongcai_en_leader stage="adjudicate"',
        ...(incompleteNodes.length || skippedNodes.length || dataGaps.length ? ['节点已终态但存在未完成、跳过或数据缺口；裁决/综合必须如实说明原因与影响，不得把未完成写成已通过。'] : []),
      ]; break
      case 'adjudicated': next = ['zongcai_en_leader stage="synthesize"']; break
      case 'delivered': next = ['用 present 交付最终文件，并向用户汇报实际成果、局限和路径', ...(dataGaps.length ? ['最终交付必须包含数据缺口与未完成事项；汇报时如实说明，不夸大结论。'] : [])]; break
      case 'cancelled': next = ['任务已取消，不执行']; break
      case 'paused': next = [`用户已通过实时看板暂停任务（可恢复阶段：${state.paused_from_status ?? '未知'}）。停止调用推进工具，等待用户点击“继续任务”或明确要求恢复；不要重复已完成节点，也不要编造未提交成果。`]; break
      default: next = []
    }
    return {
      mission_id: state.id, title: state.mission.title, status: state.status,
      created_at: state.created_at, updated_at: state.updated_at,
      expert_count: state.team.experts.length,
      leader: { role: state.team.leader.role, model: state.team.leader.model },
      experts: state.team.experts.map(e => ({ id: e.id, role: e.role, model: e.model })),
      charter_confirmed: Boolean(state.charter),
      has_plan: Boolean(state.plan),
      workflow_optimization: state.plan?.optimization ?? null,
      workflow_acquisition: state.workflow_acquisition ?? null,
      nodes, ready_nodes: readyNodes, submitted_nodes: submittedNodes,
      all_nodes_settled: allNodesSettled(state),
      node_status_counts: nodeCounts,
      incomplete_nodes: incompleteNodes,
      skipped_nodes: skippedNodes,
      data_gaps: dataGaps,
      failure_policy: this.failurePolicy(state),
      max_gap_reworks: this.maxGapReworks(state),
      optimization: this.budgetSummary(state),
      concurrency: state.concurrency ?? null,
      evidence_cache: state.evidence_cache ?? { entries: 0, updated_at: null },
      ...(state.status === 'paused' ? { paused_from_status: state.paused_from_status ?? null, pause: state.pause ?? null } : {}),
      next_actions: next,
      pending_capability_actions: pendingCapabilityActions,
      capabilities,
      files: { run_dir: state.run_dir, ...(state.final ? { final: state.final } : {}) },
      ...(state.triage ? {
        triage_verdict: state.triage.verdict,
        workflow_mode: state.triage.workflow_mode ?? null,
        complexity: state.triage.complexity ?? null,
        estimated_nodes: state.triage.estimated_nodes ?? null,
        workflow_rationale: state.triage.workflow_rationale ?? null,
        topology: state.triage.topology ?? null,
        optimization_goal: state.triage.optimization_goal ?? null,
        optimization_algorithms: state.triage.optimization_algorithms ?? [],
        optimization_rationale: state.triage.optimization_rationale ?? null,
      } : {}),
      ...(state.decision ? { user_decision: state.decision.effect } : {}),
      ...(state.last_error ? { last_error: state.last_error } : {}),
    }
  }

  renderBrief(state) {
    const m = state.mission
    const constraints = typeof m.constraints === 'string' ? m.constraints : m.constraints ? JSON.stringify(m.constraints, null, 2) : 'Not specified'
    return [
      `# Mission brief: ${m.title}`, '',
      '## Background', m.background, '',
      '## Objective', m.objective, '',
      '## Deliverables', m.deliverables?.length ? m.deliverables.map(x => `- ${typeof x === 'string' ? x : JSON.stringify(x)}`).join('\n') : '- Not specified. The President proposes recommendations during triage and the mission originator decides.', '',
      '## Acceptance criteria', m.acceptance_criteria?.length ? m.acceptance_criteria.map(x => `- ${x}`).join('\n') : '- Not specified. The President will propose them.', '',
      '## Constraints', constraints, '',
      '## Input materials', m.attachments?.length ? m.attachments.map(x => `- ${typeof x === 'string' ? x : JSON.stringify(x)}`).join('\n') : '- Not provided', '',
    ].join('\n')
  }

  renderPlan(state) {
    return [
      `# President's action plan: ${state.mission.title}`, '',
      `- Restated goal: ${state.plan.restated_goal || 'See the mission charter'}`,
      `- Overall strategy: ${state.plan.strategy}`,
      `- Quality weights: ${JSON.stringify(state.plan.quality_weights)}`, '',
      ...state.plan.nodes.flatMap(n => [
        `## ${n.id} ${n.title}`, '',
        `- Responsible expert: ${n.owner} (${state.team.experts.find(e => e.id === n.owner)?.role})`,
        `- Phase: ${n.phase}`,
        `- Prerequisites: ${n.depends_on.join(', ') || 'None'}`,
        `- Critical prerequisites (skip this node if they are incomplete): ${(n.critical_depends_on ?? []).join(', ') || 'None'}`,
        `- Task: ${n.task}`,
        `- Deliverable: ${n.deliverable}`,
        `- Acceptance criteria:`, ...n.acceptance_criteria.map(c => `  - ${c}`),
        ...(n.technical_guidance ? [`- Technical guidance: ${n.technical_guidance}`] : []),
        ...(n.milestone_checkpoints.length ? [`- Milestones: ${n.milestone_checkpoints.join('; ')}`] : []), '',
      ]),
    ].join('\n')
  }

  renderResult(node) {
    const r = node.result ?? {}
    return [
      `# ${node.id} ${node.title}`, '', `- Executing expert: ${node.owner}`, `- Attempt ${node.attempts}`, '',
      '## Receipt summary', r.summary ?? '', '',
      '## Completion status', r.completion_status || 'completed', '',
      '## Substantive result', r.content || '(The expert mainly submitted file artifacts without a full body.)', '',
      '## Data/evidence gaps', r.data_gaps?.length ? '```json\n' + JSON.stringify(r.data_gaps, null, 2) + '\n```' : '(none declared)', '',
      '## Evidence', r.evidence?.length ? '```json\n' + JSON.stringify(r.evidence, null, 2) + '\n```' : '(none)', '',
      '## Artifacts', r.artifacts?.length ? r.artifacts.map(a => `- ${a.path ?? JSON.stringify(a)}: ${a.description ?? ''}`).join('\n') : '(none)', '',
      '## Limitations', r.limitations?.length ? r.limitations.map(x => `- ${typeof x === 'string' ? x : JSON.stringify(x)}`).join('\n') : '- None declared', '',
      '## Unresolved questions', r.unresolved?.length ? r.unresolved.map(x => `- ${typeof x === 'string' ? x : JSON.stringify(x)}`).join('\n') : '- None declared', '',
      '## Self-check', r.self_check?.length ? r.self_check.map(x => `- ${typeof x === 'string' ? x : JSON.stringify(x)}`).join('\n') : '- None declared', '',
      '## Capability/information requests', r.requests?.length ? r.requests.map(x => `- ${typeof x === 'string' ? x : JSON.stringify(x)}`).join('\n') : '- None', '',
    ].join('\n')
  }

  renderDecisionRecord(state) {
    if (!state.adjudication) return this.renderDirectRecord(state)
    const a = state.adjudication
    return [
      `# Adjudication and synthesis record: ${state.synthesis.title}`, '',
      `- Mission: ${state.mission.title}`,
      `- President model: ${state.team.leader.model.provider} / ${state.team.leader.model.model}`,
      `- Experts: ${state.team.experts.length}`,
      `- Backbone deliverable: ${a.backbone || 'No usable backbone deliverable (all nodes were incomplete or skipped; see below)'}`, '',
      '## Decision-maker summary', state.synthesis.executive_summary || '(see the main deliverable)', '',
      '## Candidate assessments', ...a.candidate_assessments.map(c => `- ${typeof c === 'string' ? c : JSON.stringify(c)}`), '',
      '## Adopted and integrated content', ...(a.adopted.length ? a.adopted.map(x => `- ${typeof x === 'string' ? x : JSON.stringify(x)}`) : ['- None']), '',
      '## Content not adopted and why', ...(a.rejected.length ? a.rejected.map(x => `- ${typeof x === 'string' ? x : JSON.stringify(x)}`) : ['- None']), '',
      '## Disagreements and handling', ...(a.conflicts.length ? a.conflicts.map(x => `- ${typeof x === 'string' ? x : JSON.stringify(x)}`) : ['- No disagreements recorded']), '',
      '## Unresolved risks', ...(state.synthesis.unresolved_risks.length ? state.synthesis.unresolved_risks.map(x => `- ${typeof x === 'string' ? x : JSON.stringify(x)}`) : ['- None declared']), '',
      '## Data gaps and unfinished items', ...(this.gapLines(state).length ? this.gapLines(state) : ['- None']), '',
      '## Acceptance and limitation statement', state.synthesis.quality_statement || '(not completed separately by the President)', '',
      '## Source map', state.synthesis.source_map.length ? '```json\n' + JSON.stringify(state.synthesis.source_map, null, 2) + '\n```' : '(not provided)', '',
      '## Verification performed', state.synthesis.verification.length ? state.synthesis.verification.map(x => `- ${typeof x === 'string' ? x : JSON.stringify(x)}`).join('\n') : '- None declared', '',
      '## Machine-readable adjudication', '```json\n' + JSON.stringify(a, null, 2) + '\n```', '',
      '> This record and the main deliverable were generated by separately bound model roles. Multiple models do not guarantee correctness; important decisions should be checked against primary evidence and by the responsible real-world authority.', '',
    ].join('\n')
  }

  renderDirectRecord(state) {
    const s = state.synthesis ?? {}
    const role = state.team.leader ?? state.team.experts?.[0] ?? {}
    const triage = state.triage ?? {}
    const apps = this.capabilitiesSummary(state).applications
    return [
      `# Execution and verification record: ${s.title ?? state.mission.title}`, '',
      `- Mission: ${state.mission.title}`,
      '- Execution mode: direct (direct execution, without a multi-node workflow)',
      `- Complexity: ${triage.complexity ?? 'not assessed'}; estimated nodes: ${triage.estimated_nodes ?? 1}`,
      `- Workflow-choice rationale: ${triage.workflow_rationale || '(not completed separately)'}`,
      `- Executing role: ${role.role ?? 'not recorded'} (${role.model?.provider ?? '?'} / ${role.model?.model ?? '?'})`, '',
      '## Executive summary', s.executive_summary || '(see the main deliverable)', '',
      '## Acceptance and limitation statement', s.quality_statement || '(not completed separately)', '',
      '## Unresolved risks', ...(s.unresolved_risks?.length ? s.unresolved_risks.map(x => `- ${typeof x === 'string' ? x : JSON.stringify(x)}`) : ['- None declared']), '',
      '## Data gaps and unfinished items', ...(this.gapLines(state).length ? this.gapLines(state) : ['- None']), '',
      '## Artifacts', ...(s.artifacts?.length ? s.artifacts.map(a => `- ${typeof a === 'string' ? a : `${a.path ?? ''}: ${a.description ?? ''}`}`) : ['- No additional file artifacts']), '',
      '## Source map', s.source_map?.length ? '```json\n' + JSON.stringify(s.source_map, null, 2) + '\n```' : '(not provided)', '',
      '## Verification performed', s.verification?.length ? s.verification.map(x => `- ${typeof x === 'string' ? x : JSON.stringify(x)}`).join('\n') : '- None declared', '',
      '## Capability requests', apps.length ? '```json\n' + JSON.stringify(apps.map(a => ({ application_id: a.application_id, status: a.status, need: a.need?.need ?? null, kind: a.need?.kind ?? null, recommendation: a.recommendation?.name ?? a.recommendation?.title ?? null })), null, 2) + '\n```' : '(none)', '',
      '> direct mode only means that no multi-node workflow was built; it does not mean verification was skipped. This record describes the execution path and acceptance statements. Important decisions should still be checked against primary evidence.', '',
    ].join('\n')
  }
}
