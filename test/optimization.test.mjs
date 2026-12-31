import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { promises as fs } from 'node:fs'
import { Coordinator } from '../lib/coordinator.mjs'
import { normalizeOptions, normalizeSubtasks } from '../lib/validation.mjs'
import { prioritizeReadyNodes, criticalPathAnalysis, failureSignature, shouldTripFailureBreaker } from '../lib/scheduler.mjs'
import { createEvidenceCache, addEvidence, formatEvidenceCache, searchEvidence } from '../lib/evidence-cache.mjs'
import { AdaptiveLimiter, throttleInfo } from '../lib/rate-control.mjs'
import { searchSaturated, lowScorePlateau, cheapReviewScreen } from '../lib/early-stop.mjs'
import { ensureRouteStats, selectBanditArm, recordBanditPull } from '../lib/model-bandit.mjs'
import { AutoConcurrencyManager, profileTask, hardwareGuard } from '../lib/auto-concurrency.mjs'

const J = JSON.stringify
const pkg = JSON.parse(await fs.readFile(new URL('../package.json', import.meta.url), 'utf8'))
const IS_ZONGCAI = pkg.name.includes('zongcai')
const RUNS = IS_ZONGCAI ? '.zongcai-en/runs' : '.tezhan/runs'
const model = n => ({ provider: 'provider-x', model: n })
const expert = id => ({ id, role: `专家${id}`, skills: ['分析'], knowledge: ['领域知识'], model: model(`m-${id}`) })
const team = IS_ZONGCAI
  ? { leader: { role: '总裁', skills: ['审题', '裁决'], knowledge: ['战略'], model: model('m-leader') }, experts: [expert('a'), expert('b'), expert('c')] }
  : { expert: expert('solo') }
const mission = { title: '优化调度测试', background: '验证并行、预算、缓存和熔断', objective: '形成可验证结论', deliverables: ['最终报告'], acceptance_criteria: ['有证据'] }
const triage = { verdict: 'proceed', assessment: '可执行', rationale: '清晰', workflow_mode: 'workflow', complexity: 'moderate', estimated_nodes: 3, topology: 'parallel_dag', optimization_goal: 'speed', optimization_algorithms: ['dag-toposort', 'flash-dag-parallel'], workflow_rationale: '三个节点可并行' }
const pass = { verdict: 'pass', score: 90, feedback: '达到验收标准', criteria_results: [], strengths: [], defects: [], required_changes: [] }
const rework = { verdict: 'rework', score: 55, feedback: '必须补充关键证据并修正结论', defects: ['关键证据缺失'], required_changes: ['补充关键证据'] }
const resultA = { summary: '节点 A 完成', content: '关键结论A，有来源支持。', evidence: [{ claim: '关键结论A', url: 'https://example.org/a', title: 'Primary A', quote: 'A supported' }], search_log: [{ query: '测试检索 关键证据', urls: ['https://example.org/a'], useful: true }] }
const resultB = { summary: '节点 B 完成', content: '节点 B 正文', evidence: [] }
const resultC = { summary: '节点 C 完成', content: '节点 C 综合', evidence: [] }
const plan = {
  strategy: '两个独立证据节点并行，最后综合',
  nodes: [
    { id: 'T1', title: '证据甲', owner: 'a', task: '整理一封邮件的要点并列出证据', estimated_minutes: 10, acceptance_criteria: ['有来源'] },
    { id: 'T2', title: '证据乙', owner: 'b', task: '检索另一项关键证据', estimated_minutes: 40, depends_on: [], acceptance_criteria: ['有结论'] },
    { id: 'T3', title: '综合分析', owner: 'c', task: '综合 T1 和 T2 的成果', estimated_minutes: 10, depends_on: ['T1', 'T2'], acceptance_criteria: ['形成最终结论'] },
  ],
}
if (!IS_ZONGCAI) for (const n of plan.nodes) n.owner = 'solo'

