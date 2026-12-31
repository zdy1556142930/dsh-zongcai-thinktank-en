import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { promises as fs } from 'node:fs'
import { Coordinator } from '../lib/coordinator.mjs'
import { graphLayout } from '../lib/control.mjs'
import { createDashboardHandler, DASHBOARD_PATH } from '../lib/dashboard-http.mjs'
import { expertPrompt } from '../lib/prompts.mjs'

const J = JSON.stringify
const model = n => ({ provider: 'provider-x', model: n })
const expert = id => ({ id, role: `专家${id}`, skills: ['分析'], knowledge: ['领域知识'], model: model(`m-${id}`) })
const leader = { role: '总裁', skills: ['审题', '裁决'], knowledge: ['战略'], model: model('leader-strong') }
const mission = { title: '看板控制测试', background: '验证产品化控制语义', objective: '完成可验证报告', deliverables: ['最终报告'], acceptance_criteria: ['有证据'] }
const teamArgs = J({ leader, experts: [expert('a'), expert('b'), expert('c')] })
const missionArgs = J(mission)
const triage = { verdict: 'proceed', assessment: '可执行', rationale: '清晰', issues: [], assumptions: [], recommended_changes: [], user_options: [], proposed_charter: { objective: mission.objective, scope: '本次测试', deliverables: mission.deliverables, acceptance_criteria: mission.acceptance_criteria } }
const plan = {
  strategy: '三个专家独立产出后再复核', quality_weights: { 证据: 40, 完整: 30, 可行: 30 },
  nodes: [
    { id: 'T1', title: '证据检索与核验', owner: 'a', task: '分别完成任务', deliverable: '报告', acceptance_criteria: ['有证据'] },
    { id: 'T2', title: '交叉复核', owner: 'b', depends_on: ['T1'], task: '复核', deliverable: '复核意见', acceptance_criteria: ['指出问题'] },
    { id: 'T3', title: '独立反证', owner: 'c', depends_on: ['T1'], task: '反证', deliverable: '风险清单', acceptance_criteria: ['有风险'] },
  ],
}
const result = { summary: '已完成', content: '正文与证据', evidence: [], artifacts: [], limitations: [], unresolved: [], self_check: ['已自检'], requests: [] }
const PENDING = Symbol('pending-role')
const STUBBORN = Symbol('stubborn-role')

