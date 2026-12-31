/**
 * 原生自进化引擎（无第三方依赖）。
 *
 * 设计原则：
 * - 空闲低资源：只有距离最后一次任务活动超过 idleAfterMs、没有活动中的任务、
 *   近期 CPU 与剩余内存满足门槛时才运行；定时器 unref，不阻止宿主退出。
 * - 经验而不记正文：只在本机追加统计型经验（模式、复杂度、节点数、尝试数、
 *   耗时、是否交付等），不复制用户任务正文、密钥或下载内容。
 * - 可回滚：每次应用新规则前保存快照；未来样本的成功率明显低于基线时自动回滚，
 *   并把回滚的规则指纹加入拒绝列表，避免反复震荡。
 * - 自更新需门禁：下载/解压后必须校验 SHA-256、包名和版本，并运行
 *   doctor + 完整测试；默认不自动覆盖正在使用的插件源码，需显式应用或配置开启。
 */
import { promises as fs } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

export const EVOLUTION_SCHEMA_VERSION = 1
export const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const LABELS = { 'zongcai-en': 'Zongcai Thinktank', tezhan: 'Tezhan Vanguard' }

const DEFAULTS = {
  enabled: true,
  idleAfterMs: 10 * 60_000,
  checkIntervalMs: 5 * 60_000,
  cpuMaxPercent: 20,
  minFreeMemPercent: 20,
  minFreeMemMb: 1024,
  maxExperiences: 5000,
  windowSize: 500,
  baselineWindow: 30,
  minSamples: 8,
  regressionDrop: 0.15,
  keepSnapshots: 10,
  autoCheckUpdates: true,
  autoStageUpdates: false,
  autoApplyUpdates: false,
  updateCheckIntervalMs: 24 * 60 * 60_000,
  testsTimeoutMs: 150_000,
  maxUpdateBytes: 150 * 1024 * 1024,
  updateUrl: null,
  updateDir: null,
  nodeExecutable: null,
}

export class EvolutionError extends Error {
  constructor(message, code = 'EVOLUTION_ERROR') {
    super(message)
    this.name = 'EvolutionError'
    this.code = code
  }
}

const iso = () => new Date().toISOString()
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex')
const clampInt = (value, min, max, fallback) => {
  const n = Number(value)
  return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.trunc(n))) : fallback
}

/** Semantic version comparison for update discovery. Prereleases sort before releases. */
export function compareVersions(a, b) {
  const parse = v => {
    const m = String(v ?? '').trim().match(/^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/)
    return m ? { nums: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ? m[4].split('.') : [] } : null
  }
  const pa = parse(a), pb = parse(b)
  if (!pa || !pb) throw new EvolutionError(`无法比较版本号：${a} / ${b}`, 'EVOLUTION_BAD_VERSION')
  for (let i = 0; i < 3; i++) if (pa.nums[i] !== pb.nums[i]) return pa.nums[i] < pb.nums[i] ? -1 : 1
  if (!pa.pre.length && !pb.pre.length) return 0
  if (!pa.pre.length) return 1
  if (!pb.pre.length) return -1
  for (let i = 0; i < Math.max(pa.pre.length, pb.pre.length); i++) {
    const x = pa.pre[i], y = pb.pre[i]
    if (x === undefined) return -1
    if (y === undefined) return 1
    const nx = /^\d+$/.test(x), ny = /^\d+$/.test(y)
    if (nx && ny) { if (Number(x) !== Number(y)) return Number(x) < Number(y) ? -1 : 1 }
    else if (nx !== ny) return nx ? -1 : 1
    else if (x !== y) return x < y ? -1 : 1
  }
  return 0
}

function baseRules() {
  return [
    { id: 'mode-fit', text: '先判断任务复杂度：单步、低风险、可直接验证的任务优先 direct；需要分解、依赖关系或多轮交叉核验时才用 workflow，estimated_nodes 取最少必要值。' },
    { id: 'acceptance', text: '计划阶段为每个节点写清可验证的交付物与验收标准；返工时必须指出具体缺口与最小修复动作。' },
    { id: 'evidence', text: '区分已验证事实、推断与未验证假设；引用来源，不以多个转载冒充独立证据。' },
  ]
}

function baseProfile(brand, version) {
  return {
    schema: EVOLUTION_SCHEMA_VERSION, brand, version,
    revision: 0, updatedAt: null, appliedAt: null,
    rules: baseRules(), baseline: null,
    metrics: null,
    note: '内置基线与从历史任务统计中提取的规则；规则只是提示，不覆盖当前任务验收标准和安全门。',
  }
}

/** Aggregate task outcomes into a compact, privacy-preserving metric set. */
export function computeMetrics(experiences) {
  const list = Array.isArray(experiences) ? experiences : []
  const delivered = list.filter(e => e.delivered === true)
  const direct = list.filter(e => e.workflow_mode === 'direct')
  const workflow = list.filter(e => e.workflow_mode !== 'direct')
  const directDelivered = direct.filter(e => e.delivered === true)
  const workflowDelivered = workflow.filter(e => e.delivered === true)
  const sum = (items, key) => items.reduce((n, e) => n + (Number.isFinite(e[key]) ? e[key] : 0), 0)
  const rate = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 1000 : null)
  return {
    sampleSize: list.length,
    delivered: delivered.length,
    successRate: rate(delivered.length, list.length),
    directSamples: direct.length, directSuccessRate: rate(directDelivered.length, direct.length),
    workflowSamples: workflow.length, workflowSuccessRate: rate(workflowDelivered.length, workflow.length),
    reworkRate: list.length ? rate(list.filter(e => (e.rework ?? 0) > 0).length, list.length) : null,
    avgAttemptsPerNode: null,
    avgNodes: list.length ? Math.round((sum(list, 'node_count') / list.length) * 10) / 10 : null,
    avgDurationMs: list.length ? Math.round(sum(list, 'duration_ms') / list.length) : null,
    updatedAt: iso(),
  }
}

