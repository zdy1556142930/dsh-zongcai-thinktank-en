/**
 * Live mission control for the local dashboard.
 *
 * This is intentionally a process-local registry: it holds only cancellation
 * handles and an instantaneous activity label. Durable truth remains the
 * mission.json / ledger written by Coordinator. A dashboard GET derives every
 * progress value from that state and never trusts a value supplied by the page.
 */

import { normalizeModel } from './validation.mjs'
import { expertForNode, modelLabel } from './assignment.mjs'
import { USABLE_NODE_STATUSES, countNodeStatuses, readyNodeIds } from './resilience.mjs'
import { randomUUID } from 'node:crypto'

export const TERMINAL_STATUSES = new Set(['delivered', 'cancelled'])
export const PAUSABLE_STATUSES = new Set(['intake', 'ready_for_direct', 'ready_for_plan', 'executing', 'ready_for_adjudication', 'adjudicated', 'awaiting_capability', 'awaiting_decision', 'escalated'])

export class ControlError extends Error {
  constructor(message, code = 'ZONGCAI_EN_CONTROL_ERROR', status = 400) {
    super(message)
    this.name = 'ControlError'
    this.code = code
    this.status = status
  }
}

const iso = () => new Date().toISOString()

/**
 * Build a complete DSH UserMessage for `agent.followup`.
 *
 * followup() accepts a UserMessage, not a bare {content, source} fragment:
 * `role` and the stable per-message `id` are required and are persisted into
 * the session transcript. Missing fields poison every later model request.
 */
export function createFollowupUserMessage(text) {
  return {
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text: String(text ?? '') }],
    source: { kind: 'user' },
  }
}

function nodeLevel(node, nodes, memo = new Map(), visiting = new Set()) {
  if (memo.has(node.id)) return memo.get(node.id)
  if (visiting.has(node.id)) return 0
  visiting.add(node.id)
  let level = 0
  for (const dep of node.depends_on ?? []) {
    const parent = nodes[dep]
    if (parent) level = Math.max(level, nodeLevel(parent, nodes, memo, visiting) + 1)
  }
  visiting.delete(node.id)
  memo.set(node.id, level)
  return level
}

/** A plain-data graph layout consumed by the client. Cycle tolerant; real plans are validated DAGs. */
export function graphLayout(state) {
  const nodes = Object.values(state.nodes ?? {})
  const byId = Object.fromEntries(nodes.map(n => [n.id, n]))
  const memo = new Map()
  const cols = []
  for (const node of nodes) {
    const level = nodeLevel(node, byId, memo)
    ;(cols[level] ??= []).push(node.id)
  }
  const levels = {}
  for (let level = 0; level < cols.length; level++) {
    for (let row = 0; row < (cols[level] ?? []).length; row++) levels[cols[level][row]] = { level, row }
  }
  return {
    columns: Math.max(cols.length, nodes.length ? 1 : 0),
    rows: Math.max(0, ...cols.map(c => c?.length ?? 0)),
    levels,
    edges: nodes.flatMap(n => (n.depends_on ?? []).filter(id => byId[id]).map(id => ({ from: id, to: n.id }))),
  }
}

const PHASE_STEP = {
  intake: 0, awaiting_decision: 0,
  ready_for_direct: 1, ready_for_plan: 1,
  executing: 2, awaiting_capability: 2, escalated: 2,
  ready_for_adjudication: 3, adjudicated: 3,
  delivered: 4, cancelled: 4,
}

export class MissionControl {
  constructor(coordinator) {
    this.coordinator = coordinator
    this.runs = new Map()
    this.bySignal = new WeakMap()
    this.workspaces = new Map()
  }

  rememberWorkspace(sessionId, workspace) {
    if (sessionId && workspace) this.workspaces.set(sessionId, workspace)
  }

  workspaceFor(sessionId) {
    const remembered = this.workspaces.get(sessionId)
    if (remembered) return remembered
    const agents = this.coordinator.ctx.get?.('agents')
    const agent = agents?.get?.(sessionId)
    if (!agent) return undefined
    try {
      const ws = this.coordinator.ctx.workingDirectory.get(agent.session ?? agent)
      if (ws) this.rememberWorkspace(sessionId, ws)
      return ws
    } catch { return undefined }
  }