async function fakeCtx(replies, config = {}) {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-opt-test-'))
  const activations = []
  const ctx = {
    logger: { warn() {} },
    workingDirectory: { ensure: async () => workspace },
    get(name) {
      if (name === 'llm') return { resolveCallConfig: async c => c }
      if (name === 'subagents') return {
        getProvider: () => ({ name: 'spawn', capabilities: { agentOptions: true, agentPreset: true, depthLimit: true } }),
        startActivation: async spec => {
          activations.push(spec)
          const reply = replies.shift()
          if (reply instanceof Error) throw reply
          const dispose = async () => {}
          if (reply && reply.wait) {
            return { result: reply.wait.then(() => ({ output: [{ type: 'text', text: reply.value }], stopReason: 'completed' })), dispose }
          }
          if (reply === 'PENDING') {
            return { result: new Promise(() => {}), dispose }
          }
          return { result: Promise.resolve({ output: [{ type: 'text', text: reply }], stopReason: 'completed' }), dispose }
        },
      }
      return undefined
    },
  }
  const coordinator = new Coordinator(ctx, { evolution: false, workflowAcquisition: false, ...config })
  const exec = { agent: { id: 'moderator-session' }, signal: new AbortController().signal }
  return { workspace, coordinator, exec, activations }
}

async function readyTask(replies, options = {}, config = {}) {
  const h = await fakeCtx(replies, config)
  const id = (await h.coordinator.start({ mission_json: J(mission), team_json: J(team), options_json: J(options) }, h.exec)).data.mission_id
  await runStage({ ...h, id }, 'triage')
  await runStage({ ...h, id }, 'plan')
  return { ...h, id }
}

function runStage(h, stage, extra = {}) {
  const payload = { mission_id: h.id, stage, ...extra }
  return IS_ZONGCAI ? h.coordinator.leader(payload, h.exec) : h.coordinator.stage(payload, h.exec)
}

async function until(predicate, message) {
  for (let i = 0; i < 400; i++) { if (predicate()) return; await new Promise(r => setTimeout(r, 5)) }
  throw new Error(message)
}

test('调度原语：CPM 优先关键路径，失败签名稳定且能按阈值熔断', () => {
  const nodes = { A: { id: 'A', depends_on: [], estimated_minutes: 120 }, B: { id: 'B', depends_on: [], estimated_minutes: 10 }, C: { id: 'C', depends_on: ['A'], estimated_minutes: 10 } }
  const analysis = criticalPathAnalysis(Object.values(nodes))
  assert.equal(analysis.total_estimate_minutes, 130)
  assert.ok(analysis.critical_nodes.includes('A') && analysis.critical_nodes.includes('C'))
  assert.deepEqual(prioritizeReadyNodes({ nodes, plan: { nodes: Object.values(nodes), optimization: { difficulty: {} } } }, ['B', 'A']), ['A', 'B'])
  const r1 = { defects: ['关键证据缺失', '结论未修正'], required_changes: ['补充关键证据'], feedback: '第一次' }
  const r2 = { defects: ['结论未修正', '关键证据缺失'], required_changes: ['补充关键证据'], feedback: '换一种说法' }
  assert.equal(failureSignature(r1), failureSignature(r2))
  assert.equal(shouldTripFailureBreaker({ reviews: [{ failure_signature: failureSignature(r1) }, { failure_signature: failureSignature(r2) }], signature: failureSignature(r1), maxSameFailure: 2 }), true)
})

test('证据缓存：URL/主张去重，查询能从任务内证据中命中并格式化提示', () => {
  const cache = createEvidenceCache()
  assert.equal(addEvidence(cache, 'T1', 1, resultA), 2)
  assert.equal(addEvidence(cache, 'T2', 1, resultA), 0)
  const hit = searchEvidence(cache, '关键结论A 的来源证据')
  assert.ok(hit.length >= 1 && Number.isFinite(hit[0].bm25) && Number.isFinite(hit[0].cosine))
  const hint = formatEvidenceCache(cache, '关键结论A 的来源证据')
  assert.match(hint, /关键结论A/)
  assert.match(hint, /任务内证据缓存/)
})