function metricsForDerivation(exp) {
  const totalAttempts = exp.reduce((n, e) => n + (Number.isFinite(e.attempts) ? e.attempts : 0), 0)
  const totalNodes = exp.reduce((n, e) => n + (Number.isFinite(e.node_count) ? e.node_count : 0), 0)
  const m = computeMetrics(exp)
  m.avgAttemptsPerNode = totalNodes > 0 ? Math.round((totalAttempts / totalNodes) * 100) / 100 : null
  return m
}

/** Deterministically derive the next rule set from recent outcome statistics. */
export function deriveRules(experiences, { minSamples = 8 } = {}) {
  const rules = baseRules()
  const m = metricsForDerivation(experiences)
  const enough = m.sampleSize >= minSamples
  if (!enough) return { rules, metrics: m, observations: ['样本不足，只保留内置基线规则'] }
  const observations = []
  const half = Math.max(3, Math.floor(minSamples / 2))
  if (m.directSamples >= half && m.directSuccessRate !== null) {
    if (m.directSuccessRate < 0.8) {
      rules.push({ id: 'direct-guard', text: '历史 direct 任务交付率偏低：遇到多步骤、跨数据源或难以自检的任务，优先选择 workflow 并增加独立验证节点。' })
      observations.push(`direct 交付率 ${m.directSuccessRate}`)
    } else if (m.directSuccessRate >= 0.9) {
      rules.push({ id: 'direct-trust', text: '简单任务 direct 执行稳定：不要为简单单步任务搭建工作流，减少不必要节点与往返。' })
      observations.push(`direct 交付率 ${m.directSuccessRate}`)
    }
  }
  if (m.workflowSamples >= minSamples && m.workflowSuccessRate !== null && m.workflowSuccessRate < 0.8) {
    rules.push({ id: 'workflow-tighten', text: '历史 workflow 任务出现未交付或多次返工：计划阶段减少并行分支，先做最小可验证切片，明确每个节点的输入与验收。' })
    observations.push(`workflow 交付率 ${m.workflowSuccessRate}`)
  }
  if (m.reworkRate !== null && m.workflowSamples >= half && m.reworkRate > 0.35) {
    rules.push({ id: 'rework-guard', text: '历史返工率偏高：动手前核对输入完整性、工具/许可证可用性和验收标准，先完成最小验证再扩展。' })
    observations.push(`返工率 ${m.reworkRate}`)
  }
  if (m.avgAttemptsPerNode !== null && m.avgAttemptsPerNode > 1.6) {
    rules.push({ id: 'attempt-guard', text: '历史平均每节点尝试次数偏高：缩小节点范围、提高交付物具体性，避免把多个目标塞进同一节点。' })
    observations.push(`平均尝试/节点 ${m.avgAttemptsPerNode}`)
  }
  return { rules, metrics: m, observations }
}

function rulesHash(rules) {
  return sha256(JSON.stringify(rules ?? [])).slice(0, 16)
}

async function listFiles(dir, base = dir) {
  const out = []
  let entries
  try { entries = await fs.readdir(dir, { withFileTypes: true }) } catch { return out }
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...await listFiles(full, base))
    else if (entry.isFile()) out.push(path.relative(base, full).replaceAll('\\', '/'))
  }
  return out
}