  begin(args, exec, label, kind, workspace) {
    const missionId = args?.mission_id
    if (!missionId || !exec?.agent?.id) return null
    const previous = this.runs.get(missionId)
    if (previous) throw new ControlError('该任务已有工具调用正在执行；请等待完成或使用实时打断。', 'ZONGCAI_EN_ALREADY_RUNNING', 409)
    const controller = new AbortController()
    const parentSignal = exec.signal
    const run = {
      missionId, sessionId: exec.agent.id, workspace, label, kind, nodeId: args?.node_id ?? null,
      controller, signal: controller.signal, startedAt: iso(), role: null,
      roles: new Map(),
      userInterrupted: false, pauseRequested: false, pauseRequestedAt: null,
      userCancelled: false, abortedNode: null, externalAborted: false,
      interruptRequestedAt: null, interruptTargetNodeId: args?.node_id ?? null,
    }
    const onAbort = () => {
      if (!run.userInterrupted && !run.userCancelled && !run.abortedNode) run.externalAborted = true
      if (!controller.signal.aborted) controller.abort(parentSignal?.reason ?? new Error('任务被外部取消信号中止'))
    }
    if (parentSignal?.aborted) onAbort()
    else parentSignal?.addEventListener('abort', onAbort, { once: true })
    run.unlink = () => parentSignal?.removeEventListener?.('abort', onAbort)
    this.runs.set(missionId, run)
    this.bySignal.set(controller.signal, run)
    return run
  }

  end(run) {
    if (!run) return
    run.unlink?.()
    this.bySignal.delete(run.signal)
    if (this.runs.get(run.missionId) === run) this.runs.delete(run.missionId)
  }

  runForSignal(signal) { return signal ? this.bySignal.get(signal) : undefined }
  runFor(missionId) { return this.runs.get(missionId) }

  setRole(run, role) {
    if (!run) return
    const current = { ...role, startedAt: iso() }
    if (!(run.roles instanceof Map)) run.roles = new Map()
    const key = role?.label ?? role?.roleId ?? role?.role ?? 'role'
    run.roles.delete(key)
    run.roles.set(key, current)
    run.role = current
  }

  clearRole(run, label) {
    if (!run) return
    if (run.roles instanceof Map && label !== undefined) {
      run.roles.delete(label)
      const remaining = [...run.roles.values()]
      run.role = remaining.at(-1) ?? null
      if (run.role) run.lastRole = run.role
      return
    }
    if (run.roles instanceof Map) run.roles.clear()
    run.lastRole = run.role
    run.role = null
  }

  /**
   * Signal an active run. "interrupt" and "abort_node" stop the current role
   * immediately; "cancel" terminates the mission; "pause" only sets a safe
   * boundary request and deliberately does NOT abort the current role.
   */
  interrupt(missionId, mode = 'interrupt', nodeId = null) {
    const run = this.runs.get(missionId)
    if (!run) return false
    if (mode === 'pause') {
      if (!run.pauseRequested) run.pauseRequestedAt = iso()
      run.pauseRequested = true
      return true
    }
    if (mode === 'cancel') run.userCancelled = true
    else if (mode === 'abort_node') run.abortedNode = { nodeId, at: iso() }
    else { run.userInterrupted = true; run.interruptTargetNodeId = nodeId ?? run.nodeId ?? null }
    if (!run.interruptRequestedAt) run.interruptRequestedAt = iso()
    if (!run.controller.signal.aborted) run.controller.abort(new Error(mode === 'cancel' ? '用户在看板中止整个任务' : mode === 'abort_node' ? `用户在看板中止节点 ${nodeId}` : '用户在看板实时打断并准备调整'))
    return true
  }

  activeSummary(missionId) {
    const run = this.runs.get(missionId)
    if (!run) return null
    return {
      label: run.label, kind: run.kind, started_at: run.startedAt,
      interrupt_requested_at: run.interruptRequestedAt, node_id: run.nodeId,
      interrupting: Boolean(run.userInterrupted || run.userCancelled || run.abortedNode),
      pause_pending: Boolean(run.pauseRequested && !run.interruptRequestedAt),
      pause_requested_at: run.pauseRequestedAt, abort_node: run.abortedNode?.nodeId ?? null,
      requested_action: run.userCancelled ? 'cancel' : run.abortedNode ? 'abort_node' : run.userInterrupted ? 'interrupt' : run.pauseRequested ? 'pause' : null,
      role: run.role ? { id: run.role.roleId ?? null, role: run.role.role ?? null, label: run.role.label ?? null, model: run.role.model ?? null, started_at: run.role.startedAt } : null,
      roles: run.roles instanceof Map ? [...run.roles.values()].map(r => ({ id: r.roleId ?? null, role: r.role ?? null, label: r.label ?? null, model: r.model ?? null, started_at: r.startedAt })) : [],
    }
  }