test('选项契约：并行、硬超时、检索预算、级联、HTN 和 hedged 均可校验', () => {
  const o = normalizeOptions({ max_parallel: 4, attempt_timeout_ms: 1200000, max_search_queries: 6, max_fetched_pages: 12, max_same_failure: 2, evidence_cache: true, auto_split_on_failure: true, hedge_after_ms: 30000, adaptive_rate_limit: true, saturation_queries: 2, max_low_score_reviews: 3, cheap_review_screen: true, bandit_routing: true, auto_ceiling: 5, provider_default_limit: 2, provider_limits: { 'provider-x': 4 }, model_cascade: [model('cheap'), model('strong')] })
  assert.equal(o.max_parallel, 4)
  assert.equal(o.attempt_timeout_ms, 1200000)
  assert.equal(o.model_cascade.length, 2)
  assert.equal(o.adaptive_rate_limit, true)
  assert.equal(normalizeOptions({}).max_parallel, 'auto')
  assert.equal(o.auto_ceiling, 5)
  assert.equal(o.provider_limits['provider-x'], 4)
  assert.throws(() => normalizeOptions({ max_parallel: 8 }), /max_parallel/)
  assert.throws(() => normalizeOptions({ attempt_timeout_ms: 1000 }), /attempt_timeout_ms/)
  assert.throws(() => normalizeOptions({ max_parallel: 'many' }), /max_parallel/)
  assert.throws(() => normalizeOptions({ provider_limits: { p: 9 } }), /provider_limits/)
  assert.equal(normalizeSubtasks({ subtasks: [{ title: 'A', task: 'a', acceptance_criteria: ['x'] }, { title: 'B', task: 'b', acceptance_criteria: ['y'] }] }).subtasks.length, 2)
})

test('advance 真正并行派工：两个独立节点同时启动，再提交评审并继续依赖节点', async () => {
  const d1 = Promise.withResolvers(), d2 = Promise.withResolvers()
  const h = await readyTask([J(triage), J(plan), { wait: d1.promise, value: J(resultA) }, { wait: d2.promise, value: J(resultB) }, J(pass), J(pass), J(resultC), J(pass)], { max_parallel: 2, max_steps: 10 })
  const running = h.coordinator.advance({ mission_id: h.id, max_steps: 10 }, h.exec)
  await until(() => h.activations.length === 4, '两个独立专家角色没有同时启动')
  assert.equal(h.activations.length, 4, 'T1/T2 必须同时在运行，而不是串行等待')
  d1.resolve(); d2.resolve()
  const moved = await running
  assert.equal(moved.data.status, 'ready_for_adjudication')
  assert.equal(moved.data.auto_advance.dispatches, 3)
  assert.equal(moved.data.auto_advance.reviews, 3)
  assert.ok(moved.data.nodes.every(n => n.status === 'passed'))
})

test('失败签名熔断：相同缺陷第二次出现即停止原样重跑，即使 max_attempts 还很大', async () => {
  const h = await readyTask([J(triage), J(plan), J(resultA), J(rework), J(resultA), J(rework)], { max_attempts: 4, max_same_failure: 2 })
  await h.coordinator.expert({ mission_id: h.id, node_id: 'T1' }, h.exec)
  await runStage(h, 'review', { node_id: 'T1' })
  await h.coordinator.expert({ mission_id: h.id, node_id: 'T1' }, h.exec)
  const stopped = await runStage(h, 'review', { node_id: 'T1' })
  const node = stopped.data.nodes.find(n => n.id === 'T1')
  assert.equal(node.status, 'incomplete')
  assert.equal(node.incomplete_code, 'repeated_failure')
  assert.equal(node.attempts, 2)
  assert.match(node.incomplete_reason, /相同失败签名/)
})

test('任务内证据缓存：已提交证据和检索词在下一个节点的提示中复用', async () => {
  const h = await readyTask([J(triage), J(plan), J(resultA), J(pass), J(resultB)], { evidence_cache: true })
  await h.coordinator.expert({ mission_id: h.id, node_id: 'T1' }, h.exec)
  await runStage(h, 'review', { node_id: 'T1' })
  await h.coordinator.expert({ mission_id: h.id, node_id: 'T2' }, h.exec)
  const prompt = h.activations.at(-1).prompt[0].text
  assert.match(prompt, /任务内证据缓存/)
  assert.match(prompt, /关键结论A/)
  const cache = JSON.parse(await fs.readFile(path.join(h.workspace, RUNS, h.id, 'evidence-cache.json'), 'utf8'))
  assert.ok(cache.entries.length >= 2)
})

