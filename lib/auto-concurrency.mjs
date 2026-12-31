/**
 * Task-content + hardware-aware initial concurrency and provider-scoped AIMD.
 *
 * Hardware and task features only choose the starting window and the guard
 * ceiling. Runtime 429/latency feedback moves the global and per-provider
 * windows additively/multiplicatively. User dashboard model overrides still
 * have priority over model-cascade routing.
 */
import os from 'node:os'
import { AdaptiveLimiter, restoreLimiter } from './rate-control.mjs'

const GB = 1024 ** 3
const clampInt = (v, fallback, min, max) => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.trunc(n))) : fallback
}

export class HardwareSampler {
  constructor(options = {}) {
    this.cpus = options.cpus ?? (() => os.cpus())
    this.freemem = options.freemem ?? (() => os.freemem())
    this.totalmem = options.totalmem ?? (() => os.totalmem())
    this.availableParallelism = options.availableParallelism
      ?? (() => (typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length))
    this.now = options.now ?? (() => Date.now())
    this.minSampleIntervalMs = clampInt(options.minSampleIntervalMs, 1000, 0, 60_000)
    this.previous = null
  }

  sample() {
    const now = this.now()
    const logical = Math.max(1, Number(this.availableParallelism()) || 1)
    const totalMem = Number(this.totalmem()) || 0
    const freeMem = Number(this.freemem()) || 0
    let idle = 0, total = 0
    for (const cpu of this.cpus() ?? []) {
      for (const value of Object.values(cpu?.times ?? {})) if (Number.isFinite(value)) total += value
      idle += Number(cpu?.times?.idle) || 0
    }
    let cpuPercent = null
    if (this.previous && now - this.previous.at >= this.minSampleIntervalMs) {
      const dTotal = total - this.previous.total
      const dIdle = idle - this.previous.idle
      if (dTotal > 0) cpuPercent = Math.max(0, Math.min(100, Math.round((1 - dIdle / dTotal) * 100)))
      this.previous = { at: now, idle, total }
    } else if (!this.previous) {
      this.previous = { at: now, idle, total }
    }
    return {
      logical_cpus: logical,
      cpu_percent: cpuPercent,
      free_mem_bytes: freeMem,
      total_mem_bytes: totalMem,
      free_mem_ratio: totalMem > 0 ? Math.max(0, Math.min(1, freeMem / totalMem)) : 1,
      sampled_at: new Date(now).toISOString(),
    }
  }
}

/** Infer the dominant work profile from mission, plan and node text. */
export function profileTask(state) {
  const mission = state?.mission ?? {}
  const nodes = Object.values(state?.nodes ?? {})
  const text = [
    mission.title, mission.background, mission.objective, mission.constraints,
    ...(Array.isArray(mission.deliverables) ? mission.deliverables : []),
    ...(Array.isArray(mission.acceptance_criteria) ? mission.acceptance_criteria : []),
    state?.plan?.strategy,
    ...nodes.flatMap(n => [n.title, n.task, n.deliverable, n.technical_guidance,
      ...(Array.isArray(n.acceptance_criteria) ? n.acceptance_criteria : [])]),
  ].filter(Boolean).join(' ').slice(0, 30_000)
  const has = re => re.test(text)
  const heavy = has(/OCR|CAE|CFD|有限元|仿真计算|数值计算|python|运行代码|编译|测试|PDF\s*转换|批量处理|图像处理|视频剪辑|音频处理|渲染|office|excel|powerpoint|pptx|docx|xlsx|文档生成|表格生成|演示稿|排版/i)
  const research = has(/调研|研究|检索|搜索|文献|论文|市场|竞品|调查|资料|web_search|research|survey/i)
  const coding = has(/代码|编程|实现|重构|仓库|脚本|debug|软件|测试通过|编译通过/i)
  const document = has(/PPT|演示稿|Word|Excel|表格|排版|文档生成|报告成稿|交付报告/i)
  let kind = 'general'
  let hardwareSensitive = false
  let suggestion = 3
  if (heavy && research) { kind = 'mixed'; hardwareSensitive = true; suggestion = 3 }
  else if (heavy && coding) { kind = 'coding'; hardwareSensitive = true; suggestion = 3 }
  else if (heavy) { kind = 'local_heavy'; hardwareSensitive = true; suggestion = 2 }
  else if (research) { kind = 'research'; suggestion = 4 }
  else if (coding) { kind = 'coding'; hardwareSensitive = true; suggestion = 3 }
  else if (document) { kind = 'document'; hardwareSensitive = true; suggestion = 3 }
  const topology = state?.triage?.topology ?? state?.plan?.optimization?.topology ?? 'dag'
  if (topology === 'linear' || topology === 'single') suggestion = 1
  else if (topology === 'parallel_dag' && !hardwareSensitive) suggestion = Math.max(suggestion, 3)
  const estimates = nodes.map(n => Number(n.estimated_minutes)).filter(Number.isFinite)
  const average = estimates.length ? estimates.reduce((a, b) => a + b, 0) / estimates.length : 30
  if (topology !== 'linear' && topology !== 'single') {
    if (average < 15) suggestion = Math.min(suggestion, 2)
    else if (average >= 45) suggestion = Math.min(6, suggestion + 1)
  }
  return {
    kind, hardware_sensitive: hardwareSensitive, suggestion: clampInt(suggestion, 2, 1, 6),
    topology, average_estimated_minutes: Math.round(average * 10) / 10,
    signals: { heavy, research, coding, document },
  }
}