function spawnCapture(command, args, { cwd, env, timeoutMs = 120_000 } = {}) {
  return new Promise(resolve => {
    let done = false, stdout = '', stderr = ''
    const finish = value => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve(value)
    }
    let child
    try {
      child = spawn(command, args, { cwd, env, windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (error) {
      resolve({ code: null, stdout: '', stderr: '', spawnError: String(error?.message ?? error) })
      return
    }
    const push = (text, chunk) => (text + String(chunk)).slice(-40_000)
    child.stdout?.on('data', chunk => { stdout = push(stdout, chunk) })
    child.stderr?.on('data', chunk => { stderr = push(stderr, chunk) })
    const timer = setTimeout(() => {
      try { child.kill() } catch { /* best effort */ }
      finish({ code: null, stdout, stderr, timedOut: true })
    }, timeoutMs)
    timer.unref?.()
    child.on('error', error => finish({ code: null, stdout, stderr, spawnError: String(error?.message ?? error) }))
    child.on('close', code => finish({ code, stdout, stderr }))
  })
}

export class EvolutionEngine {
  constructor(options = {}) {
    this.brand = options.brand === 'tezhan' ? 'tezhan' : 'zongcai-en'
    this.label = LABELS[this.brand]
    const env = options.env ?? process.env
    const prefix = this.brand.toUpperCase()
    this.packageDir = path.resolve(options.packageDir ?? PACKAGE_ROOT)
    this.packageName = options.packageName ?? (this.brand === 'tezhan' ? '@local/dsh-tezhan-xianfeng' : '@local/dsh-zongcai-thinktank-en')
    this.version = String(options.version ?? '0.0.0')
    this.opts = { ...DEFAULTS, ...options }
    this.dataDir = path.resolve(options.dataDir ?? env[`${prefix}_EVOLUTION_DIR`] ?? path.join(this.packageDir, 'evolution'))
    this.opts.nodeExecutable = options.nodeExecutable ?? env[`${prefix}_NODE_EXECUTABLE`] ?? env.DSH_NODE_EXECUTABLE ?? null
    this.opts.updateUrl = options.updateUrl ?? env[`${prefix}_UPDATE_URL`] ?? null
    this.opts.updateDir = path.resolve(options.updateDir ?? env[`${prefix}_UPDATE_DIR`] ?? path.join(this.packageDir, '..', 'dist'))
    this.resources = options.resources ?? {
      cpus: () => os.cpus(), freemem: () => os.freemem(), totalmem: () => os.totalmem(),
    }
    this.log = typeof options.log === 'function' ? options.log : () => {}
    this._isBusy = () => false
    this._running = false
    this._started = false
    this._timer = null
    this._lastActivity = Date.now()
    this._prevCpu = null
    this._profile = null
    this._profileLoaded = false
    this._lastSkip = null
  }

  get enabled() { return this.opts.enabled !== false }
  get stateFile() { return path.join(this.dataDir, 'state.json') }
  get profileFile() { return path.join(this.dataDir, 'profile.json') }
  get experiencesFile() { return path.join(this.dataDir, 'experiences.jsonl') }
  get playbookFile() { return path.join(this.dataDir, 'playbook.md') }
  get snapshotsDir() { return path.join(this.dataDir, 'snapshots') }
  get updatesDir() { return path.join(this.dataDir, 'updates') }
  get backupsDir() { return path.join(this.dataDir, 'backups') }
  get kitFile() { return path.join(this.packageDir, 'evolution-kit.json') }

  async ensureDataDir() { await fs.mkdir(this.dataDir, { recursive: true }) }

  /** Mark recent task activity so idle cycles wait for a quiet period. */
  touch() { this._lastActivity = Date.now() }

  async readState() {
    try {
      const parsed = JSON.parse(await fs.readFile(this.stateFile, 'utf8'))
      return parsed && typeof parsed === 'object' ? parsed : {}
    } catch { return {} }
  }

  async writeJson(file, value) {
    await this.ensureDataDir()
    const temp = `${file}.${process.pid}.${Date.now()}.tmp`
    await fs.mkdir(path.dirname(file), { recursive: true })
    await fs.writeFile(temp, JSON.stringify(value, null, 2) + '\n', 'utf8')
    await fs.rename(temp, file)
  }

  async loadProfile() {
    if (this._profileLoaded && this._profile) return this._profile
    try {
      const parsed = JSON.parse(await fs.readFile(this.profileFile, 'utf8'))
      this._profile = { ...baseProfile(this.brand, this.version), ...parsed }
    } catch {
      this._profile = baseProfile(this.brand, this.version)
    }
    this._profileLoaded = true
    return this._profile
  }

  async saveProfile(profile) {
    this._profile = profile
    this._profileLoaded = true
    await this.writeJson(this.profileFile, profile)
    await this.writePlaybook(profile)
  }

  async writePlaybook(profile) {
    const lines = [
      `# ${this.label} · 自进化方法手册`,
      '',
      `由 ${this.label} 原生自进化引擎在本机空闲时从历史任务统计中自动维护；版本 ${this.version}，规则修订 r${profile.revision}，更新于 ${profile.updatedAt ?? '尚未运行'}。`,
      '',
      '> 这些规则只作为提示注入角色提示词，不会绕过任何审批、证据或质量门，也不会替代当前任务的验收标准。',
      '',
      '## 当前规则',
      ...profile.rules.map(rule => `- [${rule.id}] ${rule.text}`),
      '',
      '## 最近统计',
      '```json',
      JSON.stringify(profile.metrics ?? {}, null, 2),
      '```',
      '',
      '## 安全边界',
      '- 仅在电脑空闲、无活动任务且 CPU/内存满足门槛时运行；单周期只做小成本统计与规则推导。',
      '- 代码更新必须先通过 SHA-256、包名/版本检查与完整测试，默认不自动覆盖；可一键回滚到备份。',
      '- 经验只包含任务统计，不保存用户正文、密钥、附件或模型回复。',
      '',
    ]
    await fs.mkdir(this.dataDir, { recursive: true })
    await fs.writeFile(this.playbookFile, lines.join('\n'), 'utf8')
  }

  /** Short, bounded text injected into role prompts. */
  playbookFor() {
    const profile = this._profile
    if (!profile?.rules?.length) return ''
    const body = profile.rules.map(r => `- ${r.text}`).join('\n')
    const text = [
      '【自进化方法提示（来自历史任务统计，只作参考）】',
      body,
      '若与本任务当前验收标准、用户明确要求或安全规则冲突，以当前任务为准。',
    ].join('\n')
    return text.length > 1600 ? `${text.slice(0, 1590)}…` : text
  }

  async readExperiences() {
    let text
    try { text = await fs.readFile(this.experiencesFile, 'utf8') } catch { return [] }
    if (text.length > 8 * 1024 * 1024) text = text.slice(-8 * 1024 * 1024)
    const lines = text.split(/\r?\n/).filter(Boolean).slice(-this.opts.maxExperiences)
    const out = []
    for (const line of lines) {
      try { out.push(JSON.parse(line)) } catch { /* skip a torn or corrupt line */ }
    }
    return out
  }

  /** Append one privacy-preserving outcome record. Never stores mission text. */
  async recordOutcome(workspace, state) {
    if (!this.enabled || !state?.id) return null
    const nodes = Object.values(state.nodes ?? {})
    const attempts = nodes.reduce((n, node) => n + (Number(node.attempts) || 0), 0)
    const rework = nodes.reduce((n, node) => n + Math.max(0, (Number(node.attempts) || 0) - 1), 0)
    const mode = state.triage?.workflow_mode === 'direct' || !nodes.length ? 'direct' : 'workflow'
    const created = Date.parse(state.created_at)
    const updated = Date.parse(state.updated_at)
    const row = {
      at: iso(),
      mission_id: state.id,
      workflow_mode: state.triage?.workflow_mode ?? mode,
      complexity: state.triage?.complexity ?? null,
      estimated_nodes: state.triage?.estimated_nodes ?? null,
      node_count: nodes.length,
      attempts,
      rework,
      capabilities: state.capabilities?.applications?.length ?? 0,
      delivered: state.status === 'delivered',
      duration_ms: Number.isFinite(created) && Number.isFinite(updated) ? Math.max(0, updated - created) : null,
    }
    await this.ensureDataDir()
    await fs.appendFile(this.experiencesFile, JSON.stringify(row) + '\n', 'utf8')
    this.touch()
    return row
  }

  snapshotCpu() {
    const cpus = this.resources.cpus() ?? []
    let idle = 0, total = 0
    for (const cpu of cpus) {
      const t = cpu?.times ?? {}
      const values = [t.user, t.nice, t.sys, t.idle, t.irq].map(v => Number(v) || 0)
      total += values.reduce((a, b) => a + b, 0)
      idle += values[3]
    }
    return { idle, total }
  }

  cpuPercentSincePrevious() {
    const now = this.snapshotCpu()
    const prev = this._prevCpu
    this._prevCpu = now
    if (!prev || now.total <= prev.total) return null
    const total = now.total - prev.total
    const idle = Math.max(0, now.idle - prev.idle)
    return Math.max(0, Math.min(100, Math.round((1 - idle / total) * 1000) / 10))
  }

  resourceSnapshot() {
    const total = this.resources.totalmem()
    const free = this.resources.freemem()
    return { freeMemMb: Math.round(free / 1024 / 1024), totalMemMb: Math.round(total / 1024 / 1024), freeMemPercent: total > 0 ? Math.round((free / total) * 1000) / 10 : null }
  }

  /** Returns null when resources look idle enough, otherwise a reason string. */
  resourceBlocker() {
    const mem = this.resourceSnapshot()
    if (mem.totalMemMb > 0 && mem.freeMemPercent !== null && mem.freeMemPercent < this.opts.minFreeMemPercent) return `空闲内存比例 ${mem.freeMemPercent}% 低于 ${this.opts.minFreeMemPercent}%`
    if (mem.freeMemMb < this.opts.minFreeMemMb) return `空闲内存 ${mem.freeMemMb}MB 低于 ${this.opts.minFreeMemMb}MB`
    const cpu = this.cpuPercentSincePrevious()
    if (cpu !== null && cpu > this.opts.cpuMaxPercent) return `近期 CPU ${cpu}% 高于 ${this.opts.cpuMaxPercent}%`
    return null
  }

  shouldRunNow(now = Date.now()) {
    if (!this.enabled) return { ok: false, reason: 'disabled' }
    let busy = false
    try { busy = Boolean(this._isBusy()) } catch { busy = true }
    if (busy) return { ok: false, reason: 'busy' }
    if (now - this._lastActivity < this.opts.idleAfterMs) return { ok: false, reason: 'not_idle' }
    const blocker = this.resourceBlocker()
    if (blocker) return { ok: false, reason: 'resources', detail: blocker }
    return { ok: true }
  }

  start({ isBusy } = {}) {
    if (this._started || !this.enabled) return
    if (typeof isBusy === 'function') this._isBusy = isBusy
    this._prevCpu = this.snapshotCpu()
    const interval = clampInt(this.opts.checkIntervalMs, 1000, 24 * 60 * 60_000, DEFAULTS.checkIntervalMs)
    this._timer = setInterval(() => { this.tick().catch(error => this.log(`自进化周期失败：${error?.message ?? error}`)) }, interval)
    this._timer.unref?.()
    this._started = true
  }

  stop() {
    if (this._timer) clearInterval(this._timer)
    this._timer = null
    this._started = false
  }

  async tick() {
    if (this._running) return { skipped: true, reason: 'already_running' }
    const decision = this.shouldRunNow()
    if (!decision.ok) {
      this._lastSkip = { at: iso(), ...decision }
      return { skipped: true, ...decision }
    }
    return this.runCycle('idle', { force: true })
  }

  async cycleSummary() {
    const state = await this.readState()
    const profile = await this.loadProfile()
    const experiences = await this.readExperiences()
    const metrics = computeMetrics(experiences)
    return {
      brand: this.brand, label: this.label, version: this.version,
      enabled: this.enabled,
      dataDir: this.dataDir, updateDir: this.opts.updateDir, updateUrl: this.opts.updateUrl,
      schedule: {
        idleAfterMs: this.opts.idleAfterMs, checkIntervalMs: this.opts.checkIntervalMs,
        cpuMaxPercent: this.opts.cpuMaxPercent, minFreeMemPercent: this.opts.minFreeMemPercent,
        minFreeMemMb: this.opts.minFreeMemMb, autoCheckUpdates: this.opts.autoCheckUpdates,
        autoStageUpdates: this.opts.autoStageUpdates, autoApplyUpdates: this.opts.autoApplyUpdates,
      },
      last_activity_at: new Date(this._lastActivity).toISOString(),
      last_skip: this._lastSkip,
      last_cycle_at: state.lastCycleAt ?? null,
      last_cycle_summary: state.lastCycleSummary ?? null,
      total_cycles: state.totalCycles ?? 0,
      experiences: experiences.length,
      metrics,
      profile: { revision: profile.revision, updatedAt: profile.updatedAt, appliedAt: profile.appliedAt, rules: profile.rules, baseline: profile.baseline ?? null },
      staged_update: state.stagedUpdate ?? null,
      last_update_check_at: state.lastUpdateCheckAt ?? null,
      last_update_applied: state.lastUpdateApplied ?? null,
      backups: (await this.listBackups()).length,
      resources: this.resourceSnapshot(),
    }
  }

  async snapshotProfile(profile, revision = profile.revision) {
    await fs.mkdir(this.snapshotsDir, { recursive: true })
    const file = path.join(this.snapshotsDir, `profile-r${revision}.json`)
    await fs.writeFile(file, JSON.stringify(profile, null, 2) + '\n', 'utf8')
    await this.pruneSnapshots()
  }

  async pruneSnapshots() {
    let files = []
    try { files = (await fs.readdir(this.snapshotsDir)).filter(f => /^profile-r\d+\.json$/.test(f)) } catch { return }
    files.sort((a, b) => Number(b.match(/r(\d+)/)[1]) - Number(a.match(/r(\d+)/)[1]))
    for (const extra of files.slice(Math.max(1, this.opts.keepSnapshots))) {
      await fs.rm(path.join(this.snapshotsDir, extra), { force: true })
    }
  }

  /** List snapshots from newest to oldest. */
  async listSnapshots() {
    let files = []
    try { files = (await fs.readdir(this.snapshotsDir)).filter(f => /^profile-r\d+\.json$/.test(f)) } catch { return [] }
    return files.map(f => ({ file: f, revision: Number(f.match(/r(\d+)/)[1]) })).sort((a, b) => b.revision - a.revision)
  }

  /** Restore the most recent snapshot (or the built-in baseline when none exists). */
  async rollbackProfile(reason = 'manual') {
    const current = await this.loadProfile()
    const state = await this.readState()
    const snapshots = await this.listSnapshots()
    let restored
    if (!snapshots.length) {
      restored = { ...baseProfile(this.brand, this.version), revision: current.revision + 1, baseline: null }
    } else {
      const snap = JSON.parse(await fs.readFile(path.join(this.snapshotsDir, snapshots[0].file), 'utf8'))
      restored = { ...snap, revision: current.revision + 1 }
    }
    const experiences = await this.readExperiences()
    const metrics = computeMetrics(experiences)
    restored.updatedAt = iso()
    restored.appliedAt = iso()
    restored.baseline = { successRate: metrics.successRate, sampleSize: metrics.sampleSize, appliedAt: iso(), revision: restored.revision }
    restored.rolledBackFrom = current.revision
    restored.rollbackReason = reason
    state.rejected = state.rejected ?? {}
    state.rejected[rulesHash(current.rules)] = iso()
    state.lastRollback = { at: iso(), reason, from: current.revision, to: restored.revision }
    await this.saveProfile(restored)
    await this.writeJson(this.stateFile, state)
    return { revision: restored.revision, restoredFrom: current.revision, rules: restored.rules.length }
  }

  async runCycle(reason = 'manual', { force = false } = {}) {
    if (!this.enabled) return { ran: false, reason: 'disabled' }
    if (this._running) return { ran: false, reason: 'already_running' }
    if (!force) {
      const decision = this.shouldRunNow()
      if (!decision.ok) return { ran: false, ...decision }
    }
    this._running = true
    try {
      const state = await this.readState()
      const experiences = await this.readExperiences()
      const current = await this.loadProfile()
      const recent = experiences.slice(-this.opts.windowSize)
      const metrics = metricsForDerivation(recent)
      const outcome = { ran: true, at: iso(), reason, revision: current.revision, rolledBack: false, changed: false, metrics }

      // Regression gate: compare post-apply samples with the baseline captured at apply time.
      const baseline = current.baseline
      let regressed = false
      if (baseline?.appliedAt && baseline.sampleSize >= this.opts.minSamples) {
        const post = experiences.filter(e => e.at >= baseline.appliedAt).slice(-this.opts.baselineWindow)
        if (post.length >= this.opts.minSamples) {
          const postMetrics = computeMetrics(post)
          if (postMetrics.successRate !== null && baseline.successRate !== null && postMetrics.successRate <= baseline.successRate - this.opts.regressionDrop) {
            const rollback = await this.rollbackProfile(`regression: ${baseline.successRate} -> ${postMetrics.successRate}`)
            outcome.rolledBack = true
            outcome.rollback = rollback
            regressed = true
          }
        }
      }
      if (!regressed) {
        const derived = deriveRules(recent, { minSamples: this.opts.minSamples })
        const candidateRules = derived.rules
        const hash = rulesHash(candidateRules)
        const rejected = state.rejected?.[hash]
        const isRejected = rejected && Date.now() - Date.parse(rejected) < 7 * 24 * 60 * 60_000
        if (JSON.stringify(candidateRules) !== JSON.stringify(current.rules) && !isRejected) {
          const profile = await this.loadProfile()
          await this.snapshotProfile(profile)
          const next = {
            ...profile,
            schema: EVOLUTION_SCHEMA_VERSION,
            brand: this.brand,
            version: this.version,
            revision: (profile.revision ?? 0) + 1,
            updatedAt: iso(),
            appliedAt: iso(),
            rules: candidateRules,
            metrics: derived.metrics,
            baseline: { successRate: derived.metrics.successRate, sampleSize: derived.metrics.sampleSize, appliedAt: iso(), revision: (profile.revision ?? 0) + 1 },
            observations: derived.observations,
          }
          await this.saveProfile(next)
          outcome.changed = true
          outcome.revision = next.revision
          outcome.observations = derived.observations
        } else {
          const profile = await this.loadProfile()
          profile.metrics = derived.metrics
          profile.updatedAt = profile.updatedAt ?? null
          await this.saveProfile(profile)
          outcome.observations = derived.observations
          if (isRejected) outcome.rejectedCandidate = true
        }
      }

      // Trim the experience log so it always stays small.
      if (experiences.length > this.opts.maxExperiences) {
        const keep = experiences.slice(-this.opts.maxExperiences)
        await fs.writeFile(this.experiencesFile, keep.map(e => JSON.stringify(e)).join('\n') + '\n', 'utf8')
      }

      state.lastCycleAt = iso()
      state.lastCycleSummary = { reason, changed: outcome.changed, rolledBack: outcome.rolledBack, revision: outcome.revision, sampleSize: metrics.sampleSize, successRate: metrics.successRate }
      state.totalCycles = (state.totalCycles ?? 0) + 1
      await this.writeJson(this.stateFile, state)

      if (this.opts.autoCheckUpdates && force && reason === 'idle') {
        const due = !state.lastUpdateCheckAt || Date.now() - Date.parse(state.lastUpdateCheckAt) >= this.opts.updateCheckIntervalMs
        if (due) {
          try {
            const update = await this.checkUpdate()
            outcome.update = update
            const latestState = await this.readState()
            latestState.lastUpdateCheckAt = iso()
            await this.writeJson(this.stateFile, latestState)
            if (update.available && this.opts.autoStageUpdates) {
              const staged = await this.stageUpdate(update)
              outcome.staged = staged.ok === true
              if (staged.ok && this.opts.autoApplyUpdates) outcome.applied = await this.applyStagedUpdate()
            }
          } catch (error) { outcome.updateError = String(error?.message ?? error) }
        }
      }
      return outcome
    } finally {
      this._running = false
    }
  }

  // ---------------------------------------------------------------- updates

  /** Locate the newest locally dropped portable ZIP or query the configured manifest URL. */
  async checkUpdate() {
    const state = await this.readState()
    state.lastUpdateCheckAt = iso()
    const current = this.version
    const fromUrl = this.opts.updateUrl
    if (fromUrl) {
      const response = await fetch(fromUrl, { signal: AbortSignal.timeout(30_000), headers: { 'User-Agent': `${this.brand}-evolution` } })
      if (!response.ok) throw new EvolutionError(`更新清单请求失败：HTTP ${response.status}`, 'EVOLUTION_UPDATE_HTTP')
      const manifest = await response.json()
      if (!manifest || typeof manifest !== 'object') throw new EvolutionError('更新清单不是 JSON 对象', 'EVOLUTION_UPDATE_MANIFEST')
      if (!manifest.version || !manifest.zipUrl) throw new EvolutionError('更新清单缺少 version 或 zipUrl', 'EVOLUTION_UPDATE_MANIFEST')
      if (compareVersions(manifest.version, current) <= 0) {
        state.lastUpdateCheckAt = iso()
        await this.writeJson(this.stateFile, state)
        return { available: false, current, latest: manifest.version, reason: 'up_to_date', source: 'manifest' }
      }
      const zipUrl = new URL(manifest.zipUrl, fromUrl).toString()
      const zipResponse = await fetch(zipUrl, { signal: AbortSignal.timeout(120_000), headers: { 'User-Agent': `${this.brand}-evolution` } })
      if (!zipResponse.ok) throw new EvolutionError(`更新包下载失败：HTTP ${zipResponse.status}`, 'EVOLUTION_UPDATE_HTTP')
      const declared = Number(zipResponse.headers.get('content-length') ?? 0)
      if (declared > this.opts.maxUpdateBytes) throw new EvolutionError('更新包超过大小上限', 'EVOLUTION_UPDATE_TOO_LARGE')
      const bytes = Buffer.from(await zipResponse.arrayBuffer())
      if (bytes.length > this.opts.maxUpdateBytes) throw new EvolutionError('更新包超过大小上限', 'EVOLUTION_UPDATE_TOO_LARGE')
      const actual = sha256(bytes)
      if (!manifest.sha256 || actual !== String(manifest.sha256).toLowerCase()) throw new EvolutionError('更新包 SHA-256 与清单不一致', 'EVOLUTION_UPDATE_HASH')
      const dir = path.join(this.updatesDir, manifest.version)
      await fs.mkdir(dir, { recursive: true })
      const archive = path.join(dir, 'archive.zip')
      await fs.writeFile(archive, bytes)
      state.lastUpdateCheckAt = iso()
      await this.writeJson(this.stateFile, state)
      return { available: true, current, latest: manifest.version, source: 'manifest', archive, sha256: actual, notes: manifest.notes ?? null, url: zipUrl }
    }

    const dir = this.opts.updateDir
    let names = []
    try { names = await fs.readdir(dir) } catch { names = [] }
    const pattern = /-dsh-portable-(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\.zip$/
    const candidates = []
    for (const name of names) {
      const match = name.match(pattern)
      if (!match) continue
      if (compareVersions(match[1], current) <= 0) continue
      candidates.push({ name, version: match[1], archive: path.join(dir, name) })
    }
    candidates.sort((a, b) => compareVersions(b.version, a.version))
    if (!candidates.length) {
      state.lastUpdateCheckAt = iso()
      await this.writeJson(this.stateFile, state)
      return { available: false, current, latest: current, reason: 'up_to_date', source: 'local', updateDir: dir }
    }
    const best = candidates[0]
    let sidecar = null
    try { sidecar = await fs.readFile(`${best.archive}.sha256`, 'utf8') } catch { /* missing sidecar is handled below */ }
    const match = sidecar?.match(/[0-9a-f]{64}/i)
    if (!match) {
      state.lastUpdateCheckAt = iso()
      await this.writeJson(this.stateFile, state)
      return { available: false, current, latest: best.version, reason: 'missing_sha256', source: 'local', archive: best.archive }
    }
    state.lastUpdateCheckAt = iso()
    await this.writeJson(this.stateFile, state)
    return { available: true, current, latest: best.version, source: 'local', archive: best.archive, sha256: match[0].toLowerCase() }
  }

  async extractArchive(archive, stagingDir) {
    if (typeof this.opts.extractArchive === 'function') return this.opts.extractArchive(archive, stagingDir, this)
    await fs.mkdir(stagingDir, { recursive: true })
    const result = process.platform === 'win32'
      ? await spawnCapture('tar.exe', ['-xf', archive, '-C', stagingDir], { cwd: stagingDir, timeoutMs: 120_000, env: { ...process.env } })
      : await spawnCapture('unzip', ['-q', '-o', archive, '-d', stagingDir], { cwd: stagingDir, timeoutMs: 120_000, env: { ...process.env } })
    if (result.code !== 0) throw new EvolutionError(`更新包解压失败：${(result.stderr || result.spawnError || '').slice(0, 500)}`, 'EVOLUTION_UPDATE_EXTRACT')
  }

  async findPackageRoot(stagingDir) {
    const search = async (dir, depth) => {
      let entries = []
      try { entries = await fs.readdir(dir, { withFileTypes: true }) } catch { return null }
      if (entries.some(e => e.isFile() && e.name === 'package.json')) {
        try {
          const pkg = JSON.parse(await fs.readFile(path.join(dir, 'package.json'), 'utf8'))
          if (pkg.name === this.packageName) return { root: dir, pkg }
        } catch { /* keep searching */ }
      }
      if (depth <= 0) return null
      for (const entry of entries) {
        if (!entry.isDirectory()) continue
        const found = await search(path.join(dir, entry.name), depth - 1)
        if (found) return found
      }
      return null
    }
    return search(stagingDir, 2)
  }

  async runNode(args, { cwd, timeoutMs = this.opts.testsTimeoutMs } = {}) {
    const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
    const first = this.opts.nodeExecutable || process.execPath
    let result = await spawnCapture(first, args, { cwd, env, timeoutMs })
    if (result.spawnError && /ENOENT/i.test(result.spawnError)) {
      result = await spawnCapture('node', args, { cwd, env, timeoutMs })
    }
    return result
  }

  /** Staged updates must pass the same doctor and full test suite before being trusted. */
  async verifyUpdate(root) {
    if (this.opts.verifyUpdate) return this.opts.verifyUpdate(root, this)
    const doctor = await this.runNode(['scripts/doctor.mjs'], { cwd: root, timeoutMs: Math.min(60_000, this.opts.testsTimeoutMs) })
    if (doctor.code !== 0) return { ok: false, step: 'doctor', code: doctor.code, output: `${doctor.stdout}\n${doctor.stderr}`.slice(-4000) }
    let tests = []
    try { tests = (await fs.readdir(path.join(root, 'test'))).filter(f => f.endsWith('.test.mjs')).sort().map(f => path.join('test', f)) } catch { tests = [] }
    if (!tests.length) return { ok: false, step: 'tests', output: '更新包没有测试文件，拒绝自动采用' }
    const run = await this.runNode(['--test', ...tests], { cwd: root, timeoutMs: this.opts.testsTimeoutMs })
    if (run.code !== 0) return { ok: false, step: 'tests', code: run.code, output: `${run.stdout}\n${run.stderr}`.slice(-4000) }
    return { ok: true, step: 'verified', tests: tests.length, output: `${run.stdout}\n${run.stderr}`.slice(-2000) }
  }

  async stageUpdate(info) {
    if (!info?.available) throw new EvolutionError('没有可暂存的更新', 'EVOLUTION_UPDATE_UNAVAILABLE')
    if (!info.sha256 || !info.archive) throw new EvolutionError('更新包缺少 SHA-256 或文件路径', 'EVOLUTION_UPDATE_UNVERIFIED')
    const hash = sha256(await fs.readFile(info.archive))
    if (hash !== String(info.sha256).toLowerCase()) throw new EvolutionError('更新包 SHA-256 校验失败', 'EVOLUTION_UPDATE_HASH')
    const staging = path.join(this.updatesDir, info.latest, 'staging')
    await fs.rm(staging, { recursive: true, force: true })
    await this.extractArchive(info.archive, staging)
    const found = await this.findPackageRoot(staging)
    if (!found) throw new EvolutionError(`更新包内未找到名为 ${this.packageName} 的插件`, 'EVOLUTION_UPDATE_PACKAGE')
    if (found.pkg.version !== info.latest) throw new EvolutionError(`更新包版本 ${found.pkg.version} 与期望 ${info.latest} 不一致`, 'EVOLUTION_UPDATE_VERSION')
    const verification = await this.verifyUpdate(found.root)
    if (!verification.ok) {
      throw new EvolutionError(`更新验证未通过（${verification.step}）：${String(verification.output ?? '').slice(-800)}`, 'EVOLUTION_UPDATE_VERIFY')
    }
    const state = await this.readState()
    state.stagedUpdate = { version: info.latest, from: this.version, packageRoot: found.root, archive: info.archive, sha256: info.sha256, verifiedAt: iso(), source: info.source ?? 'local', verification: { tests: verification.tests ?? null, output: String(verification.output ?? '').slice(-1200) } }
    await this.writeJson(this.stateFile, state)
    return { ok: true, version: info.latest, packageRoot: found.root, verification }
  }

  async listBackups() {
    let entries = []
    try { entries = await fs.readdir(this.backupsDir, { withFileTypes: true }) } catch { return [] }
    return entries.filter(e => e.isDirectory()).map(e => ({ name: e.name, path: path.join(this.backupsDir, e.name) })).sort((a, b) => b.name.localeCompare(a.name))
  }

  /** Copy the live package into a timestamped backup inside the data dir. */
  async backupPackage(label) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const dir = path.join(this.backupsDir, `${label}-${stamp}`)
    await fs.mkdir(dir, { recursive: true })
    for (const rel of await listFiles(this.packageDir)) {
      const top = rel.split('/')[0]
      if (['node_modules', '.git', 'evolution', 'capability-library', 'dist', 'backups'].includes(top)) continue
      const target = path.join(dir, ...rel.split('/'))
      await fs.mkdir(path.dirname(target), { recursive: true })
      await fs.copyFile(path.join(this.packageDir, ...rel.split('/')), target)
    }
    return dir
  }

  /** Make `to` mirror the tracked files in `from`, preserving local runtime data. */
  async applyTree(from) {
    const preserve = new Set(['node_modules', '.git', 'evolution', 'capability-library', 'dist', 'backups', '.zongcai-en', '.tezhan'])
    const sourceFiles = (await listFiles(from)).filter(rel => !preserve.has(rel.split('/')[0]))
    const sourceSet = new Set(sourceFiles)
    for (const rel of await listFiles(this.packageDir)) {
      if (preserve.has(rel.split('/')[0])) continue
      if (!sourceSet.has(rel)) await fs.rm(path.join(this.packageDir, ...rel.split('/')), { force: true })
    }
    for (const rel of sourceFiles) {
      const target = path.join(this.packageDir, ...rel.split('/'))
      await fs.mkdir(path.dirname(target), { recursive: true })
      await fs.copyFile(path.join(from, ...rel.split('/')), target)
    }
  }

  async applyStagedUpdate() {
    const state = await this.readState()
    const staged = state.stagedUpdate
    if (!staged?.packageRoot || !staged?.verifiedAt) throw new EvolutionError('没有已通过验证的暂存更新；请先 check_update 并 stage', 'EVOLUTION_UPDATE_NOT_STAGED')
    const exists = await fs.stat(path.join(staged.packageRoot, 'package.json')).then(() => true).catch(() => false)
    if (!exists) throw new EvolutionError('暂存更新目录已损坏或被清理，请重新检查更新', 'EVOLUTION_UPDATE_NOT_STAGED')
    const backup = await this.backupPackage(this.version)
    await this.applyTree(staged.packageRoot)
    state.lastUpdateApplied = { at: iso(), from: this.version, to: staged.version, backup, restartRequired: true }
    state.stagedUpdate = { ...staged, appliedAt: iso(), backup }
    await this.writeJson(this.stateFile, state)
    return { ok: true, applied: true, from: this.version, to: staged.version, backup, restart_required: true, message: '新版本文件已替换并通过应用前测试；需重启 DSH 后才会加载新代码。若未显式设置 autoApplyUpdates，本次由用户明确调用。' }
  }

  async rollbackPackage() {
    const backups = await this.listBackups()
    if (!backups.length) throw new EvolutionError('没有可用于回滚的备份', 'EVOLUTION_UPDATE_NO_BACKUP')
    const latest = backups[0]
    await this.applyTree(latest.path)
    const state = await this.readState()
    state.lastUpdateRollback = { at: iso(), backup: latest.path }
    await this.writeJson(this.stateFile, state)
    return { ok: true, restoredFrom: latest.path, restart_required: true, message: '已恢复最近一次备份的插件源码；需重启 DSH 后生效。' }
  }

  async kit() {
    try {
      const kit = JSON.parse(await fs.readFile(this.kitFile, 'utf8'))
      return { available: true, path: this.kitFile, ...kit }
    } catch (error) {
      return { available: false, path: this.kitFile, error: String(error?.message ?? error) }
    }
  }
}

export default EvolutionEngine