test('模型级联：低难节点首试快模型，返工后按尝试次数升级，且用户覆盖优先', async () => {
  const h = await readyTask([J(triage), J(plan), J(resultA), J(rework), J(resultA)], { max_attempts: 4, max_same_failure: 0, model_cascade: [model('m-cheap'), model('m-strong')] })
  await h.coordinator.expert({ mission_id: h.id, node_id: 'T1' }, h.exec)
  await runStage(h, 'review', { node_id: 'T1' })
  await h.coordinator.expert({ mission_id: h.id, node_id: 'T1' }, h.exec)
  const expertCalls = h.activations.filter(a => /This is attempt \d+/.test(a.prompt[0].text))
  assert.equal(expertCalls[0].agentOptions.model, 'm-cheap')
  assert.equal(expertCalls[1].agentOptions.model, 'm-strong')
})

test('失败驱动 HTN 拆分：重复失败后原节点变为归并节点并生成可并行子节点', async () => {
  const split = { reason: '把证据检索和分析拆开', subtasks: [
    { title: '证据检索', task: '只检索关键证据', deliverable: '证据包', acceptance_criteria: ['列出可核验来源'], estimated_minutes: 20 },
    { title: '结论分析', task: '只分析证据与结论', deliverable: '分析', acceptance_criteria: ['给出明确结论'], estimated_minutes: 20 },
  ] }
  const h = await readyTask([J(triage), J(plan), J(resultA), J(rework), J(resultA), J(rework), J(split)], { max_attempts: 4, max_same_failure: 2, auto_split_on_failure: true })
  await h.coordinator.expert({ mission_id: h.id, node_id: 'T1' }, h.exec)
  await runStage(h, 'review', { node_id: 'T1' })
  await h.coordinator.expert({ mission_id: h.id, node_id: 'T1' }, h.exec)
  const splitResult = await runStage(h, 'review', { node_id: 'T1' })
  assert.equal(splitResult.data.htn_split.node, 'T1')
  assert.deepEqual(splitResult.data.htn_split.children, ['T1-1', 'T1-2'])
  const t1 = splitResult.data.nodes.find(n => n.id === 'T1')
  assert.match(t1.title, /^整合：/)
  assert.deepEqual([...t1.depends_on].sort(), ['T1-1', 'T1-2'])
  assert.equal(splitResult.data.nodes.find(n => n.id === 'T1-1').status, 'pending')
  assert.equal(splitResult.data.nodes.find(n => n.id === 'T1-2').status, 'pending')
})

test('单次尝试硬超时：角色不响应取消也会在预算到达后返回超时错误', async () => {
  const h = await fakeCtx(['PENDING'])
  const role = IS_ZONGCAI ? team.leader : team.expert
  const timeoutCode = IS_ZONGCAI ? 'ZONGCAI_EN_ROLE_TIMEOUT' : 'TEZHAN_ROLE_TIMEOUT'
  await assert.rejects(() => h.coordinator.callRole(role, { label: 'timeout', prompt: 'x', parent: {}, signal: new AbortController().signal, timeoutMs: 25 }), error => error.code === timeoutCode)
  assert.equal(h.activations.length, 1)
})

test('Hedged request：关键节点主调用变慢时启动备份，先完成者胜出并取消另一个', async () => {
  const h = await fakeCtx(['PENDING', J(resultA)])
  const role = IS_ZONGCAI ? team.leader : team.expert
  const signal = new AbortController().signal
  const out = await h.coordinator.callRoleHedged(role, role, { label: 'hedge', prompt: 'x', parent: {}, signal, runSignal: signal, timeoutMs: 5000 }, 20, signal)
  assert.equal(out.source, 'hedge')
  assert.equal(out.text, J(resultA))
  assert.equal(h.activations.length, 2)
})