/** Convert task profile + sampled hardware + other active missions into a guard. */
export function hardwareGuard(profile, sample, otherActiveTasks = 0) {
  const logical = Math.max(1, Number(sample?.logical_cpus) || 1)
  const freeRatio = Number.isFinite(sample?.free_mem_ratio) ? sample.free_mem_ratio : 1
  const totalGB = (Number(sample?.total_mem_bytes) || 0) / GB
  const cpu = Number.isFinite(sample?.cpu_percent) ? sample.cpu_percent : null
  const reasons = []
  let slots
  if (profile.hardware_sensitive) {
    slots = Math.max(1, Math.min(4, Math.floor(logical / 2)))
    reasons.push(`本地工具型任务：按逻辑核数 ${logical} 的一半估算 CPU 档位`)
    if (totalGB > 0) {
      const memorySlots = Math.max(1, Math.min(4, Math.floor((freeRatio * totalGB) / 1.5)))
      slots = Math.min(slots, memorySlots)
      reasons.push(`可用内存约 ${(freeRatio * totalGB).toFixed(1)} GB，预留后最多 ${memorySlots} 个本地计算槽`)
    }
    if (cpu !== null && cpu >= 75) { slots = 1; reasons.push(`CPU ${cpu}% 高负载，降为 1`) }
    else if (cpu !== null && cpu >= 60) { slots = Math.min(slots, 2); reasons.push(`CPU ${cpu}% 偏高，最多 2`) }
  } else {
    slots = logical <= 1 ? 1 : Math.max(2, Math.min(4, Math.ceil(logical / 2)))
    reasons.push(`远程 I/O 型任务：不按核数线性放大，硬件护栏 ${slots}`)
  }
  if (freeRatio < 0.12) { slots = 1; reasons.push('可用内存低于 12%，降为 1') }
  else if (freeRatio < 0.20) { slots = Math.min(slots, 2); reasons.push('可用内存低于 20%，最多 2') }
  const others = Math.max(0, Number.isInteger(otherActiveTasks) ? otherActiveTasks : 0)
  if (others > 0) {
    slots = Math.max(1, Math.floor(slots / (1 + others)))
    reasons.push(`当前会话另有 ${others} 个任务运行，护栏折减为 ${slots}`)
  }
  return { slots: clampInt(slots, 1, 1, 6), cpu_percent: cpu, free_mem_ratio: freeRatio, logical_cpus: logical, other_active_tasks: others, reasons }
}

const iso = () => new Date().toISOString()

/**
 * Owns per-mission global and provider-scoped AIMD windows. Windows are saved
 * into state.concurrency after every decision/feedback so a resumed process can
 * restore them, and each attempt can record why its slot was allowed.
 */
export class AutoConcurrencyManager {
  constructor(options = {}) {
    this.sampler = options.sampler ?? new HardwareSampler()
    this.rateControl = options.rateControl ?? {}
    this.missions = new Map()
    this.providerPool = new Map()
  }

  _mission(state) {
    let mission = this.missions.get(state.id)
    if (!mission) {
      mission = { global: null, providers: new Map() }
      this.missions.set(state.id, mission)
    }
    return mission
  }

  _snapshotProviders(mission, saved = {}) {
    const out = { ...(saved?.provider_windows ?? {}) }
    for (const [provider, limiter] of mission.providers) out[provider] = limiter.snapshot()
    return out
  }