  /** Serialisable, read-only progress snapshot for one mission that belongs to sessionId. */
  snapshot(state, sessionId) {
    if (!state || state.controller_agent_id !== sessionId) return null
    const active = this.activeSummary(state.id)
    const graph = graphLayout(state)
    const rawNodes = Object.values(state.nodes ?? {})
    const nodes = rawNodes.map(n => {
      const expert = expertForNode(state, n)
      const at = graph.levels[n.id] ?? { level: 0, row: 0 }
      return {
        id: n.id, title: n.title, owner: n.owner, owner_role: expert?.role ?? n.owner,
        owner_model: modelLabel(expert?.model),
        status: n.status, attempts: n.attempts ?? 0, max_attempts: n.max_attempts ?? 0,
        depends_on: n.depends_on ?? [], critical_depends_on: n.critical_depends_on ?? [], phase: n.phase ?? null,
        score: n.last_review?.score ?? null, feedback: n.last_review?.feedback ?? null,
        summary: n.result?.summary ?? null, error: n.last_error?.message ?? null,
        completion_status: n.result?.completion_status ?? null,
        data_gaps: n.result?.data_gaps ?? [],
        gap_rework_count: n.gap_rework_count ?? 0,
        incomplete_reason: n.incomplete_reason ?? null,
        incomplete_code: n.incomplete_code ?? null,
        skip_reason: n.skip_reason ?? null,
        blocked_by: n.blocked_by ?? [],
        adjustments: n.user_adjustments ?? [], aborted_from_status: n.aborted_from_status ?? null,
        model_override: n.model_override ?? null, reassignments: n.reassignments ?? [],
        task: n.task, deliverable: n.deliverable, acceptance_criteria: n.acceptance_criteria ?? [], technical_guidance: n.technical_guidance ?? '',
        level: at.level, row: at.row,
      }
    })
    const counts = countNodeStatuses(state)
    const total = nodes.length
    const completed = counts.passed + counts.passed_with_gaps
    const percent = total ? Math.round((completed / total) * 100) : 0
    const pausedFrom = state.status === 'paused' ? state.paused_from_status : null
    const baseStatus = pausedFrom ?? state.status
    const step = PHASE_STEP[baseStatus] ?? 0
    let phase = baseStatus
    if (state.status === 'paused') phase = 'paused'
    else if (active?.role) phase = 'role_running'
    else if (state.status === 'executing') {
      if (counts.submitted) phase = 'review_ready'
      else if (readyNodeIds(state).length) phase = 'execution_ready'
    }
    const paused = state.status === 'paused'
    const terminal = TERMINAL_STATUSES.has(state.status)
    const canPause = Boolean(active && !active.interrupting && !active.pause_pending) || (!active && PAUSABLE_STATUSES.has(state.status))
    const abortedNodes = nodes.filter(n => n.status === 'aborted').map(n => n.id)
    const canResume = paused && !active && abortedNodes.length === 0
    const canCancel = !terminal && (!active || !active.interrupting)
    const canReassign = !active && !terminal && (['executing', 'escalated'].includes(state.status) || (paused && ['executing', 'escalated'].includes(pausedFrom)))
    const canReassignNodes = canReassign
      ? nodes.filter(n => ['pending', 'needs_rework'].includes(n.status) && n.attempts < n.max_attempts).map(n => n.id)
      : []
    return {
      mission_id: state.id, title: state.mission?.title ?? state.id,
      concurrency: state.concurrency ?? null,
      status: state.status, paused_from_status: pausedFrom, pause: state.pause ?? null,
      created_at: state.created_at, updated_at: state.updated_at,
      phase, phase_step: paused && baseStatus === 'cancelled' ? 4 : step, terminal,
      progress: { total, completed, percent, counts, indeterminate: total === 0 && !terminal },
      active, aborted_nodes: abortedNodes,
      leader: { role: state.team?.leader?.role ?? 'Leader', model: state.team?.leader?.model ? `${state.team.leader.model.provider} / ${state.team.leader.model.model}` : null },
      experts: (state.team?.experts ?? []).map(e => ({ id: e.id, role: e.role, model: modelLabel(e.model), route: e.model })),
      nodes, graph: { columns: graph.columns, rows: graph.rows, edges: graph.edges },
      capabilities: {
        total: state.capabilities?.applications?.length ?? 0,
        pending: (state.capabilities?.applications ?? []).filter(a => a.status === 'pending_user_approval').length,
      },
      last_error: state.last_error ?? null,
      final: state.final ? { title: state.final.title, deliverable_path: state.final.deliverable_path, decision_record_path: state.final.decision_record_path } : null,
      control: {
        active: Boolean(active), interrupting: Boolean(active?.interrupting), pause_pending: Boolean(active?.pause_pending),
        can_pause: canPause, can_interrupt: Boolean(active && !active.interrupting && !active.pause_pending), can_resume: canResume,
        can_cancel: canCancel, can_adjust: paused && !active && nodes.some(n => ['pending', 'needs_rework', 'submitted', 'aborted', 'blocked', 'rejected'].includes(n.status)),
        can_reassign_nodes: canReassignNodes,
        can_abort_nodes: nodes.filter(n => ['pending', 'needs_rework', 'submitted', 'blocked', 'rejected'].includes(n.status)).map(n => n.id),
      },
      generated_at: iso(),
    }
  }