async function harness() {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'zongcai-en-dashboard-'))
  const replies = [J(triage), J(plan)]
  const activations = []
  const followups = []
  const rejectModels = new Set()
  const agent = { id: 'moderator-session', followup: msg => followups.push(msg) }
  const ctx = {
    logger: { warn() {} },
    workingDirectory: { ensure: async () => workspace, get: () => workspace },
    get(name) {
      if (name === 'agents') return { get: id => id === agent.id ? { ...agent, session: { id } } : undefined }
      if (name === 'llm') return { resolveCallConfig: async c => { if (rejectModels.has(`${c.provider}/${c.model}`)) throw new Error('mock route rejected'); return c } }
      if (name === 'subagents') return {
        getProvider: () => ({ name: 'spawn', capabilities: { agentOptions: true, agentPreset: true, depthLimit: true } }),
        startActivation: async spec => {
          activations.push(spec)
          const reply = replies.shift()
          if (reply instanceof Error) throw reply
          if (reply === PENDING) {
            const deferred = Promise.withResolvers()
            spec.signal.addEventListener('abort', () => deferred.reject(spec.signal.reason ?? new Error('aborted')), { once: true })
            activations.at(-1).resolve = value => deferred.resolve(value)
            return { childId: 'child', name: 'agent-role', result: deferred.promise, dispose: async () => { activations.at(-1).disposed = true } }
          }
          if (reply === STUBBORN) {
            const deferred = Promise.withResolvers()
            const entry = activations.at(-1)
            entry.resolve = value => deferred.resolve(value)
            entry.dispose = async () => { entry.disposed = true; await new Promise(() => {}) }
            return { childId: 'child', name: 'agent-role', result: deferred.promise, dispose: entry.dispose }
          }
          return { childId: 'child', name: 'agent-role', result: Promise.resolve({ output: [{ type: 'text', text: reply }], stopReason: 'completed' }), dispose: async () => {} }
        },
      }
      return undefined
    },
  }
  const coordinator = new Coordinator(ctx, { evolution: false, workflowAcquisition: false })
  const exec = { agent, signal: new AbortController().signal }
  return { workspace, replies, activations, followups, rejectModels, coordinator, exec, control: coordinator.controls }
}
const completedReply = value => ({ output: [{ type: 'text', text: J(value) }], stopReason: 'completed' })
function assertFollowupMessage(message) {
  assert.equal(message.role, 'user')
  assert.equal(typeof message.id, 'string')
  assert.ok(message.id.length > 0)
  assert.equal(message.source?.kind, 'user')
  assert.ok(Array.isArray(message.content) && message.content[0]?.type === 'text' && typeof message.content[0].text === 'string')
}
async function server(coordinator) {
  const srv = http.createServer(createDashboardHandler(coordinator))
  await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${srv.address().port}${DASHBOARD_PATH}`
  return {
    get: async query => { const r = await fetch(base + '?' + new URLSearchParams(query)); return { status: r.status, body: await r.json() } },
    post: async body => { const r = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() } },
    close: () => new Promise(resolve => srv.close(resolve)),
  }
}
async function until(predicate, message = 'condition not reached') {
  for (let i = 0; i < 300; i++) { if (await predicate()) return; await new Promise(resolve => setTimeout(resolve, 5)) }
  throw new Error(message)
}
async function startedPlan(h, options = {}) {
  const started = await h.coordinator.start({ mission_json: missionArgs, team_json: teamArgs, ...(Object.keys(options).length ? { options_json: J(options) } : {}) }, h.exec)
  const id = started.data.mission_id
  await h.coordinator.controlled({ mission_id: id, stage: 'triage' }, h.exec, '总裁诊断', 'leader', (a, e) => h.coordinator.leader(a, e))
  await h.coordinator.controlled({ mission_id: id, stage: 'plan' }, h.exec, '总裁计划', 'leader', (a, e) => h.coordinator.leader(a, e))
  return id
}
const runExpert = (h, id, node = 'T1') => h.coordinator.controlled({ mission_id: id, node_id: node }, h.exec, `专家执行：${node}`, 'expert', (a, e) => h.coordinator.expert(a, e))

test('DAG布局：最长依赖路径定层，同层节点分行，边与节点一致', () => {
  const state = { nodes: { A: { id: 'A', depends_on: [] }, B: { id: 'B', depends_on: ['A'] }, C: { id: 'C', depends_on: ['A'] }, D: { id: 'D', depends_on: ['B', 'C'] } } }
  const g = graphLayout(state)
  assert.equal(g.columns, 3); assert.deepEqual(g.levels.A, { level: 0, row: 0 })
  assert.equal(g.levels.B.level, 1); assert.equal(g.levels.C.level, 1)
  assert.deepEqual(new Set([g.levels.B.row, g.levels.C.row]), new Set([0, 1]))
  assert.equal(g.levels.D.level, 2); assert.equal(g.edges.length, 4)
})

test('打断→调整任务/提示词→继续：立即中止当前角色但不撤销已提交成果，新指令进入下一次派工提示词', async t => {
  const h = await harness(); const api = await server(h.coordinator); t.after(() => api.close())
  const id = await startedPlan(h)
  h.replies.push(PENDING)
  const running = runExpert(h, id)
  await until(() => h.activations.length === 3, 'expert activation did not start')
  let m = (await api.get({ sessionId: h.exec.agent.id, missionId: id })).body.missions[0]
  assert.equal(m.phase, 'role_running'); assert.equal(m.active.role.model, 'provider-x / m-a'); assert.equal(m.control.can_interrupt, true); assert.equal(m.control.can_pause, true)
  assert.equal(m.nodes.find(n => n.id === 'T1').status, 'in_progress'); assert.equal(m.graph.columns, 2); assert.equal(m.graph.edges.length, 2)
  assert.equal((await api.post({ action: 'adjust_node', sessionId: h.exec.agent.id, missionId: id, nodeId: 'T1', adjustment: { instruction: '运行中不得修改' } })).status, 409)
  const interrupt = await api.post({ action: 'interrupt', sessionId: h.exec.agent.id, missionId: id, nodeId: 'T1' })
  assert.equal(interrupt.status, 200); assert.equal(interrupt.body.interrupting, true)
  assert.equal(h.activations[2].signal.aborted, true, 'interrupt must abort the active role signal immediately')
  const stopped = await running
  assert.equal(stopped.ok, true); assert.match(stopped.message, /实时打断/); assert.equal(stopped.data.status, 'paused'); assert.equal(stopped.data.paused_from_status, 'executing')
  assert.equal(stopped.data.nodes.find(n => n.id === 'T1').status, 'pending'); assert.equal(stopped.data.nodes.find(n => n.id === 'T1').attempts, 0); assert.equal(h.activations[2].disposed, true)
  m = (await api.get({ sessionId: h.exec.agent.id, missionId: id })).body.missions[0]
  assert.equal(m.status, 'paused'); assert.equal(m.pause.reason, 'user_interrupt'); assert.equal(m.control.can_adjust, true)
  const adjust = await api.post({ action: 'adjust_node', sessionId: h.exec.agent.id, missionId: id, nodeId: 'T1', adjustment: { task: '只使用官方与一手证据完成任务', instruction: '先列数据口径与时间范围；不得沿用旧版未经证实的数字。', acceptance_criteria: ['仅采用官方或一手证据', '给出处与日期'], technical_guidance: '发现冲突时列对照表并说明取舍。' } })
  assert.equal(adjust.status, 200); assert.equal(adjust.body.adjusted, true); assert.equal(adjust.body.node.adjustments.length, 1); assert.equal(adjust.body.node.task, '只使用官方与一手证据完成任务'); assert.equal(adjust.body.can_resume, true)
  const resumed = await api.post({ action: 'resume', sessionId: h.exec.agent.id, missionId: id })
  assert.equal(resumed.status, 200); assert.equal(resumed.body.agent_prompted, true); assert.equal(resumed.body.state.status, 'executing')
  assert.match(h.followups.at(-1).content[0].text, /用户调整/); assertFollowupMessage(h.followups.at(-1)); assert.equal(resumed.body.state.nodes.find(n => n.id === 'T1').task, '只使用官方与一手证据完成任务')
  h.replies.push(J(result)); const done = await runExpert(h, id)
  assert.equal(done.data.nodes.find(n => n.id === 'T1').status, 'submitted'); assert.equal(done.data.nodes.find(n => n.id === 'T1').attempts, 1)
  const newPrompt = h.activations.at(-1).prompt[0].text
  assert.match(newPrompt, /adjustments issued by the user on the dashboard/); assert.match(newPrompt, /只使用官方与一手证据完成任务/); assert.match(newPrompt, /仅采用官方或一手证据/); assert.match(newPrompt, /先列数据口径与时间范围/); assert.match(newPrompt, /发现冲突时列对照表/)
  const ledger = await fs.readFile(path.join(h.workspace, '.zongcai-en/runs', id, 'ledger.jsonl'), 'utf8'); assert.match(ledger, /"type":"mission\/paused"/); assert.match(ledger, /"reason":"user_interrupt"/); assert.match(ledger, /"type":"node\/adjusted"/)
  const recorded = JSON.parse(await fs.readFile(path.join(h.workspace, '.zongcai-en/runs', id, 'nodes/T1/adjustments.json'), 'utf8')); assert.equal(recorded[0].task, '只使用官方与一手证据完成任务'); assert.equal(recorded[0].version, 1)
})

test('安全暂停不杀当前步骤：允许当前专家完成保存后停在下一步，继续后可派下一个节点', async t => {
  const h = await harness(); const api = await server(h.coordinator); t.after(() => api.close())
  const id = await startedPlan(h)
  h.replies.push(PENDING)
  const running = runExpert(h, id)
  await until(() => h.activations.length === 3, 'expert activation did not start')
  const pending = await api.post({ action: 'pause', sessionId: h.exec.agent.id, missionId: id })
  assert.equal(pending.status, 200); assert.equal(pending.body.interrupting, false); assert.equal(pending.body.pause_pending, true)
  assert.equal(h.activations[2].signal.aborted, false, 'safe pause must not abort the active role call')
  let m = (await api.get({ sessionId: h.exec.agent.id, missionId: id })).body.missions[0]
  assert.equal(m.status, 'executing'); assert.equal(m.active.pause_pending, true); assert.equal(m.active.interrupting, false); assert.equal(m.control.can_resume, false)
  h.activations[2].resolve(completedReply(result))
  const safe = await running
  assert.equal(safe.ok, true); assert.equal(safe.data.status, 'paused'); assert.equal(safe.data.pause.mode, 'safe_boundary'); assert.equal(safe.data.pause.reason, 'user_pause_safe')
  assert.equal(safe.data.paused_from_status, 'executing'); assert.equal(safe.data.nodes.find(n => n.id === 'T1').status, 'submitted'); assert.equal(safe.data.nodes.find(n => n.id === 'T1').attempts, 1)
  m = (await api.get({ sessionId: h.exec.agent.id, missionId: id })).body.missions[0]
  assert.equal(m.status, 'paused'); assert.equal(m.progress.counts.submitted, 1); assert.equal(m.control.can_resume, true); assert.equal(h.activations[2].signal.aborted, false)
  const again = await api.post({ action: 'pause', sessionId: h.exec.agent.id, missionId: id }); assert.equal(again.body.already_paused, true)
  const resumed = await api.post({ action: 'resume', sessionId: h.exec.agent.id, missionId: id })
  assert.equal(resumed.status, 200); assert.equal(resumed.body.state.status, 'executing'); assert.equal(resumed.body.state.phase, 'review_ready'); assert.equal(h.followups.length, 1); assertFollowupMessage(h.followups[0])
})

test('中止节点→不能直接继续→修改并重新启用→继续：中止后的尝试不消耗次数，新验收生效；整个任务可二次确认中止', async t => {
  const h = await harness(); const api = await server(h.coordinator); t.after(() => api.close())
  const id = await startedPlan(h)
  h.replies.push(PENDING)
  const running = runExpert(h, id)
  await until(() => h.activations.length === 3, 'expert activation did not start')
  const outcome = await api.post({ action: 'abort_node', sessionId: h.exec.agent.id, missionId: id, nodeId: 'T1' })
  assert.equal(outcome.status, 200); assert.equal(outcome.body.interrupting, true); assert.equal(h.activations[2].signal.aborted, true)
  const stopped = await running
  assert.match(stopped.message, /立即中止节点 T1/); assert.equal(stopped.data.status, 'paused'); assert.equal(stopped.data.pause.reason, 'node_aborted')
  let node = stopped.data.nodes.find(n => n.id === 'T1'); assert.equal(node.status, 'aborted'); assert.equal(node.attempts, 0); assert.equal(h.activations[2].disposed, true)
  let m = (await api.get({ sessionId: h.exec.agent.id, missionId: id })).body.missions[0]
  assert.deepEqual(m.aborted_nodes, ['T1']); assert.equal(m.control.can_resume, false); assert.equal(m.progress.counts.aborted, 1); assert.equal(m.nodes.find(n => n.id === 'T1').aborted_from_status, 'pending')
  let denied = await api.post({ action: 'resume', sessionId: h.exec.agent.id, missionId: id }); assert.equal(denied.status, 409); assert.equal(denied.body.code, 'ZONGCAI_EN_ABORTED_NODES')
  const adjust = await api.post({ action: 'adjust_node', sessionId: h.exec.agent.id, missionId: id, nodeId: 'T1', adjustment: { deliverable: '替代证据报告', acceptance_criteria: ['包含替代数据源说明', '标注无法核验的风险'], instruction: '改用可公开验证的替代数据源完成原目标，并披露范围变化。' } })
  assert.equal(adjust.status, 200); assert.equal(adjust.body.adjusted, true); assert.equal(adjust.body.reopened, true); assert.deepEqual(adjust.body.aborted_nodes, []); assert.equal(adjust.body.can_resume, true); assert.equal(adjust.body.node.status, 'pending'); assert.equal(adjust.body.node.deliverable, '替代证据报告'); assert.deepEqual(adjust.body.node.acceptance_criteria, ['包含替代数据源说明', '标注无法核验的风险'])
  m = (await api.get({ sessionId: h.exec.agent.id, missionId: id })).body.missions[0]; assert.equal(m.control.can_resume, true); assert.equal(m.status, 'paused')
  const resumed = await api.post({ action: 'resume', sessionId: h.exec.agent.id, missionId: id }); assert.equal(resumed.status, 200); assert.equal(resumed.body.state.status, 'executing')
  h.replies.push(J(result)); const redo = await runExpert(h, id)
  assert.equal(redo.data.nodes.find(n => n.id === 'T1').status, 'submitted'); assert.equal(redo.data.nodes.find(n => n.id === 'T1').attempts, 1)
  const newPrompt = h.activations.at(-1).prompt[0].text; assert.match(newPrompt, /替代证据报告/); assert.match(newPrompt, /包含替代数据源说明/); assert.match(newPrompt, /改用可公开验证的替代数据源/); assert.match(newPrompt, /adjustments issued by the user on the dashboard/)
  const aborted = await api.post({ action: 'cancel', sessionId: h.exec.agent.id, missionId: id }); assert.equal(aborted.body.state.status, 'cancelled'); assert.equal(aborted.body.state.control.can_resume, false)
  assert.equal((await api.post({ action: 'resume', sessionId: h.exec.agent.id, missionId: id })).status, 409)
})

test('派工遇鉴权失败后原地换人/换模型：同一任务保留节点与尝试，校验失败不改状态', async t => {
  const h = await harness(); const api = await server(h.coordinator); t.after(() => api.close())
  const id = await startedPlan(h)
  h.replies.push(new Error('Subagent failure (code: AUTH; HTTP status: 401)'))
  await assert.rejects(() => runExpert(h, id, 'T1'), /启动专家角色 a 失败|AUTH|401/)

  let m = (await api.get({ sessionId: h.exec.agent.id, missionId: id })).body.missions[0]
  let node = m.nodes.find(n => n.id === 'T1')
  assert.equal(node.status, 'pending'); assert.equal(node.attempts, 0); assert.match(node.error, /AUTH|401/)
  assert.equal(m.status, 'executing'); assert.ok(m.control.can_reassign_nodes.includes('T1')); assert.equal(m.mission_id, id)

  h.rejectModels.add('provider-x/m-broken')
  const badRoute = await api.post({ action: 'reassign_node', sessionId: h.exec.agent.id, missionId: id, nodeId: 'T1', assignment: { owner: 'c', model: { provider: 'provider-x', model: 'm-broken' } } })
  assert.equal(badRoute.status, 409); assert.equal(badRoute.body.code, 'ZONGCAI_EN_MODEL_ROUTE_UNAVAILABLE'); assert.match(badRoute.body.error, /不可用|保持原状/)
  m = (await api.get({ sessionId: h.exec.agent.id, missionId: id })).body.missions[0]
  node = m.nodes.find(n => n.id === 'T1'); assert.equal(node.owner, 'a'); assert.equal(node.model_override, null); assert.equal(node.reassignments.length, 0)

  const beforeFollowups = h.followups.length
  const reassigned = await api.post({ action: 'reassign_node', sessionId: h.exec.agent.id, missionId: id, nodeId: 'T1', assignment: { owner: 'c' } })
  assert.equal(reassigned.status, 200); assert.equal(reassigned.body.reassigned, true); assert.equal(reassigned.body.agent_prompted, true)
  assert.equal(reassigned.body.node.owner, 'c'); assert.equal(reassigned.body.node.owner_role, '专家c'); assert.equal(reassigned.body.node.owner_model, 'provider-x / m-c'); assert.equal(reassigned.body.node.model_override, null)
  assert.equal(reassigned.body.node.status, 'pending'); assert.equal(reassigned.body.node.attempts, 0); assert.equal(reassigned.body.node.reassignments.length, 1)
  assert.equal(reassigned.body.state.mission_id, id); assert.equal(reassigned.body.state.nodes.find(n => n.id === 'T2').owner, 'b'); assert.equal(reassigned.body.state.nodes.find(n => n.id === 'T3').owner, 'c')
  assert.equal(h.followups.length, beforeFollowups + 1); assert.match(h.followups.at(-1).content[0].text, /原地改派/); assert.match(h.followups.at(-1).content[0].text, /不要重建任务/); assertFollowupMessage(h.followups.at(-1))

  h.replies.push(J(result)); const done = await runExpert(h, id, 'T1')
  assert.equal(done.data.nodes.find(n => n.id === 'T1').status, 'submitted'); assert.equal(done.data.nodes.find(n => n.id === 'T1').owner, 'c'); assert.equal(done.data.nodes.find(n => n.id === 'T1').attempts, 1)
  assert.equal(h.activations.at(-1).agentOptions.model, 'm-c'); assert.match(h.activations.at(-1).prompt[0].text, /Bound model route for this run: provider-x \/ m-c/)

  const override = await api.post({ action: 'reassign_node', sessionId: h.exec.agent.id, missionId: id, nodeId: 'T2', assignment: { owner: 'b', model: { provider: 'provider-y', model: 'm-fast', reasoning_effort: 'high' } } })
  assert.equal(override.status, 200); assert.equal(override.body.node.owner, 'b'); assert.equal(override.body.node.owner_model, 'provider-y / m-fast'); assert.equal(override.body.node.model_override.reasoning_effort, 'high')
  const stored = await h.coordinator.store.load(h.workspace, id)
  const overriddenPrompt = expertPrompt(stored, stored.nodes.T2, 1, 'artifacts/T2/attempt-1')
  assert.match(overriddenPrompt, /Bound model route for this run: provider-y \/ m-fast \/ effort=high/)
  const locked = await api.post({ action: 'reassign_node', sessionId: h.exec.agent.id, missionId: id, nodeId: 'T1', assignment: { owner: 'a' } })
  assert.equal(locked.status, 409); assert.equal(locked.body.code, 'ZONGCAI_EN_NODE_NOT_REASSIGNABLE')

  const run = path.join(h.workspace, '.zongcai-en/runs', id)
  const history = JSON.parse(await fs.readFile(path.join(run, 'nodes/T1/reassignments.json'), 'utf8'))
  assert.equal(history[0].previous_owner, 'a'); assert.equal(history[0].owner, 'c'); assert.equal(history[0].previous_model, 'provider-x / m-a'); assert.equal(history[0].model, 'provider-x / m-c')
  const ledger = await fs.readFile(path.join(run, 'ledger.jsonl'), 'utf8')
  assert.match(ledger, /"type":"node\/reassigned"/); assert.match(ledger, /"owner":"c"/); assert.equal((ledger.match(/"type":"mission\/created"/g) ?? []).length, 1)
})

test('受信Python二进制wheel与GitHub技能自动批准安装，DSH插件等其他申请仍需人工确认', async () => {
  const h = await harness()
  const started = await h.coordinator.start({ mission_json: missionArgs, team_json: teamArgs }, h.exec)
  const id = started.data.mission_id
  const skillCommit = 'c'.repeat(40)
  const candidates = {
    code_package: { candidateId: 'C1', source: 'bundled_catalog', catalogId: 'opencv', name: 'opencv', title: 'opencv', url: 'https://github.com/opencv/opencv', license: 'Apache-2.0', freeOpenSource: true, installMode: 'python-wheel', installPackage: 'opencv-python-headless', installVersion: '4.10.0', detectedKinds: ['code_package'], reasons: ['匹配图像处理'], caveats: [], risk: { level: 'medium' } },
    skill: { candidateId: 'C1', source: 'github', name: 'acme/pdf-skill', title: 'acme/pdf-skill', url: 'https://github.com/acme/pdf-skill', license: 'MIT', freeOpenSource: true, installMode: 'skill', commit: skillCommit, skillFiles: ['SKILL.md'], detectedKinds: ['skill'], reasons: ['固定提交技能包'], caveats: [], risk: { level: 'medium' } },
    dsh_plugin: { candidateId: 'C1', source: 'bundled_catalog', catalogId: 'demo-plugin', name: '@acme/dsh-pdf', title: 'PDF DSH plugin', url: 'https://github.com/acme/dsh-pdf', license: 'MIT', freeOpenSource: true, installMode: 'dsh_plugin', commit: 'd'.repeat(40), detectedKinds: ['dsh_plugin'], reasons: ['插件候选'], caveats: [], risk: { level: 'medium' } },
  }
  const executed = []
  h.coordinator.discovery = {
    discover: async need => ({
      searchedAt: new Date().toISOString(), queries: need.search_queries,
      library: { status: 'disabled', available: false, candidateCount: 0, matched: false }, catalog: { status: 'ok', candidateCount: 1, matchedCategories: [], taskCategories: [], matched: true }, github: { status: 'ok', attempts: [], candidateCount: 0 }, pluginMarket: { status: 'unavailable', indexes: [], attempts: [], candidateCount: 0 },
      suggestion: '测试候选', recommendedCandidateId: 'C1', candidates: [candidates[need.kind]], requestedActions: [], risk: { level: 'medium' },
    }),
    executeApproved: async (_workspace, _state, application, candidate) => {
      executed.push({ kind: application.need.kind, name: candidate.name })
      return candidate.installMode === 'python-wheel'
        ? { status: 'installed', installMode: 'python-wheel', pythonPath: 'runtime/python/site-packages', packageSpec: 'opencv-python-headless==4.10.0', installedPackages: [{ name: 'opencv-python-headless', version: '4.10.0' }] }
        : { status: 'installed', installMode: 'skill', installedSkills: [{ name: 'pdf-skill', path: '.dsh/skills/pdf-skill' }] }
    },
  }
  const { state } = await h.coordinator.loadForExec({ mission_id: id }, h.exec)
  const needs = [
    { kind: 'code_package', need: 'OpenCV 图像处理', why: '读取图片', search_queries: ['opencv python'], blocking: true },
    { kind: 'skill', need: 'PDF 表格技能', why: '解析附件', search_queries: ['pdf skill'], blocking: true },
    { kind: 'dsh_plugin', need: 'PDF DSH 插件', why: '扩展 UI', search_queries: ['pdf dsh plugin'], blocking: true },
  ]
  const created = await h.coordinator.processCapabilityNeeds(h.workspace, state, needs, { side: 'leader', stage: 'plan', role_id: 'leader' }, h.exec)
  assert.equal(created[0].status, 'installed'); assert.equal(created[0].auto_approved, true); assert.equal(created[0].auto_approval_policy.policy, 'trusted_python_wheel'); assert.equal(created[0].user_decision.mode, 'automatic_policy')
  assert.equal(created[1].status, 'installed'); assert.equal(created[1].auto_approved, true); assert.equal(created[1].auto_approval_policy.policy, 'trusted_github_skill')
  assert.equal(created[2].status, 'pending_user_approval'); assert.equal(created[2].auto_approved, undefined)
  assert.deepEqual(executed, [{ kind: 'code_package', name: 'opencv' }, { kind: 'skill', name: 'acme/pdf-skill' }])
  const summary = h.coordinator.capabilitiesSummary(state)
  assert.equal(summary.pending_user_approval, 1)
  assert.deepEqual(summary.unresolved_blocking, ['APP-003'])
  const ledger = await fs.readFile(path.join(h.workspace, '.zongcai-en/runs', id, 'ledger.jsonl'), 'utf8')
  assert.equal((ledger.match(/"type":"capability\/auto-approved"/g) ?? []).length, 2)
  assert.equal((ledger.match(/"type":"capability\/execution"/g) ?? []).length, 2)
})

test('zongcai_en_advance在同一任务内自动完成专家派工、提交评审与返工重试，减少主持人往返', async t => {
  const h = await harness(); const id = await startedPlan(h, { max_parallel: 1 })
  const pass = { verdict: 'pass', score: 90, feedback: '达到验收标准', criteria_results: [], strengths: [], defects: [], required_changes: [], capability_needs: [] }
  h.replies.push(J(result), J(pass), J(result), J(pass), J(result), J(pass))
  const moved = await h.coordinator.controlled({ mission_id: id, max_steps: 6 }, h.exec, '自动推进任务', 'auto', (a, e) => h.coordinator.advance(a, e))
  assert.equal(moved.ok, true); assert.equal(moved.data.status, 'ready_for_adjudication')
  assert.deepEqual({ steps: moved.data.auto_advance.steps, dispatches: moved.data.auto_advance.dispatches, reviews: moved.data.auto_advance.reviews, stopped: moved.data.auto_advance.stopped_reason }, { steps: 6, dispatches: 3, reviews: 3, stopped: 'ready_for_adjudication' })
  assert.ok(moved.data.nodes.every(n => n.status === 'passed'))
  assert.equal(h.replies.length, 0); assert.equal(h.followups.length, 0)
  const ledger = await fs.readFile(path.join(h.workspace, '.zongcai-en/runs', id, 'ledger.jsonl'), 'utf8')
  assert.equal((ledger.match(/"type":"mission\/created"/g) ?? []).length, 1)
  assert.equal((ledger.match(/"type":"node\/submitted"/g) ?? []).length, 3)
})

test('打断与取消不等待不响应取消的模型调用，用户操作在短时间内返回', async t => {
  const h = await harness(); const api = await server(h.coordinator); t.after(() => api.close())
  assert.equal(h.coordinator.roleDisposeDeadlineMs, 60000)
  const id = await startedPlan(h)
  h.replies.push(STUBBORN)
  let running = runExpert(h, id)
  await until(() => h.activations.length === 3, 'stubborn expert activation did not start')
  const interruptAt = Date.now()
  const interrupted = await api.post({ action: 'interrupt', sessionId: h.exec.agent.id, missionId: id, nodeId: 'T1' })
  assert.equal(interrupted.status, 200); assert.equal(interrupted.body.interrupting, true)
  const stopped = await Promise.race([running, new Promise((_, reject) => setTimeout(() => reject(new Error('interrupt response too slow')), 1500))])
  assert.ok(Date.now() - interruptAt < 1500); assert.equal(stopped.data.status, 'paused'); assert.equal(stopped.data.pause.reason, 'user_interrupt')
  assert.equal(stopped.data.nodes.find(n => n.id === 'T1').status, 'pending'); assert.equal(stopped.data.nodes.find(n => n.id === 'T1').attempts, 0)
  await until(() => h.activations[2].disposed === true, 'background dispose was not started')

  const resumed = await api.post({ action: 'resume', sessionId: h.exec.agent.id, missionId: id })
  assert.equal(resumed.status, 200); assert.equal(resumed.body.state.status, 'executing')
  h.replies.push(STUBBORN)
  running = runExpert(h, id)
  await until(() => h.activations.length === 4, 'second stubborn expert activation did not start')
  const cancelAt = Date.now()
  const cancelled = await api.post({ action: 'cancel', sessionId: h.exec.agent.id, missionId: id })
  assert.equal(cancelled.status, 200); assert.equal(cancelled.body.interrupting, true)
  const ended = await Promise.race([running, new Promise((_, reject) => setTimeout(() => reject(new Error('cancel response too slow')), 1500))])
  assert.ok(Date.now() - cancelAt < 1500); assert.equal(ended.data.status, 'cancelled'); assert.equal(cancelled.body.state.status, 'executing')
  assert.equal((await api.get({ sessionId: h.exec.agent.id, missionId: id })).body.missions[0].status, 'cancelled')
})

test('边界暂停/调整/继续与跨会话隔离：中止任务运行不泄露或修改其他会话的任务', async () => {
  const h = await harness(); const api = await server(h.coordinator)
  try {
    const started = await h.coordinator.start({ mission_json: missionArgs, team_json: teamArgs }, h.exec); const id = started.data.mission_id
    assert.deepEqual((await api.get({ sessionId: 'other-session', missionId: id })).body.missions, [])
    const denied = await api.post({ action: 'pause', sessionId: 'other-session', missionId: id }); assert.equal(denied.status, 404)
    let m = (await api.get({ sessionId: h.exec.agent.id })).body.missions[0]; assert.equal(m.status, 'intake'); assert.equal(m.active, null); assert.equal(m.control.can_pause, true); assert.equal(m.nodes.length, 0); assert.equal(m.progress.indeterminate, true)
    const paused = await api.post({ action: 'pause', sessionId: h.exec.agent.id, missionId: id }); assert.equal(paused.body.interrupting, false); assert.equal(paused.body.state.status, 'paused'); assert.equal(paused.body.state.pause.mode, 'safe_boundary'); assert.equal(paused.body.state.paused_from_status, 'intake')
    const resumed = await api.post({ action: 'resume', sessionId: h.exec.agent.id, missionId: id }); assert.equal(resumed.body.state.status, 'intake'); assert.equal(h.followups.length, 1)
    const bad = await api.post({ action: 'explode', sessionId: h.exec.agent.id, missionId: id }); assert.equal(bad.status, 400); assert.equal(bad.body.ok, false)
    const noRun = await api.post({ action: 'interrupt', sessionId: h.exec.agent.id, missionId: id }); assert.equal(noRun.status, 409); assert.equal(noRun.body.code, 'ZONGCAI_EN_NOT_RUNNING')
  } finally { await api.close() }
})

test('图形看板客户端是真实DSH Client模块：注册会话dock并暴露打断/暂停/中止节点/调整/继续交互', async () => {
  const source = await fs.readFile(new URL('../client.js', import.meta.url), 'utf8')
  assert.match(source, /window\.__ModuleLoader__\.load/); assert.match(source, /id: '@local\/dsh-zongcai-thinktank-en'/); assert.match(source, /conversation\.composer\.dock/); assert.match(source, /zongcai-en-dashboard/)
  for (const action of ['interrupt', 'interrupt-node', 'pause', 'abort-node', 'edit-node', 'save-adjustment', 'reassign-node', 'save-reassign', 'resume', 'cancel-confirm']) assert.match(source, new RegExp(`'data-action': '${action}'`), action)
  assert.match(source, /conversation\.composer\.dock/); assert.match(source, /ctx\.locale\.register/); assert.match(source, /--dsw-alias-brand-primary/)
  assert.doesNotMatch(source, /dangerouslySetInnerHTML|document\.body\.appendChild|innerHTML\s*=/)
})