test('AIMD 限流器：成功逐步加窗，429 乘性降窗并进入冷却', () => {
  let now = 0
  const limiter = new AdaptiveLimiter({ min: 1, max: 4, initial: 2, additiveEvery: 2, throttleCooldownMs: 1000, now: () => now })
  assert.equal(limiter.limit(), 2)
  limiter.onSuccess(100)
  assert.equal(limiter.limit(), 2)
  limiter.onSuccess(100)
  assert.equal(limiter.limit(), 3)
  limiter.onThrottle({ retryAfterMs: 500 })
  assert.equal(limiter.limit(), 1)
  limiter.onSuccess(100)
  assert.equal(limiter.limit(), 1, 'cooldown 内不应恢复')
  now = 600
  limiter.onSuccess(100)
  assert.equal(limiter.limit(), 1)
  limiter.onSuccess(100)
  assert.equal(limiter.limit(), 2)
  assert.ok(throttleInfo(new Error('HTTP 429 too many requests')))
  assert.equal(throttleInfo(new Error('invalid model route')), null)
})

test('成功级联路由使用 UCB bandit：尝试过的臂会探索未尝试臂', () => {
  let stats = ensureRouteStats(null, 2)
  assert.equal(selectBanditArm(stats, 2, 0), 0)
  stats = recordBanditPull(stats, 2, 0, 1)
  assert.equal(selectBanditArm(stats, 2, 0), 1)
})

test('SPRT/低成本预筛：低分平台与明显无法完成可在完整复核前停止', () => {
  const low = { reviews: [{ score: 50 }, { score: 55 }, { score: 58 }] }
  assert.equal(lowScorePlateau(low, { threshold: 60, count: 3 }), true)
  assert.equal(lowScorePlateau({ reviews: [{ score: 80 }, { score: 55 }, { score: 58 }] }, { threshold: 60, count: 3 }), false)
  assert.equal(searchSaturated({ search_history: [{ observed: true, novelty: 0 }, { observed: true, novelty: 0 }] }, { window: 2 }), true)
  assert.equal(cheapReviewScreen(resultA), null)
  assert.equal(cheapReviewScreen({ completion_status: 'cannot_complete', data_gaps: [{ gap: '无数据' }] }).decision, 'incomplete')
})

test('cheap review screen 默认启用：cannot_complete 不消耗完整复核调用', async () => {
  const cannot = { summary: '关键数据不可得', content: '无法获得核心数据', completion_status: 'cannot_complete', data_gaps: [{ gap: '关键数据', why_unavailable: '来源未披露', impact: '无法建模' }] }
  const h = await readyTask([J(triage), J(plan), J(cannot)], { cheap_review_screen: true })
  await h.coordinator.expert({ mission_id: h.id, node_id: 'T1' }, h.exec)
  const before = h.activations.length
  const screened = await runStage(h, 'review', { node_id: 'T1' })
  assert.equal(h.activations.length, before)
  assert.equal(screened.data.nodes.find(n => n.id === 'T1').status, 'incomplete')
  assert.equal(screened.data.nodes.find(n => n.id === 'T1').incomplete_code, 'cheap_screen_cannot_complete')
})

test('顺序低质量早停：不同缺陷但连续低分，第三次复核后停止原样重跑', async () => {
  const r1 = { ...rework, score: 50, defects: ['缺陷甲'], required_changes: ['改甲'] }
  const r2 = { ...rework, score: 55, defects: ['缺陷乙'], required_changes: ['改乙'] }
  const r3 = { ...rework, score: 58, defects: ['缺陷丙'], required_changes: ['改丙'] }
  const h = await readyTask([J(triage), J(plan), J(resultA), J(r1), J(resultA), J(r2), J(resultA), J(r3)], { max_attempts: 4, max_same_failure: 0, max_low_score_reviews: 3 })
  for (let i = 0; i < 3; i++) {
    await h.coordinator.expert({ mission_id: h.id, node_id: 'T1' }, h.exec)
    if (i < 2) await runStage(h, 'review', { node_id: 'T1' })
  }
  const stopped = await runStage(h, 'review', { node_id: 'T1' })
  const node = stopped.data.nodes.find(n => n.id === 'T1')
  assert.equal(node.status, 'incomplete')
  assert.equal(node.incomplete_code, 'low_score_plateau')
})