  async listStates(sessionId) {
    const workspace = this.workspaceFor(sessionId)
    if (!workspace) return []
    const states = typeof this.coordinator.store.listForSession === 'function'
      ? await this.coordinator.store.listForSession(workspace, sessionId)
      : (await this.coordinator.store.list(workspace)).filter(s => s.controller_agent_id === sessionId)
    return states.filter(s => s.controller_agent_id === sessionId)
  }

  async loadOwned(sessionId, missionId) {
    const workspace = this.workspaceFor(sessionId)
    if (!workspace) throw new ControlError('当前会话没有可用的工作区。', 'ZONGCAI_EN_NO_WORKSPACE', 404)
    let state
    try { state = await this.coordinator.store.load(workspace, missionId) } catch (error) { throw new ControlError(error.message, 'ZONGCAI_EN_MISSION_NOT_FOUND', 404) }
    if (state.controller_agent_id !== sessionId) throw new ControlError('该任务不属于当前会话，不能从看板读取或控制。', 'ZONGCAI_EN_NOT_OWNER', 403)
    return { workspace, state }
  }

  async dashboard(sessionId, missionId) {
    if (typeof sessionId !== 'string' || !/^[A-Za-z0-9._:-]{1,180}$/.test(sessionId)) throw new ControlError('sessionId 缺失或格式不合法。', 'ZONGCAI_EN_BAD_SESSION', 400)
    const states = await this.listStates(sessionId)
    if (!states.length) return { ok: true, session_id: sessionId, missions: [] }
    const sorted = states.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))
    const selected = missionId ? sorted.filter(s => s.id === missionId) : [sorted[0]]
    return { ok: true, session_id: sessionId, missions: selected.map(s => this.snapshot(s, sessionId)).filter(Boolean) }
  }

  async pause(sessionId, missionId) {
    const { workspace, state } = await this.loadOwned(sessionId, missionId)
    if (TERMINAL_STATUSES.has(state.status)) throw new ControlError('任务已交付或已取消，不能再暂停。', 'ZONGCAI_EN_TERMINAL', 409)
    if (state.status === 'paused') return { ok: true, accepted: true, already_paused: true, state: this.snapshot(state, sessionId) }
    if (!PAUSABLE_STATUSES.has(state.status)) throw new ControlError(`当前状态 ${state.status} 不能暂停。`, 'ZONGCAI_EN_NOT_PAUSABLE', 409)
    const run = this.runs.get(missionId)
    if (run) {
      this.interrupt(missionId, 'pause')
      return { ok: true, accepted: true, interrupting: false, pause_pending: true, message: '已请求安全暂停：不会杀死当前角色调用，当前步骤完成并保存后才进入暂停，下一节点不会启动。若需立即停止当前调用请使用“打断”。', state: this.snapshot(state, sessionId) }
    }
    // No role call is active: this already is a safe boundary.
    const at = iso()
    state.paused_from_status = state.status
    state.status = 'paused'
    state.pause = { at, reason: 'user_pause', mode: 'safe_boundary', label: '看板安全暂停', role: null, model: null, interrupted: false }
    await this.coordinator.store.writeJson(workspace, state.id, 'pause.json', state.pause)
    await this.coordinator.event(workspace, state, 'mission/paused', { ...state.pause, from: state.paused_from_status })
    await this.coordinator.save(workspace, state)
    return { ok: true, accepted: true, interrupting: false, pause_pending: false, state: this.snapshot(state, sessionId) }
  }

  /** Immediately stop the active role so the user can revise instructions before continuing. */
  async interruptNow(sessionId, missionId, nodeId = null) {
    const { state } = await this.loadOwned(sessionId, missionId)
    if (TERMINAL_STATUSES.has(state.status)) throw new ControlError('任务已终止或交付，不能再打断。', 'ZONGCAI_EN_TERMINAL', 409)
    const run = this.runs.get(missionId)
    if (!run) throw new ControlError('当前没有正在运行的角色调用；可先“暂停”后修改，或直接修改可编辑节点。', 'ZONGCAI_EN_NOT_RUNNING', 409)
    if (nodeId && run.nodeId !== nodeId) throw new ControlError(`当前运行的是 ${run.nodeId ? '节点 ' + run.nodeId : '总裁阶段'}，不能对节点 ${nodeId} 执行实时打断。`, 'ZONGCAI_EN_NODE_NOT_ACTIVE', 409)
    this.interrupt(missionId, 'interrupt', nodeId)
    return { ok: true, accepted: true, interrupting: true, message: '已实时打断当前角色调用；资源释放后停在 paused，已提交成果保留。可调整节点任务/提示词后继续。', state: this.snapshot(state, sessionId) }
  }

  /** Abandon one node (not the whole mission). It stays aborted until adjusted and re-enabled. */
  async abortNode(sessionId, missionId, nodeId) {
    const { workspace, state } = await this.loadOwned(sessionId, missionId)
    if (TERMINAL_STATUSES.has(state.status)) throw new ControlError('任务已终止或交付，不能中止节点。', 'ZONGCAI_EN_TERMINAL', 409)
    if (typeof nodeId !== 'string' || !nodeId) throw new ControlError('中止节点需要 nodeId。', 'ZONGCAI_EN_BAD_NODE', 400)
    const node = state.nodes?.[nodeId]
    if (!node) throw new ControlError(`不存在节点 ${nodeId}。`, 'ZONGCAI_EN_NODE_NOT_FOUND', 404)
    const run = this.runs.get(missionId)
    if (run) {
      if (run.nodeId !== nodeId) throw new ControlError(`当前运行的是 ${run.nodeId ? '节点 ' + run.nodeId : '总裁阶段'}，不能中止另一个节点。`, 'ZONGCAI_EN_NODE_NOT_ACTIVE', 409)
      this.interrupt(missionId, 'abort_node', nodeId)
      return { ok: true, accepted: true, interrupting: true, message: `已向正在执行的节点 ${nodeId} 发出立即中止信号；资源释放后该节点标记为 aborted，整个任务停在 paused，等待调整后重新启用或终止。`, state: this.snapshot(state, sessionId) }
    }
    if (!['pending', 'needs_rework', 'submitted', 'blocked', 'rejected'].includes(node.status)) throw new ControlError(`节点 ${nodeId} 当前状态 ${node.status} 不能中止；已通过的结果不会被撤销。`, 'ZONGCAI_EN_NODE_NOT_ABORTABLE', 409)
    if (state.status === 'paused') throw new ControlError('任务已暂停；请先在节点详情调整并重新启用，或终止任务。', 'ZONGCAI_EN_ALREADY_PAUSED', 409)
    const at = iso()
    const previous = node.status
    node.aborted_from_status = previous
    node.status = 'aborted'
    state.paused_from_status = state.status
    state.status = 'paused'
    state.pause = { at, reason: 'node_aborted', mode: 'boundary', label: `节点 ${nodeId} 已中止`, node_id: nodeId, previous_node_status: previous, interrupted: false }
    await this.coordinator.store.writeJson(workspace, state.id, 'pause.json', state.pause)
    await this.coordinator.event(workspace, state, 'node/aborted', { node: nodeId, from: previous, mode: 'boundary' })
    await this.coordinator.event(workspace, state, 'mission/paused', { ...state.pause, from: state.paused_from_status })
    await this.coordinator.save(workspace, state)
    return { ok: true, accepted: true, interrupting: false, state: this.snapshot(state, sessionId) }
  }

  /**
   * Adjust one node while paused. Task/prompt edits are additive audited versions;
   * the original plan stays visible in history. Submitted work becomes needs_rework,
   * because its old result cannot be judged against changed criteria.
   */
  async adjustNode(sessionId, missionId, nodeId, patch = {}) {
    const { workspace, state } = await this.loadOwned(sessionId, missionId)
    if (state.status !== 'paused') throw new ControlError('只能在任务暂停时修改任务内容或提示词；运行中请先打断或安全暂停。', 'ZONGCAI_EN_NOT_PAUSED', 409)
    if (this.runs.has(missionId)) throw new ControlError('正在等待当前角色释放，请稍后再修改。', 'ZONGCAI_EN_STILL_STOPPING', 409)
    const node = state.nodes?.[nodeId]
    if (!node) throw new ControlError(`不存在节点 ${nodeId}。`, 'ZONGCAI_EN_NODE_NOT_FOUND', 404)
    if (USABLE_NODE_STATUSES.has(node.status)) throw new ControlError(`节点 ${nodeId} 已评审通过（含带缺口通过）；为保留可追溯成果，不接受修改已通过节点。可调整未通过的后续节点。`, 'ZONGCAI_EN_NODE_LOCKED', 409)
    const clean = {}
    const textField = (key, max) => {
      if (patch[key] === undefined) return
      if (typeof patch[key] !== 'string' || !patch[key].trim()) throw new ControlError(`${key} 必须是非空字符串。`, 'ZONGCAI_EN_BAD_ADJUSTMENT', 400)
      if (patch[key].length > max) throw new ControlError(`${key} 超过 ${max} 字符上限。`, 'ZONGCAI_EN_BAD_ADJUSTMENT', 400)
      clean[key] = patch[key].trim()
    }
    textField('task', 4000); textField('deliverable', 500); textField('technical_guidance', 6000); textField('instruction', 4000)
    if (patch.acceptance_criteria !== undefined) {
      if (!Array.isArray(patch.acceptance_criteria) || patch.acceptance_criteria.length < 1 || patch.acceptance_criteria.length > 20 || patch.acceptance_criteria.some(x => typeof x !== 'string' || !x.trim() || x.length > 1000)) throw new ControlError('acceptance_criteria 必须是 1–20 条非空字符串（每条不超过 1000 字符）。', 'ZONGCAI_EN_BAD_ADJUSTMENT', 400)
      clean.acceptance_criteria = patch.acceptance_criteria.map(x => x.trim())
    }
    if (!Object.keys(clean).length) throw new ControlError('没有提供任何修改。可填写补充指令、任务内容、交付物、验收标准或技术提示。', 'ZONGCAI_EN_EMPTY_ADJUSTMENT', 400)
    const record = { at: iso(), version: (node.user_adjustments?.length ?? 0) + 1, source: 'user_dashboard', ...clean }
    ;(node.user_adjustments ??= []).push(record)
    if (clean.instruction) node.user_instruction = clean.instruction
    if (clean.task) node.task = clean.task
    if (clean.deliverable) node.deliverable = clean.deliverable
    if (clean.technical_guidance) node.technical_guidance = clean.technical_guidance
    if (clean.acceptance_criteria) node.acceptance_criteria = clean.acceptance_criteria
    let reopened = false
    if (node.status === 'submitted') { node.status = 'needs_rework'; reopened = true }
    if (node.status === 'aborted') {
      const back = node.aborted_from_status
      node.status = ['pending', 'needs_rework'].includes(back) ? back : 'needs_rework'
      reopened = true
    }
    let resumePending = false
    if (state.status === 'paused' && state.paused_from_status === 'escalated' && node.status === 'needs_rework') {
      // A user edit is an explicit decision to retry this previously blocked node.
      const extra = node.attempts >= node.max_attempts ? 1 : 0
      if (extra) node.max_attempts = node.attempts + extra
      state.paused_from_status = 'executing'
      resumePending = true
    }
    state.last_error = null
    await this.coordinator.store.writeJson(workspace, state.id, `nodes/${nodeId}/adjustments.json`, node.user_adjustments)
    await this.coordinator.event(workspace, state, 'node/adjusted', { node: nodeId, version: record.version, fields: Object.keys(clean), reopened, ...(resumePending ? { retry_authorized_by_edit: true } : {}) })
    await this.coordinator.save(workspace, state)
    const abortedLeft = Object.values(state.nodes ?? {}).filter(n => n.status === 'aborted').map(n => n.id)
    if (abortedLeft.length === 0 && state.status === 'paused' && state.pause?.reason === 'node_aborted') state.pause = { ...state.pause, waiting_for_nodes: [] }
    else if (state.status === 'paused' && abortedLeft.length) state.pause = { ...state.pause, waiting_for_nodes: abortedLeft }
    await this.coordinator.save(workspace, state)
    return { ok: true, accepted: true, adjusted: true, reopened, node: this.snapshot(state, sessionId).nodes.find(n => n.id === nodeId), aborted_nodes: abortedLeft, can_resume: abortedLeft.length === 0, resume_pending: resumePending }
  }

  /**
   * Change who executes one not-yet-passed node (and optionally a node-local
   * model route), keeping the mission, plan, attempts, passed nodes and ledger.
   * The target model is resolved before saving; an unreachable route leaves the
   * assignment untouched. A running role call must finish first.
   */
  async reassignNode(sessionId, missionId, nodeId, assignment = {}) {
    const { workspace, state } = await this.loadOwned(sessionId, missionId)
    if (TERMINAL_STATUSES.has(state.status)) throw new ControlError('任务已终止或交付，不能再改派节点。', 'ZONGCAI_EN_TERMINAL', 409)
    if (this.runs.has(missionId)) throw new ControlError('当前有角色正在执行；请等待完成或先打断，再改派节点。', 'ZONGCAI_EN_STILL_RUNNING', 409)
    if (!['executing', 'escalated', 'paused'].includes(state.status)) throw new ControlError(`当前状态 ${state.status} 不能改派节点。`, 'ZONGCAI_EN_NOT_REASSIGNABLE', 409)
    if (!assignment || typeof assignment !== 'object' || Array.isArray(assignment)) throw new ControlError('assignment 必须是对象。', 'ZONGCAI_EN_BAD_ASSIGNMENT', 400)
    const extraKeys = Object.keys(assignment).filter(key => !['owner', 'model'].includes(key))
    if (extraKeys.length) throw new ControlError(`assignment 含不支持的字段：${extraKeys.join(', ')}。`, 'ZONGCAI_EN_BAD_ASSIGNMENT', 400)
    const node = state.nodes?.[nodeId]
    if (!node) throw new ControlError(`不存在节点 ${nodeId}。`, 'ZONGCAI_EN_NODE_NOT_FOUND', 404)
    if (!['pending', 'needs_rework'].includes(node.status)) throw new ControlError(`节点 ${nodeId} 当前状态为 ${node.status}；只有尚未派工的待执行/需返工节点可以改派，已提交或已通过成果不会被替换。`, 'ZONGCAI_EN_NODE_NOT_REASSIGNABLE', 409)
    if ((node.attempts ?? 0) >= (node.max_attempts ?? 0)) throw new ControlError(`节点 ${nodeId} 已达到尝试上限；请先用追加尝试授权，或新建任务。`, 'ZONGCAI_EN_RETRY_LIMIT', 409)
    if (assignment.owner !== undefined && (typeof assignment.owner !== 'string' || !assignment.owner.trim())) throw new ControlError('owner 必须是非空专家 id。', 'ZONGCAI_EN_BAD_ASSIGNMENT', 400)
    const targetOwner = assignment.owner?.trim() || node.owner
    const nextExpert = state.team.experts.find(role => role.id === targetOwner)
    if (!nextExpert) throw new ControlError(`专家 ${targetOwner} 不在当前任务名册中；只能从现有团队成员里原地换人。`, 'ZONGCAI_EN_UNKNOWN_EXPERT', 400)
    const previousExpert = expertForNode(state, node)
    const previousOwner = node.owner
    const previousOverride = node.model_override ?? null
    const previousModel = modelLabel(previousExpert?.model)

    let nextOverride
    if (assignment.model === null) nextOverride = undefined
    else if (assignment.model === undefined) nextOverride = targetOwner === previousOwner ? previousOverride : undefined
    else {
      try { nextOverride = normalizeModel(assignment.model, 'assignment') }
      catch (error) { throw new ControlError(error?.message ?? String(error), 'ZONGCAI_EN_BAD_MODEL_ROUTE', 400) }
    }
    const effectiveModel = nextOverride ?? nextExpert.model
    try { await this.coordinator.assertNodeModelRoute(effectiveModel, nodeId) }
    catch (error) { throw new ControlError(error?.message ?? String(error), error?.code ?? 'ZONGCAI_EN_MODEL_ROUTE_UNAVAILABLE', 409) }
    const nextModel = modelLabel(effectiveModel)
    if (targetOwner === previousOwner && nextModel === previousModel && JSON.stringify(nextOverride ?? null) === JSON.stringify(previousOverride)) {
      throw new ControlError('负责人和模型路由均未变化；请选择其他专家或填写不同的 provider/model。', 'ZONGCAI_EN_NO_ASSIGNMENT_CHANGE', 400)
    }

    const at = iso()
    const record = {
      at, version: (node.reassignments?.length ?? 0) + 1, source: 'user_dashboard',
      previous_owner: previousOwner, previous_owner_role: previousExpert?.role ?? previousOwner, previous_model: previousModel,
      owner: targetOwner, owner_role: nextExpert.role, model: nextModel,
      previous_model_override: previousOverride, model_override: nextOverride ?? null,
      status_preserved: node.status, attempts_preserved: node.attempts ?? 0,
    }
    ;(node.reassignments ??= []).push(record)
    node.owner = targetOwner
    if (nextOverride) node.model_override = nextOverride
    else delete node.model_override
    node.last_error = null
    if (state.last_error?.stage === 'expert' && state.last_error?.node === nodeId) state.last_error = null
    await this.coordinator.store.writeJson(workspace, state.id, `nodes/${nodeId}/reassignments.json`, node.reassignments)
    await this.coordinator.event(workspace, state, 'node/reassigned', {
      node: nodeId, owner: targetOwner, model: nextModel,
      previous_owner: previousOwner, previous_model: previousModel,
      model_override: nextOverride ?? null, status: node.status, attempts: node.attempts ?? 0,
    })
    await this.coordinator.save(workspace, state)

    let prompted = false
    if (state.status !== 'paused') {
      try {
        const agent = this.coordinator.ctx.get?.('agents')?.get?.(sessionId)
        if (agent?.followup) {
          const routeNote = nextOverride ? `节点级模型路由 ${nextModel}` : `使用该专家名册中的模型 ${nextModel}`
          agent.followup(createFollowupUserMessage(`【总裁智囊团看板】用户已将节点 ${nodeId}「${node.title}」原地改派给 ${nextExpert.role}（${targetOwner}，${routeNote}），原负责人为 ${previousOwner}（${previousModel ?? '未知模型'}）。任务编号 ${state.id}、已通过成果、其他节点和账本保持不变。请先调用 zongcai_en_status 读取真实状态，再按 next_actions 在当前任务内重新派工节点 ${nodeId}；不要重建任务、不要重复已完成节点，也不要擅自改派其他节点。`))
          prompted = true
        }
      } catch { /* State is durable; waking the moderator is best effort. */ }
    }
    return {
      ok: true, accepted: true, reassigned: true, agent_prompted: prompted, reassignment: record,
      node: this.snapshot(state, sessionId).nodes.find(n => n.id === nodeId), state: this.snapshot(state, sessionId),
    }
  }

  async resume(sessionId, missionId) {
    const { workspace, state } = await this.loadOwned(sessionId, missionId)
    if (state.status !== 'paused') throw new ControlError('只有暂停状态的任务可以继续。', 'ZONGCAI_EN_NOT_PAUSED', 409)
    if (this.runs.has(missionId)) throw new ControlError('正在等待上一次角色释放，请稍后再继续。', 'ZONGCAI_EN_STILL_STOPPING', 409)
    const aborted = Object.values(state.nodes ?? {}).filter(n => n.status === 'aborted').map(n => n.id)
    if (aborted.length) throw new ControlError(`节点 ${aborted.join('、')} 已中止。请先在节点详情调整并重新启用，或中止整个任务。`, 'ZONGCAI_EN_ABORTED_NODES', 409)
    const from = state.paused_from_status
    if (!PAUSABLE_STATUSES.has(from)) throw new ControlError('暂停前的阶段无法自动恢复，请终止并重新发起。', 'ZONGCAI_EN_BAD_RESUME', 409)
    state.status = from
    delete state.paused_from_status
    delete state.pause
    await this.coordinator.store.writeJson(workspace, state.id, 'pause.json', null)
    await this.coordinator.event(workspace, state, 'mission/resumed', { to: from })
    await this.coordinator.save(workspace, state)
    let prompted = false
    try {
      const agent = this.coordinator.ctx.get?.('agents')?.get?.(sessionId)
      if (agent?.followup) {
        agent.followup(createFollowupUserMessage(`【总裁智囊团看板】用户已点击“继续任务”。请先调用 zongcai_en_status 读取任务 ${state.id} 的真实状态，并严格按 next_actions 从被打断处继续；不要重复已完成节点，不要编造未完成的工作。${Object.values(state.nodes ?? {}).some(n => n.user_adjustments?.length) ? '本次继续前请核对 summary.nodes 中的用户调整；专家派工时系统会自动把最新任务、验收标准与用户补充指令加入提示词。' : ''}`))
        prompted = true
      }
    } catch { /* Resume state is durable; waking the moderator is best effort. */ }
    return { ok: true, accepted: true, resumed: true, agent_prompted: prompted, state: this.snapshot(state, sessionId) }
  }

  async cancel(sessionId, missionId) {
    const { workspace, state } = await this.loadOwned(sessionId, missionId)
    if (TERMINAL_STATUSES.has(state.status)) return { ok: true, accepted: true, already_terminal: true, state: this.snapshot(state, sessionId) }
    if (this.interrupt(missionId, 'cancel')) {
      return { ok: true, accepted: true, interrupting: true, message: '已向正在运行的角色发送实时终止信号；完成资源释放后任务永久关闭。', state: this.snapshot(state, sessionId) }
    }
    await this.markCancelled(workspace, state, 'boundary')
    return { ok: true, accepted: true, interrupting: false, state: this.snapshot(state, sessionId) }
  }

  async markCancelled(workspace, state, mode) {
    state.status = 'cancelled'
    state.cancel = { at: iso(), reason: 'user_cancel', mode }
    delete state.paused_from_status
    delete state.pause
    await this.coordinator.event(workspace, state, 'mission/cancelled', state.cancel)
    await this.coordinator.save(workspace, state)
  }
}