  decide({ state, ordered = [], remaining = Infinity, otherActiveTasks = 0 }) {
    const entryProvider = entry => entry?.provider ?? 'unknown'
    const options = state.options ?? {}
    const numericCap = Number.isInteger(options.max_parallel) ? clampInt(options.max_parallel, 2, 1, 6) : null
    const hardCap = numericCap ?? clampInt(options.auto_ceiling, 6, 1, 6)
    const profile = profileTask(state)
    const sample = this.sampler.sample()
    const guard = hardwareGuard(profile, sample, otherActiveTasks)
    const counts = new Map()
    for (const entry of ordered) {
      const p = entryProvider(entry)
      counts.set(p, (counts.get(p) ?? 0) + 1)
    }
    const configuredLimits = options.provider_limits && typeof options.provider_limits === 'object' ? options.provider_limits : {}
    const providerDefault = clampInt(options.provider_default_limit, 2, 1, 6)
    const providerHardMax = provider => Math.max(1, Math.min(hardCap, clampInt(configuredLimits[provider], hardCap, 1, hardCap)))
    const providerInitial = provider => {
      const configured = configuredLimits[provider]
      const ceiling = providerHardMax(provider)
      return Math.max(1, Math.min(ceiling, configured !== undefined ? clampInt(configured, ceiling, 1, ceiling) : providerDefault, profile.suggestion, guard.slots, 6))
    }
    const providerSuggestion = Math.max(1, Math.min(6, hardCap, [...counts.entries()].reduce((sum, [p, count]) => sum + Math.min(count, providerInitial(p)), 0)))
    const initialTarget = Math.max(1, Math.min(ordered.length, profile.suggestion, guard.slots, providerSuggestion, hardCap, 6))
    const saved = state.concurrency
    const mission = this._mission(state)
    const globalOptions = { min: 1, max: hardCap, initial: initialTarget, ...this.rateControl }
    if (!mission.global) mission.global = restoreLimiter(saved?.global_window, globalOptions)
    else { mission.global.max = hardCap; mission.global.current = Math.min(Math.max(mission.global.current, 1), hardCap) }
    const targets = {}
    for (const [provider] of counts) {
      const opts = { min: 1, max: providerHardMax(provider), initial: providerInitial(provider), ...this.rateControl }
      let limiter = mission.providers.get(provider) ?? this.providerPool.get(provider)
      if (!limiter) {
        limiter = restoreLimiter(saved?.provider_windows?.[provider], opts)
        this.providerPool.set(provider, limiter)
      } else {
        // The pool is shared by all missions in this process. A mission's own
        // provider limit is applied again when selecting nodes below.
        limiter.max = Math.max(limiter.max, 1, Math.min(hardCap, providerHardMax(provider)))
        limiter.current = Math.min(Math.max(limiter.current, 1), limiter.max)
      }
      mission.providers.set(provider, limiter)
      targets[provider] = {
        hard_max: Math.min(limiter.max, providerHardMax(provider)),
        initial: providerInitial(provider),
        current_limit: Math.min(limiter.limit(), providerHardMax(provider)),
      }
    }
    const globalLimit = Math.min(hardCap, mission.global.limit())
    const providerLimits = Object.fromEntries([...mission.providers].map(([p, l]) => [p, Math.min(l.limit(), providerHardMax(p))]))
    const selected = []
    const used = new Map()
    const maxTotal = Math.max(0, Math.min(Number.isFinite(remaining) ? remaining : ordered.length, globalLimit))
    for (const entry of ordered) {
      if (selected.length >= maxTotal) break
      const p = entryProvider(entry)
      const pk = Math.min(mission.providers.get(p)?.limit() ?? providerDefault, providerHardMax(p))
      if ((used.get(p) ?? 0) >= pk) continue
      selected.push(entry.id)
      used.set(p, (used.get(p) ?? 0) + 1)
    }
    const decision = {
      mode: numericCap === null ? 'auto' : 'capped-auto',
      ready_width: ordered.length,
      remaining_steps: Number.isFinite(remaining) ? remaining : null,
      task_profile: profile,
      hardware: {
        logical_cpus: sample.logical_cpus, cpu_percent: sample.cpu_percent,
        free_mem_ratio: sample.free_mem_ratio, total_mem_bytes: sample.total_mem_bytes,
        free_mem_bytes: sample.free_mem_bytes, sampled_at: sample.sampled_at,
        guard_slots: guard.slots, other_active_tasks: guard.other_active_tasks,
        reasons: guard.reasons,
      },
      provider_counts: Object.fromEntries(counts),
      provider_suggestion: providerSuggestion,
      provider_targets: targets,
      initial_target: initialTarget,
      hard_cap: hardCap,
      global_limit: globalLimit,
      provider_limits: providerLimits,
      selected_ids: selected,
      decided_at: iso(),
    }
    state.concurrency = {
      schema_version: 2, mode: decision.mode, decision,
      global_window: mission.global.snapshot(),
      provider_windows: this._snapshotProviders(mission, saved),
      updated_at: iso(),
    }
    return { selected, decision, global_limit: globalLimit, provider_limits: providerLimits, hard_cap: hardCap }
  }

  observe(state, { node_id, provider, success = false, throttled = false, timeout = false, latency_ms = 0 }) {
    const mission = this.missions.get(state.id)
    if (!mission?.global) return null
    const limiters = [mission.global, mission.providers.get(provider)].filter(Boolean)
    if (success) for (const limiter of limiters) limiter.onSuccess(latency_ms)
    else if (throttled) for (const limiter of limiters) limiter.onThrottle({})
    else if (timeout) for (const limiter of limiters) limiter.onSlow(latency_ms)
    const saved = state.concurrency ?? {}
    state.concurrency = {
      ...saved,
      schema_version: 2,
      global_window: mission.global.snapshot(),
      provider_windows: this._snapshotProviders(mission, saved),
      last_feedback: {
        node_id, provider, success: Boolean(success), throttled: Boolean(throttled),
        timeout: Boolean(timeout), latency_ms: Number.isFinite(latency_ms) ? latency_ms : null,
        at: iso(),
      },
      updated_at: iso(),
    }
    return state.concurrency
  }
}

export default {
  HardwareSampler, profileTask, hardwareGuard, AutoConcurrencyManager,
}