test('VOI 搜索饱和：连续两次检索无新增缓存条目后停止继续搜索', async () => {
  const gapResult = { ...resultA, completion_status: 'completed_with_gaps', data_gaps: [{ gap: '关键数据缺口', why_unavailable: '公开来源未披露', impact: '结论有限' }] }
  const r1 = { ...rework, score: 70, defects: ['缺口甲'], required_changes: ['补甲'] }
  const r2 = { ...rework, score: 70, defects: ['缺口乙'], required_changes: ['补乙'] }
  const r3 = { ...rework, score: 70, defects: ['缺口丙'], required_changes: ['补丙'] }
  const h = await readyTask([J(triage), J(plan), J(gapResult), J(r1), J(gapResult), J(r2), J(gapResult), J(r3)], { max_attempts: 4, max_same_failure: 0, max_gap_reworks: 3, max_low_score_reviews: 0 })
  for (let i = 0; i < 3; i++) {
    await h.coordinator.expert({ mission_id: h.id, node_id: 'T1' }, h.exec)
    if (i < 2) await runStage(h, 'review', { node_id: 'T1' })
  }
  const stopped = await runStage(h, 'review', { node_id: 'T1' })
  const node = stopped.data.nodes.find(n => n.id === 'T1')
  assert.equal(node.status, 'incomplete')
  assert.equal(node.incomplete_code, 'search_saturation')
})

const GB = 1024 ** 3
function autoState({ id = 'auto', title = '市场调研', task = '检索文献和证据并形成调研报告', topology = 'parallel_dag', options = {}, count = 4 } = {}) {
  const nodes = {}
  for (let i = 1; i <= count; i++) nodes[`T${i}`] = { id: `T${i}`, title: task.slice(0, 20), task, deliverable: '报告', estimated_minutes: 30, depends_on: [], acceptance_criteria: ['有证据'] }
  return {
    id, mission: { title, background: task, objective: task, deliverables: ['报告'], acceptance_criteria: ['有证据'] },
    triage: { topology }, plan: { strategy: task, optimization: { topology }, nodes: Object.values(nodes) }, nodes,
    options: { max_parallel: 'auto', auto_ceiling: 6, provider_default_limit: 2, provider_limits: {}, ...options },
  }
}

test('自动并发画像：单就绪=1，同 provider 未知=2，多 provider 可到4，显式 provider 配额可到4', () => {
  const sample = { logical_cpus: 8, cpu_percent: 20, free_mem_ratio: 0.8, total_mem_bytes: 16 * GB, free_mem_bytes: 12.8 * GB, sampled_at: '2026-12-30T00:00:00.000Z' }
  const manager = new AutoConcurrencyManager({ sampler: { sample: () => sample }, rateControl: { throttleCooldownMs: 0 } })
  const one = manager.decide({ state: autoState({ id: 'one', count: 1 }), ordered: [{ id: 'T1', provider: 'p' }], remaining: 6 })
  assert.equal(one.selected.length, 1); assert.equal(one.decision.initial_target, 1)
  const same = manager.decide({ state: autoState({ id: 'same' }), ordered: ['T1', 'T2', 'T3', 'T4'].map(id => ({ id, provider: 'p' })), remaining: 6 })
  assert.equal(same.decision.task_profile.kind, 'research')
  assert.equal(same.decision.initial_target, 2); assert.equal(same.selected.length, 2)
  const multi = manager.decide({ state: autoState({ id: 'multi' }), ordered: ['T1', 'T2', 'T3', 'T4'].map((id, i) => ({ id, provider: i % 2 ? 'p2' : 'p1' })), remaining: 6 })
  assert.equal(multi.decision.initial_target, 4); assert.equal(multi.selected.length, 4)
  assert.deepEqual(multi.decision.provider_limits, { p1: 2, p2: 2 })
  const configured = manager.decide({ state: autoState({ id: 'configured', options: { provider_limits: { pconf: 4 } } }), ordered: ['T1', 'T2', 'T3', 'T4'].map(id => ({ id, provider: 'pconf' })), remaining: 6 })
  assert.equal(configured.decision.initial_target, 4); assert.equal(configured.selected.length, 4)
  const fromProfile = profileTask(autoState({ id: 'linear', topology: 'linear' }))
  assert.equal(fromProfile.suggestion, 1)
})

test('硬件护栏：本地重任务受 CPU/内存限制，远程调研不按核数线性放大，其他任务会折减', () => {
  const heavy = autoState({ id: 'heavy', title: 'OCR 与 CAE 仿真', task: '本地 OCR 识别并运行 Python CAE 仿真计算' })
  const profile = profileTask(heavy)
  assert.equal(profile.kind, 'local_heavy'); assert.equal(profile.hardware_sensitive, true)
  const low = hardwareGuard(profile, { logical_cpus: 2, cpu_percent: 85, free_mem_ratio: 0.1, total_mem_bytes: 8 * GB }, 0)
  assert.equal(low.slots, 1)
  const normal = hardwareGuard(profile, { logical_cpus: 8, cpu_percent: 10, free_mem_ratio: 0.8, total_mem_bytes: 16 * GB }, 1)
  assert.equal(normal.slots, 2)
  const remote = hardwareGuard(profileTask(autoState({ id: 'remote' })), { logical_cpus: 16, cpu_percent: 10, free_mem_ratio: 0.8, total_mem_bytes: 32 * GB }, 0)
  assert.equal(remote.slots, 4)
})

test('provider 级 AIMD：同一 provider 429 降窗，不同 provider 不受影响，重启可从任务档案恢复', () => {
  const sample = { logical_cpus: 8, cpu_percent: 20, free_mem_ratio: 0.8, total_mem_bytes: 16 * GB, free_mem_bytes: 12.8 * GB, sampled_at: '2026-12-30T00:00:00.000Z' }
  const manager = new AutoConcurrencyManager({ sampler: { sample: () => sample }, rateControl: { throttleCooldownMs: 0 } })
  const state = autoState({ id: 'provider' })
  manager.decide({ state, ordered: [{ id: 'T1', provider: 'p1' }, { id: 'T2', provider: 'p2' }], remaining: 6 })
  assert.equal(state.concurrency.global_window.limit, 2)
  assert.equal(state.concurrency.provider_windows.p1.limit, 2)
  manager.observe(state, { node_id: 'T1', provider: 'p1', throttled: true, latency_ms: 200 })
  assert.equal(state.concurrency.global_window.limit, 1)
  assert.equal(state.concurrency.provider_windows.p1.limit, 1)
  assert.equal(state.concurrency.provider_windows.p2.limit, 2)
  for (let i = 0; i < 4; i++) manager.observe(state, { node_id: 'T1', provider: 'p1', success: true, latency_ms: 100 })
  assert.equal(state.concurrency.global_window.limit, 2)
  assert.equal(state.concurrency.provider_windows.p1.limit, 2)
  for (let i = 0; i < 4; i++) manager.observe(state, { node_id: 'T2', provider: 'p2', success: true, latency_ms: 100 })
  assert.equal(state.concurrency.global_window.limit, 3)
  assert.equal(state.concurrency.provider_windows.p2.limit, 3)
  assert.equal(state.concurrency.provider_windows.p1.limit, 2)
  assert.equal(state.concurrency.last_feedback.throttled, false)
  const other = autoState({ id: 'provider-other' })
  const shared = manager.decide({ state: other, ordered: [{ id: 'T1', provider: 'p2' }], remaining: 6 })
  assert.equal(shared.provider_limits.p2, 3, '同一进程内其他任务的同 provider 应共享窗口')
  const restarted = new AutoConcurrencyManager({ sampler: { sample: () => sample }, rateControl: { throttleCooldownMs: 0 } })
  restarted.decide({ state, ordered: [{ id: 'T1', provider: 'p1' }, { id: 'T2', provider: 'p2' }], remaining: 6 })
  assert.equal(state.concurrency.global_window.limit, 3)
  assert.equal(state.concurrency.provider_windows.p2.limit, 3)
})

test('advance 自动模式：默认 auto 写入决策，节点档案记录 provider、延迟、429 标记和窗口快照', async () => {
  const sample = { logical_cpus: 8, cpu_percent: 20, free_mem_ratio: 0.8, total_mem_bytes: 16 * GB, free_mem_bytes: 12.8 * GB, sampled_at: '2026-12-30T00:00:00.000Z' }
  const manager = new AutoConcurrencyManager({ sampler: { sample: () => sample }, rateControl: { throttleCooldownMs: 0 } })
  const d1 = Promise.withResolvers(), d2 = Promise.withResolvers()
  const h = await readyTask([J(triage), J(plan), { wait: d1.promise, value: J(resultA) }, { wait: d2.promise, value: J(resultB) }, J(pass), J(pass), J(resultC), J(pass)], {}, { concurrencyManager: manager })
  const running = h.coordinator.advance({ mission_id: h.id, max_steps: 10 }, h.exec)
  await until(() => h.activations.length === 4, '自动模式没有同时启动两个就绪节点')
  const during = (await h.coordinator.status({ mission_id: h.id }, h.exec)).data
  assert.equal(during.concurrency.mode, 'auto')
  assert.equal(during.concurrency.decision.initial_target, 2)
  assert.equal(during.concurrency.decision.hard_cap, 6)
  assert.deepEqual(during.concurrency.decision.provider_counts, { 'provider-x': 2 })
  d1.resolve(); d2.resolve()
  const moved = await running
  assert.equal(moved.data.status, 'ready_for_adjudication')
  const saved = (await h.coordinator.loadForExec({ mission_id: h.id }, h.exec)).state
  const t1 = saved.nodes.T1
  assert.equal(t1.last_attempt_metrics.provider, 'provider-x')
  assert.equal(t1.last_attempt_metrics.throttled, false)
  assert.equal(typeof t1.last_attempt_metrics.duration_ms, 'number')
  assert.equal(typeof t1.last_attempt_metrics.concurrency_after.global_limit, 'number')
  assert.equal(typeof t1.last_attempt_metrics.concurrency_after.provider_limit, 'number')
  assert.ok(saved.concurrency.global_window.limit >= 2)
  assert.ok(saved.concurrency.provider_windows['provider-x'])
})

test('429 反馈落盘：transport-throttle 回滚尝试但保留节点延迟/429 标记，并降低 provider 与全局窗口', async () => {
  const sample = { logical_cpus: 8, cpu_percent: 20, free_mem_ratio: 0.8, total_mem_bytes: 16 * GB, free_mem_bytes: 12.8 * GB, sampled_at: '2026-12-30T00:00:00.000Z' }
  const manager = new AutoConcurrencyManager({ sampler: { sample: () => sample }, rateControl: { throttleCooldownMs: 0 } })
  const h = await readyTask([J(triage), J(plan), new Error('HTTP 429 too many requests'), new Error('HTTP 429 too many requests')], { max_parallel: 'auto' }, { concurrencyManager: manager })
  const selection = await h.coordinator.selectAutoConcurrentNodes({ mission_id: h.id, ordered_ids: ['T1', 'T2'], remaining_steps: 6 }, h.exec)
  assert.deepEqual(selection.selected, ['T1', 'T2'])
  const batch = await h.coordinator.dispatchExpertBatch({ mission_id: h.id, node_ids: ['T1', 'T2'] }, h.exec)
  assert.equal(batch.data.auto_batch.failed, 2)
  const saved = (await h.coordinator.loadForExec({ mission_id: h.id }, h.exec)).state
  for (const id of ['T1', 'T2']) {
    const node = saved.nodes[id]
    assert.equal(node.attempts, 0, '429 是 transport 失败，不消耗有效尝试')
    assert.equal(node.last_attempt_metrics.throttled, true)
    assert.equal(node.last_attempt_metrics.provider, 'provider-x')
    assert.equal(node.last_attempt_metrics.concurrency_after.global_limit, 1)
    assert.equal(node.last_attempt_metrics.concurrency_after.provider_limit, 1)
  }
  assert.equal(saved.concurrency.global_window.limit, 1)
  assert.equal(saved.concurrency.provider_windows['provider-x'].limit, 1)
})
