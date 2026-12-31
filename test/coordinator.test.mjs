import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { promises as fs } from 'node:fs'
import { Coordinator } from '../lib/coordinator.mjs'
import { CapabilityDiscovery, DEFAULT_PYPI_INDEXES } from '../lib/capabilities.mjs'

const J = (x) => JSON.stringify(x)
const model = (name) => ({ provider: 'provider-x', model: name })
const expert = (id) => ({ id, role: `专家${id}`, skills: ['分析'], knowledge: ['领域知识'], model: model(`m-${id}`) })
const leader = { role: '总裁', skills: ['审题', '裁决'], knowledge: ['战略'], model: model('leader-strong') }
const mission = { title: '测试任务', background: '需要严谨比较', objective: '形成一个可验证的最终结论', deliverables: ['最终报告'], acceptance_criteria: ['每个关键结论有证据'] }

async function fakeCtx(replies, userAnswers = [], config = {}) {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'zongcai-test-'))
  const captured = []
  const ctx = {
    logger: { warn() {} },
    workingDirectory: { ensure: async () => workspace },
    userQuestions: { ask: async (q) => {
      captured.push({ kind: 'userQuestions', q })
      if (!userAnswers.length) return { answers: [{ id: q.questions[0].id, selected: [] }] }
      return { answers: [{ id: q.questions[0].id, ...userAnswers.shift() }] }
    } },
    get(name) {
      if (name === 'llm') return {
        resolveCallConfig: async (c) => c,
        listProviders: () => [{ id: 'provider-x', name: 'Provider X' }],
        listModels: async () => [{ id: 'leader-strong', name: 'Leader' }, { id: 'm-a', name: 'A' }],
      }
      if (name === 'subagents') return {
        getProvider: () => ({ name: 'spawn', capabilities: { agentOptions: true, agentPreset: true, depthLimit: true } }),
        startActivation: async (spec) => {
          captured.push({ kind: 'activation', spec })
          const reply = replies.shift()
          if (reply instanceof Error) throw reply
          return { childId: 'child', name: 'agent-1', result: Promise.resolve({ output: [{ type: 'text', text: reply }], stopReason: 'completed' }), dispose: async () => {} }
        },
      }
      return undefined
    },
  }
  const coordinator = new Coordinator(ctx, { evolution: false, workflowAcquisition: false, ...config })
  const exec = { agent: { id: 'moderator-session' }, signal: new AbortController().signal }
  return { ctx, workspace, coordinator, exec, captured }
}

const teamArgs = () => J({ leader, experts: [expert('a'), expert('b'), expert('c')] })

test('完整闭环：三位专家真实分工、总裁逐节点评审、裁决、综合并写出可读文件', async () => {
  const plan = {
    strategy: '先独立完成基础，再交叉复核', quality_weights: { 证据: 40, 完整: 30, 可行性: 30 },
    nodes: [
      { id: 'T1', title: '甲方证据分析', owner: 'a', task: '完成甲部分', deliverable: '分析正文', acceptance_criteria: ['列出至少两条证据'] },
      { id: 'T2', title: '乙方复核', owner: 'b', depends_on: ['T1'], task: '独立复核甲并补充', deliverable: '复核正文', acceptance_criteria: ['指出并修正甲的问题'] },
      { id: 'T3', title: '丙方反方审查', owner: 'c', task: '提出反方风险', deliverable: '风险清单', acceptance_criteria: ['列出风险与应对'] },
    ],
  }
  const triage = { verdict: 'proceed', assessment: '任务明确可执行', rationale: '背景和目标一致', issues: [], assumptions: ['未提供预算，不影响本次分析'], recommended_changes: [], user_options: [], proposed_charter: { objective: mission.objective, scope: '按委托', deliverables: mission.deliverables, acceptance_criteria: mission.acceptance_criteria } }
  const resultA = { summary: 'A得出了基础结论', content: '甲的分析正文：关键结论 A1，有证据。', evidence: [{ claim: 'A1', url: 'https://example.org/a', title: 'Primary A', quote: 'A1 supported' }], artifacts: [], limitations: [], unresolved: [], self_check: ['已核验'], requests: [] }
  const resultB = { summary: 'B复核并补充', content: '复核甲，修正口径并补充 B1。', evidence: [{ claim: 'B1', url: 'https://example.org/b', title: 'Primary B', quote: 'B1 supported' }], artifacts: [], limitations: [], unresolved: [], self_check: ['已交叉核验'], requests: [] }
  const resultC = { summary: 'C提出反方风险', content: '反方风险 C1 与应对。', evidence: [], artifacts: [], limitations: ['仅为定性风险'], unresolved: ['需现实数据验证'], self_check: ['风险有区分'], requests: [] }
  const review = { verdict: 'pass', score: 86, feedback: '达到验收标准', criteria_results: [], strengths: ['有证据'], defects: [], required_changes: [] }
  const adjudication = {
    rubric: [{ dimension: '证据', weight: 40, candidates: [{ source_id: 'T1', score: 80, reason: '有来源' }] }],
    candidate_assessments: [{ source_id: 'T1', strengths: ['证据明确'], weaknesses: ['范围有限'], recommended_for_backbone: true, reason: '主干清晰' }, { source_id: 'T2', strengths: ['修正口径'], weaknesses: [], recommended_for_backbone: false, reason: '适合作补充' }, { source_id: 'T3', strengths: ['风险全面'], weaknesses: ['定性'], recommended_for_backbone: false, reason: '适合作风险段' }],
    backbone: 'T1', adopted: [{ source_id: 'T2', part: '口径修正', reason: '经复核' }, { source_id: 'T3', part: '风险段', reason: '补充盲点' }], rejected: [{ source_id: 'T3', part: '未证实的程度判断', reason: '证据不足' }], conflicts: [{ issue: '口径差异', positions: [{ source_id: 'T1', position: '旧口径' }, { source_id: 'T2', position: '新口径' }], resolution: '采用经核验的新口径', status: 'resolved' }], unresolved_risks: ['定量数据不足'], synthesis_brief: '以甲为主干，融入乙的口径修正和丙的风险段。',
  }
  const synthesis = { title: '测试任务最终报告', executive_summary: '结论：A1（经修订口径）并关注风险。', final_markdown: '# 测试任务最终报告\n\n## 结论\n\nA1（经修订口径）。\n\n## 风险\n\nC1 及应对。\n\n## 局限\n\n定量数据不足。', source_map: [{ section: '结论', sources: ['T1', 'T2'] }, { section: '风险', sources: ['T3'] }], unresolved_risks: ['定量数据不足'], quality_statement: '达到任务既定验收标准，风险已披露。', verification: ['核对证据与引用一致'] }
  const replies = [J(triage), J(plan), J(resultA), J(review), J(resultB), J(review), J(resultC), J(review), J(adjudication), J(synthesis)]
  const { coordinator, workspace, exec, captured } = await fakeCtx(replies)
  const started = await coordinator.start({ mission_json: J(mission), team_json: teamArgs() }, exec)
  assert.equal(started.data.expert_count, 3)
  assert.equal(started.data.leader.id, undefined)
  const id = started.data.mission_id
  assert.equal((await coordinator.leader({ mission_id: id, stage: 'triage' }, exec)).data.status, 'ready_for_plan')
  assert.equal((await coordinator.leader({ mission_id: id, stage: 'plan' }, exec)).data.status, 'executing')
  // T2 depends on T1 and is not ready before T1 passes.
  await assert.rejects(() => coordinator.expert({ mission_id: id, node_id: 'T2' }, exec), /前置节点尚未通过/)
  await coordinator.expert({ mission_id: id, node_id: 'T1' }, exec)
  let reviewed = await coordinator.leader({ mission_id: id, stage: 'review', node_id: 'T1' }, exec)
  assert.equal(reviewed.data.nodes.find(n => n.id === 'T1').status, 'passed')
  await coordinator.expert({ mission_id: id, node_id: 'T2' }, exec)
  await coordinator.leader({ mission_id: id, stage: 'review', node_id: 'T2' }, exec)
  await coordinator.expert({ mission_id: id, node_id: 'T3' }, exec)
  reviewed = await coordinator.leader({ mission_id: id, stage: 'review', node_id: 'T3' }, exec)
  assert.equal(reviewed.data.status, 'ready_for_adjudication')
  const adj = await coordinator.leader({ mission_id: id, stage: 'adjudicate' }, exec)
  assert.equal(adj.data.status, 'adjudicated')
  const done = await coordinator.leader({ mission_id: id, stage: 'synthesize' }, exec)
  assert.equal(done.data.status, 'delivered')
  const final = await fs.readFile(path.join(workspace, '.zongcai-en/runs', id, 'final/deliverable.md'), 'utf8')
  assert.match(final, /最终报告/)
  assert.match(final, /定量数据不足/)
  const record = await fs.readFile(path.join(workspace, '.zongcai-en/runs', id, 'final/adjudication-and-synthesis.md'), 'utf8')
  assert.match(record, /Backbone deliverable: T1/)
  const state = await coordinator.loadForExec({ mission_id: id }, exec)
  assert.equal(Object.values(state.state.nodes).length, 3)
  assert.ok(Object.values(state.state.nodes).every(n => n.status === 'passed' && n.attempts === 1))
  const calls = captured.filter(x => x.kind === 'activation').map(x => x.spec)
  assert.equal(calls.length, 10)
  assert.ok(calls.every(c => c.agentPreset === 'zongcai-en-role' && c.delivery === 'caller' && c.maxDepth === 1))
  assert.ok(calls.every(c => !Object.hasOwn(c, 'outputSchema')), 'DSH 0.4 removed outputSchema from subagent requests')
  assert.deepEqual(calls.map(c => c.agentOptions.model), ['leader-strong', 'leader-strong', 'm-a', 'leader-strong', 'm-b', 'leader-strong', 'm-c', 'leader-strong', 'leader-strong', 'leader-strong'])
  assert.ok(calls.every(c => c.agentOptions.provider === 'provider-x'))
  // Stored roster and result remain valid JSON.
  const saved = JSON.parse(await fs.readFile(path.join(workspace, '.zongcai-en/runs', id, 'mission.json'), 'utf8'))
  assert.equal(saved.team.experts.length, 3)
})

test('少于三位专家时拒绝创建，不产生任务目录', async () => {
  const { coordinator, workspace, exec } = await fakeCtx([])
  await assert.rejects(() => coordinator.start({ mission_json: J(mission), team_json: J({ leader, experts: [expert('a'), expert('b')] }) }, exec), /硬下限 3/)
  await assert.rejects(() => fs.stat(path.join(workspace, '.zongcai-en')), /ENOENT/)
})

test('缺少 Leader 时拒绝创建', async () => {
  const { coordinator, workspace, exec } = await fakeCtx([])
  await assert.rejects(() => coordinator.start({ mission_json: J(mission), team_json: J({ experts: [expert('a'), expert('b'), expert('c')] }) }, exec), /team.leader/)
  await assert.rejects(() => fs.stat(path.join(workspace, '.zongcai-en')), /ENOENT/)
})

test('不合理的任务经总裁诊断后必须取得任务提出者决定', async () => {
  const triage = {
    verdict: 'revise', assessment: '预算与目标冲突', rationale: '现有预算不可能覆盖全部范围',
    recommended_changes: ['缩减为高优先级范围'], proposed_charter: { objective: '缩窄后的目标', scope: '仅第一阶段' },
    user_options: [{ label: '同意缩窄范围', description: '按新范围执行', effect: 'approve_revised' }, { label: '取消', description: '不执行', effect: 'cancel' }],
  }
  const { coordinator, workspace, exec, captured } = await fakeCtx([J(triage)], [{ selected: ['同意缩窄范围'] }])
  const id = (await coordinator.start({ mission_json: J(mission), team_json: teamArgs() }, exec)).data.mission_id
  const out = await coordinator.leader({ mission_id: id, stage: 'triage' }, exec)
  assert.equal(out.data.status, 'ready_for_plan')
  assert.equal(out.data.user_decision, 'approve_revised')
  const q = captured.find(x => x.kind === 'userQuestions').q
  assert.match(q.questions[0].question, /预算与目标冲突/)
  assert.equal(q.questions[0].options[0].label, '同意缩窄范围')
  const loaded = await coordinator.loadForExec({ mission_id: id }, exec)
  assert.equal(loaded.state.charter.scope, '仅第一阶段')
  assert.equal(loaded.state.decision.source, 'user_question')
})

test('用户跳过决策时任务保持暂停，主持人不能越过决定门', async () => {
  const triage = { verdict: 'clarify', assessment: '关键数据未知', recommended_changes: ['补充数据来源'], user_options: [{ label: '暂缓', effect: 'needs_more_info' }, { label: '取消', effect: 'cancel' }] }
  const { coordinator, exec } = await fakeCtx([J(triage)], [])
  const id = (await coordinator.start({ mission_json: J(mission), team_json: teamArgs() }, exec)).data.mission_id
  const out = await coordinator.leader({ mission_id: id, stage: 'triage' }, exec)
  assert.equal(out.data.status, 'awaiting_decision')
  assert.equal(out.data.awaiting_user_decision, true)
  await assert.rejects(() => coordinator.leader({ mission_id: id, stage: 'plan' }, exec), /当前状态为 awaiting_decision|总裁作战方案|没有返回/)
  const impossible = await coordinator.decide({ mission_id: id, effect: 'proceed_original', user_statement: '强行继续' }, exec)
    .catch(e => e)
  assert.match(String(impossible), /没有提供/)
  await coordinator.decide({ mission_id: id, effect: 'approve_revised', user_statement: '用户说：先按你建议的来' }, exec)
  assert.equal((await coordinator.loadForExec({ mission_id: id }, exec)).state.status, 'ready_for_plan')
})

function fakeCapabilityDiscovery() {
  const calls = { discover: [], execute: [] }
  return {
    calls,
    capabilityDiscovery: {
      async discover(need) {
        calls.discover.push(need)
        const candidate = {
          candidateId: 'C1', source: 'github', sourceLabel: 'GitHub',
          name: 'example/pdf-skill', title: 'example/pdf-skill',
          url: 'https://github.com/example/pdf-skill',
          commit: 'a'.repeat(40), stars: 120, score: 78.5,
          detectedKinds: need.kind === 'model_api' ? ['code_package'] : [need.kind],
          skillFiles: need.kind === 'skill' ? ['SKILL.md'] : [],
          reasons: ['类型匹配', '固定提交已解析'], caveats: ['第三方软件，未审计'],
        }
        if (need.workflow_algorithm === true) {
          Object.assign(candidate, {
            source: 'bundled_catalog', sourceLabel: '内置目录',
            name: 'workflow-algorithm-package', title: 'workflow-algorithm-package',
            installMode: need.kind === 'skill' ? 'skill' : 'source',
            freeOpenSource: true, license: 'Apache-2.0',
            installPackage: null, installVersion: null,
          })
        }
        return {
          searchedAt: new Date().toISOString(), queries: need.search_queries,
          github: { status: 'ok', attempts: need.search_queries.map(q => ({ query: q, ok: true, count: 1 })), candidateCount: 1 },
          pluginMarket: { status: 'not_configured', reason: 'DSH 插件市场已启用但未配置索引', indexes: [], attempts: [], candidateCount: 0 },
          suggestion: `建议优先评估 C1：${need.need}`, recommendedCandidateId: 'C1', candidates: [candidate],
          requestedActions: ['下载并安装候选'], risk: { level: 'medium', notes: ['需审批'] },
        }
      },
      async executeApproved(workspace, state, app, candidate) {
        calls.execute.push({ appId: app.id, candidateId: candidate.candidateId, kind: app.need.kind })
        return { status: 'downloaded', detail: '已下载到任务 vendor 目录', vendorPath: `${path.relative(workspace, state.run_dir).replaceAll('\\', '/')}/vendor/${app.id}/example`, installHints: ['未执行安装脚本'] }
      },
    },
  }
}

test('专家发现阻塞能力缺口：自动检索→申请→等待用户批准→批准后下载并恢复任务', async () => {
  const plan = {
    strategy: '分工', quality_weights: {},
    nodes: [
      { id: 'T1', title: '处理 PDF', owner: 'a', task: '读取 PDF 并总结', acceptance_criteria: ['摘要准确'] },
      { id: 'T2', title: '复核', owner: 'b', task: '复核', acceptance_criteria: ['完成复核'] },
      { id: 'T3', title: '风险', owner: 'c', task: '评估风险', acceptance_criteria: ['列出风险'] },
    ],
  }
  const triage = { verdict: 'proceed', assessment: '可执行', rationale: '明确', capability_needs: [] }
  const blockingResult = { summary: '缺少 PDF 技能，尚未完成', content: '仅完成初步说明，需 PDF 技能。', capability_needs: [{ kind: 'skill', need: '解析 PDF 的技能包', why: '节点要求读取 PDF', search_queries: ['pdf extraction skill'], blocking: true }] }
  const retryResult = { summary: '使用批准下载的能力完成分析', content: '分析完成', capability_needs: [] }
  const pass = { verdict: 'pass', score: 88, feedback: '通过', capability_needs: [] }
  const fake = fakeCapabilityDiscovery()
  const replies = [J(triage), J(plan), J(blockingResult), J(retryResult), J(pass)]
  const { coordinator, workspace, exec, captured } = await fakeCtx(replies, [], { capabilityDiscovery: fake.capabilityDiscovery })
  const missionId = (await coordinator.start({ mission_json: J(mission), team_json: teamArgs() }, exec)).data.mission_id
  await coordinator.leader({ mission_id: missionId, stage: 'triage' }, exec)
  await coordinator.leader({ mission_id: missionId, stage: 'plan' }, exec)

  let out = await coordinator.expert({ mission_id: missionId, node_id: 'T1' }, exec)
  assert.equal(out.data.status, 'awaiting_capability')
  assert.equal(out.data.nodes.find(n => n.id === 'T1').status, 'needs_rework')
  assert.equal(fake.calls.discover.length, 1)
  assert.deepEqual(fake.calls.discover[0].search_queries, ['pdf extraction skill'])
  const app = out.data.capabilities.applications[0]
  assert.equal(app.application_id, 'APP-001')
  assert.equal(app.status, 'pending_user_approval')
  assert.equal(app.need.blocking, true)
  assert.equal(app.recommendation.candidate_id, 'C1')
  assert.equal(app.sources.plugin_market.status, 'not_configured')
  assert.match(out.message, /自动能力检索已完成/)
  // 用户没批准前，任何派工/评审都被状态门挡住，也不会调用执行器。
  await assert.rejects(() => coordinator.expert({ mission_id: missionId, node_id: 'T1' }, exec), /awaiting_capability/)
  await assert.rejects(() => coordinator.leader({ mission_id: missionId, stage: 'review', node_id: 'T1' }, exec), /awaiting_capability/)
  assert.equal(fake.calls.execute.length, 0)
  const savedApp = JSON.parse(await fs.readFile(path.join(workspace, '.zongcai-en/runs', missionId, 'capabilities/APP-001/application.json'), 'utf8'))
  assert.equal(savedApp.recommendedCandidateId, 'C1')
  const ledger = await fs.readFile(path.join(workspace, '.zongcai-en/runs', missionId, 'ledger.jsonl'), 'utf8')
  assert.match(ledger, /"type":"capability\/discovered"/)

  out = await coordinator.decideCapability({ mission_id: missionId, application_id: 'APP-001', action: 'approve', user_statement: '我同意下载安装推荐的 C1 技能包', candidate_id: 'C1' }, exec)
  assert.equal(out.data.status, 'executing')
  assert.equal(out.data.capabilities.applications[0].status, 'downloaded')
  assert.deepEqual(fake.calls.execute, [{ appId: 'APP-001', candidateId: 'C1', kind: 'skill' }])
  assert.ok(out.data.ready_nodes.includes('T1'))
  const decision = JSON.parse(await fs.readFile(path.join(workspace, '.zongcai-en/runs', missionId, 'capabilities/APP-001/decision.json'), 'utf8'))
  assert.equal(decision.candidate_id, 'C1')
  assert.match(decision.user_statement, /同意/)

  // 恢复后重新派工；新能力资产出现在专家提示中，专家实际使用后正常提交评审。
  out = await coordinator.expert({ mission_id: missionId, node_id: 'T1' }, exec)
  assert.equal(out.data.status, 'executing')
  assert.equal(out.data.nodes.find(n => n.id === 'T1').status, 'submitted')
  assert.equal(out.data.capabilities.applications[0].status, 'downloaded')
  const activations = captured.filter(x => x.kind === 'activation').map(x => x.spec.prompt[0].text)
  assert.match(activations.at(-1), /Capability assets approved by the user/)
  assert.match(activations.at(-1), /vendor\/APP-001\/example/)
  assert.match(activations.at(-1), /未执行安装脚本/)
  out = await coordinator.leader({ mission_id: missionId, stage: 'review', node_id: 'T1' }, exec)
  assert.equal(out.data.nodes.find(n => n.id === 'T1').status, 'passed')
})

test('总裁在诊断阶段报告阻塞性能力缺口：自动检索后停门，用户拒绝才恢复', async () => {
  const triage = {
    verdict: 'proceed', assessment: '需要视觉模型', rationale: '任务合理但缺接入',
    capability_needs: [{ kind: 'model_api', need: '支持视觉输入的模型 API/SDK', why: '必须理解图片', search_queries: ['official vision sdk image understanding'], blocking: true }],
  }
  const fake = fakeCapabilityDiscovery()
  const { coordinator, exec } = await fakeCtx([J(triage)], [], { capabilityDiscovery: fake.capabilityDiscovery })
  const id = (await coordinator.start({ mission_json: J(mission), team_json: teamArgs() }, exec)).data.mission_id
  let out = await coordinator.leader({ mission_id: id, stage: 'triage' }, exec)
  assert.equal(out.data.status, 'awaiting_capability')
  assert.equal(out.data.capabilities.pending_user_approval, 1)
  assert.match(out.message, /阻塞性的软件能力缺口/)
  await assert.rejects(() => coordinator.leader({ mission_id: id, stage: 'plan' }, exec), /awaiting_capability/)
  out = await coordinator.decideCapability({ mission_id: id, application_id: 'APP-001', action: 'reject', user_statement: '暂不使用，先拒绝这个申请' }, exec)
  assert.equal(out.data.status, 'ready_for_plan')
  assert.equal(out.data.capabilities.applications[0].status, 'rejected')
  assert.equal(fake.calls.execute.length, 0)
})

test('模型 API 申请：用户批准后仍需人工接入；确认可用后才解除阻塞', async () => {
  const triage = {
    verdict: 'proceed', assessment: '需要模型 API', rationale: '任务合理',
    capability_needs: [{ kind: 'model_api', need: '官方视觉模型 SDK', why: '任务含图片输入', search_queries: ['official vision sdk'], blocking: true }],
  }
  const fake = fakeCapabilityDiscovery()
  fake.capabilityDiscovery.executeApproved = async () => ({ status: 'awaiting_manual_install', detail: '请在 DSH 手工配置 API', requestedSteps: ['配置后确认'] })
  const { coordinator, exec } = await fakeCtx([J(triage)], [], { capabilityDiscovery: fake.capabilityDiscovery })
  const id = (await coordinator.start({ mission_json: J(mission), team_json: teamArgs() }, exec)).data.mission_id
  await coordinator.leader({ mission_id: id, stage: 'triage' }, exec)
  let out = await coordinator.decideCapability({ mission_id: id, application_id: 'APP-001', action: 'approve', user_statement: '同意采用推荐 SDK 并手工接入 API' }, exec)
  assert.equal(out.data.status, 'awaiting_capability')
  assert.equal(out.data.capabilities.applications[0].status, 'awaiting_manual_install')
  await assert.rejects(() => coordinator.leader({ mission_id: id, stage: 'plan' }, exec), /awaiting_capability/)
  out = await coordinator.decideCapability({ mission_id: id, application_id: 'APP-001', action: 'confirm_installed', user_statement: '我已经在 DSH 配置好 API，当前可用' }, exec)
  assert.equal(out.data.status, 'ready_for_plan')
  assert.equal(out.data.capabilities.applications[0].status, 'installed')
  assert.equal(out.data.capabilities.applications[0].user_confirmation.action, 'confirm_installed')
})

test('任务需求先匹配内置目录：SymPy受信wheel自动批准→隔离安装→直接恢复计划', async () => {
  const calls = []
  const commandRunner = async (cmd, args, opts) => {
    calls.push({ cmd, args })
    if (args.includes('--version')) return { code: 0, stdout: 'Python 3.12.0', stderr: '' }
    const target = args[args.indexOf('--target') + 1]
    const report = args[args.indexOf('--report') + 1]
    await fs.mkdir(target, { recursive: true })
    await fs.writeFile(report, JSON.stringify({ install: [{ metadata: { name: 'sympy', version: '1.14.0' } }] }))
    return { code: 0, stdout: 'Successfully installed sympy-1.14.0', stderr: '' }
  }
  const discovery = new CapabilityDiscovery({ get() {} }, { fetch: async () => { throw new Error('offline catalog test') }, sleep: async () => {}, now: () => new Date('2026-12-27T04:00:00Z'), minGithubSearchIntervalMs: 0, commandRunner, pythonExecutable: 'python' })
  const triage = {
    verdict: 'proceed', assessment: '任务可执行，需要符号/量纲验证', rationale: '结论要求可验证推导',
    capability_needs: [{ kind: 'code_package', need: 'SymPy 符号计算与量纲验证', why: '需要确定性公式推导', search_queries: ['sympy symbolic math'], blocking: true }],
  }
  const { coordinator, exec, workspace } = await fakeCtx([J(triage)], [], { capabilityDiscovery: discovery })
  const id = (await coordinator.start({ mission_json: J(mission), team_json: teamArgs() }, exec)).data.mission_id
  let out = await coordinator.leader({ mission_id: id, stage: 'triage' }, exec)
  assert.equal(out.data.status, 'ready_for_plan')
  let app = out.data.capabilities.applications[0]
  assert.equal(app.sources.catalog.status, 'ok')
  assert.equal(app.sources.catalog.offline, true)
  assert.equal(app.sources.github.status, 'skipped_catalog_match')
  assert.equal(app.sources.catalog.matched, true)
  assert.equal(app.sources.catalog.fallback_triggered, false)
  assert.equal(app.recommendation.source, 'bundled_catalog')
  assert.equal(app.recommendation.name, 'sympy/sympy')
  assert.equal(app.recommendation.install_mode, 'python-wheel')
  assert.equal(app.recommendation.install_scope, 'task-local')
  assert.match(app.requested_actions.join(' '), /二进制wheel/)
  assert.equal(app.auto_approved, true)
  assert.equal(app.auto_approval_policy.policy, 'trusted_python_wheel')
  assert.equal(app.user_decision.mode, 'automatic_policy')
  assert.equal(app.status, 'installed')
  assert.equal(app.execution.status, 'installed')
  assert.equal(app.execution.pythonPath, `.zongcai-en/runs/${id}/runtime/python/site-packages`)
  assert.deepEqual(app.execution.installedPackages, [{ name: 'sympy', version: '1.14.0' }])
  assert.equal(calls.filter(c => c.args.includes('pip')).length, 1, 'first trusted mirror succeeds; no retries or human approval needed')
  assert.ok(out.data.capabilities.catalog.totalEntries >= 290)
  assert.match(out.message, /预先授权的免确认策略|受信开源能力/)
  assert.ok(calls.some(c => c.args.includes('--only-binary=:all:') && c.args.includes('sympy==1.14.0') && c.args.includes(DEFAULT_PYPI_INDEXES[0])))
  assert.ok((await fs.stat(path.join(workspace, app.execution.pythonPath))).isDirectory())
  assert.equal((await coordinator.status({ mission_id: id }, exec)).data.capabilities.pending_user_approval, 0)
})

test('主持人可离线检索内置目录：按任务词返回包、许可证与安装方式；不产生安装副作用', async () => {
  const { coordinator, exec } = await fakeCtx([])
  let out = await coordinator.catalogSearch({ query: 'OpenFOAM CFD simulation', limit: 3 }, exec)
  assert.equal(out.ok, true)
  assert.equal(out.data.offline, true)
  assert.match(out.data.results[0].name, /foam-agent$/i)
  assert.equal(out.data.results[0].license, 'MIT')
  assert.match(out.data.results[0].install_mode, /manual/)
  assert.ok(out.data.results[0].url.startsWith('https://github.com/'))
  out = await coordinator.catalogSearch({ query: 'paper to editable pptx journal club', kind: 'skill', limit: 3 }, exec)
  assert.equal(out.data.results[0].name.toLowerCase(), 'rimagination/easyslides')
  assert.equal(out.data.results[0].install_mode, 'skill')
  assert.ok(out.data.results[0].categories.includes('presentation'))
  assert.match(out.message, /不是已安装/)
  out = await coordinator.catalogSearch({ query: 'n8n automation workflow', limit: 10 }, exec)
  assert.ok(out.data.results.every(c => c.name !== 'n8n-io/n8n'))
})

test('简单任务选择 direct：跳过计划与多节点工作流，直接执行交付并记录统计经验', async () => {
  const triage = {
    verdict: 'proceed', workflow_mode: 'direct', complexity: 'simple', estimated_nodes: 1,
    workflow_rationale: '单步摘要任务，无需多节点工作流',
    assessment: '任务明确，可直接完成', rationale: '单步', issues: [], assumptions: [],
    recommended_changes: [], user_options: [],
    proposed_charter: { objective: mission.objective, scope: '直接执行', deliverables: mission.deliverables, acceptance_criteria: mission.acceptance_criteria },
  }
  const synthesis = {
    title: '直接执行成品', executive_summary: '已完成摘要',
    final_markdown: '# 直接执行成品\n\n## 结论\n\n单步完成。',
    artifacts: [{ path: 'outputs/direct.txt', description: '直接执行生成的文本' }],
    source_map: [], unresolved_risks: [], quality_statement: '单步任务已自检',
    verification: ['已检查产物存在'], capability_needs: [],
  }
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'zongcai-evolution-'))
  const { coordinator, workspace, exec, captured } = await fakeCtx([J(triage), J(synthesis)], [], { evolution: { dataDir } })
  const id = (await coordinator.start({ mission_json: J(mission), team_json: teamArgs() }, exec)).data.mission_id
  await fs.mkdir(path.join(workspace, 'outputs'), { recursive: true })
  await fs.writeFile(path.join(workspace, 'outputs', 'direct.txt'), 'done')
  const tri = await coordinator.leader({ mission_id: id, stage: 'triage' }, exec)
  assert.equal(tri.data.status, 'ready_for_direct')
  assert.equal(tri.data.workflow_mode, 'direct')
  assert.equal(tri.data.complexity, 'simple')
  assert.equal(tri.data.estimated_nodes, 1)
  await assert.rejects(() => coordinator.leader({ mission_id: id, stage: 'plan' }, exec), /只有 ready_for_plan/)
  const done = await coordinator.leader({ mission_id: id, stage: 'direct' }, exec)
  assert.equal(done.data.status, 'delivered')
  assert.equal(done.data.has_plan, false)
  assert.equal(done.data.files.final.workflow_mode, 'direct')
  const loaded = await coordinator.loadForExec({ mission_id: id }, exec)
  assert.equal(Object.keys(loaded.state.nodes).length, 0)
  const record = await fs.readFile(path.join(workspace, '.zongcai-en/runs', id, 'final/adjudication-and-synthesis.md'), 'utf8')
  assert.match(record, /Execution mode: direct/)
  assert.match(record, /单步摘要任务，无需多节点工作流/)
  assert.equal(captured.filter(x => x.kind === 'activation').length, 2, 'direct only runs triage + one direct execution')
  const artifact = done.data.files.final.artifact_checks.find(x => x.path === 'outputs/direct.txt')
  assert.equal(artifact.exists, true)
  const exps = (await fs.readFile(path.join(dataDir, 'experiences.jsonl'), 'utf8')).trim().split(/\r?\n/).map(JSON.parse)
  assert.equal(exps.length, 1)
  assert.equal(exps[0].workflow_mode, 'direct')
  assert.equal(exps[0].delivered, true)
  assert.equal(Object.hasOwn(exps[0], 'title'), false, 'experience records must not contain mission text')
})

test('工作流任务选择拓扑与优化算法，规划阶段传递约简并写入优化结果', async () => {
  const triage = {
    verdict: 'proceed', workflow_mode: 'workflow', complexity: 'complex', estimated_nodes: 4,
    workflow_rationale: '多来源证据需要并行采集、交叉复核与综合', topology: 'parallel_dag',
    optimization_goal: 'speed', optimization_algorithms: ['dag-toposort', 'flash-dag-parallel', 'aflow-mcts'],
    optimization_rationale: '独立来源并行，复杂方案用 AFlow 思路择优',
    assessment: '任务明确', rationale: '多步任务', issues: [], assumptions: [], recommended_changes: [], user_options: [],
  }
  const node = (id, owner, deps, task) => ({ id, title: id, owner, task, depends_on: deps, deliverable: '交付物', acceptance_criteria: ['可检查'] })
  const plan = {
    restated_goal: '完成分析与报告', strategy: '并行采集后综合', quality_weights: {},
    nodes: [
      node('T1', 'a', [], '收集证据'),
      node('T2', 'b', ['T1'], '分析证据'),
      node('T3', 'c', ['T1', 'T2'], '独立复核'),
      node('T4', 'a', [], '准备补充材料'),
    ],
    capability_needs: [],
  }
  const fake = fakeCapabilityDiscovery()
  const { coordinator, exec } = await fakeCtx([J(triage), J(plan)], [], { capabilityDiscovery: fake.capabilityDiscovery, workflowAcquisition: true })
  const id = (await coordinator.start({ mission_json: J(mission), team_json: teamArgs() }, exec)).data.mission_id
  const tri = await coordinator.leader({ mission_id: id, stage: 'triage' }, exec)
  assert.equal(tri.data.status, 'ready_for_plan')
  assert.equal(tri.data.topology, 'parallel_dag')
  assert.equal(tri.data.optimization_goal, 'speed')
  assert.ok(tri.data.optimization_algorithms.includes('dag-toposort'))
  assert.ok(tri.data.optimization_algorithms.includes('flash-dag-parallel'))
  assert.ok(tri.data.optimization_algorithms.includes('aflow-mcts'))
  assert.equal(tri.data.workflow_acquisition.statuses.length, 3, 'selected free/open-source algorithm packages are acquired before plan')
  assert.ok(tri.data.workflow_acquisition.statuses.every(x => x.status === 'downloaded'))
  assert.ok(fake.calls.discover.every(n => n.workflow_algorithm === true), 'acquisition uses algorithm-marked needs')
  const planned = await coordinator.leader({ mission_id: id, stage: 'plan' }, exec)
  assert.equal(planned.data.status, 'executing')
  const opt = planned.data.workflow_optimization
  assert.equal(opt.original_edges, 3)
  assert.equal(opt.reduced_edges, 2)
  assert.equal(opt.edge_reduction, 1)
  assert.equal(opt.parallel_width, 2)
  assert.equal(opt.critical_path_length, 3)
  assert.deepEqual(opt.layers[0].sort(), ['T1', 'T4'])
  const loaded = await coordinator.loadForExec({ mission_id: id }, exec)
  assert.deepEqual(loaded.state.nodes.T3.depends_on, ['T2'])
  assert.equal(loaded.state.plan.nodes.length, 4)
  assert.equal(loaded.state.workflow_acquisition.applications.length, 3)
})

const tolerantTriage = () => ({ verdict: 'proceed', assessment: '可执行', workflow_mode: 'workflow', complexity: 'moderate', topology: 'dag', optimization_goal: 'balanced', optimization_algorithms: ['dag-toposort'], estimated_nodes: 3 })
const simpleAdjudication = (backbone, sourceIds) => ({
  candidate_assessments: sourceIds.map(id => ({ source_id: id, strengths: ['有成果'], weaknesses: [], recommended_for_backbone: id === backbone, reason: id === backbone ? '主干' : '补充' })),
  backbone, adopted: [], rejected: [], conflicts: [], unresolved_risks: [], synthesis_brief: '按裁决综合', data_gaps: [],
})
const simpleSynthesis = (title, body, gaps = []) => ({
  title, executive_summary: '摘要', final_markdown: `# ${title}\n\n${body}`, source_map: [], unresolved_risks: [], quality_statement: '说明', verification: ['已核对'], data_gaps: gaps,
})

test('数据缺口容错：带缺口通过不阻塞后续；软依赖在未完成时继续并在最终稿自动披露缺口', async () => {
  const plan = {
    strategy: '先收集数据，再分析并做独立风险审查', quality_weights: { 证据: 50, 完整性: 30, 风险: 20 },
    nodes: [
      { id: 'T1', title: '行业数据检索', owner: 'a', task: '检索行业数据', acceptance_criteria: ['列出可得数据与缺口'], deliverable: '数据笔记' },
      { id: 'T2', title: '结论分析', owner: 'b', task: '基于已有数据形成结论', depends_on: ['T1'], critical_depends_on: [], acceptance_criteria: ['结论与可得数据一致'], deliverable: '分析' },
      { id: 'T3', title: '风险审查', owner: 'c', task: '独立风险审查', acceptance_criteria: ['列出风险'], deliverable: '风险清单' },
    ],
  }
  const resultA = { summary: '已获取部分行业数据', content: '公共来源仅披露部分数据。', completion_status: 'completed_with_gaps', data_gaps: [{ gap: '2026 年细分市场规模', why_unavailable: '公开来源未披露', impact: '规模测算置信度下降', severity: 'limited' }] }
  const reviewGap = { verdict: 'pass_with_gaps', score: 80, feedback: '核心方法成立，缺口已披露；停止继续搜索', data_gaps: [] }
  const resultB = { summary: '带缺口形成结论', content: '基于可得数据形成结论。', limitations: ['规模数据不完整'] }
  const resultC = { summary: '风险清单', content: '列出风险。' }
  const pass = { verdict: 'pass', score: 85, feedback: '通过' }
  const replies = [
    J(tolerantTriage()), J(plan), J(resultA), J(reviewGap), J(resultB), J(pass), J(resultC), J(pass),
    J(simpleAdjudication('T2', ['T1', 'T2', 'T3'])),
    J(simpleSynthesis('带缺口研究报告', '结论基于可得数据。\n\n## 局限\n\n2026 市场规模未披露。', [{ gap: '2026 市场规模', impact: '规模结论置信度下降' }])),
  ]
  const { coordinator, workspace, exec, captured } = await fakeCtx(replies)
  const id = (await coordinator.start({ mission_json: J(mission), team_json: teamArgs() }, exec)).data.mission_id
  await coordinator.leader({ mission_id: id, stage: 'triage' }, exec)
  await coordinator.leader({ mission_id: id, stage: 'plan' }, exec)
  await coordinator.expert({ mission_id: id, node_id: 'T1' }, exec)
  let reviewed = await coordinator.leader({ mission_id: id, stage: 'review', node_id: 'T1' }, exec)
  assert.equal(reviewed.data.nodes.find(n => n.id === 'T1').status, 'passed_with_gaps')
  assert.equal(reviewed.data.status, 'executing')
  assert.equal(reviewed.data.data_gaps[0].gap, '2026 年细分市场规模')
  // T2 has only a soft dependency on T1: it must still run and receive T1's gap report.
  await coordinator.expert({ mission_id: id, node_id: 'T2' }, exec)
  const promptT2 = captured.filter(x => x.kind === 'activation').at(-1).spec.prompt[0].text
  assert.match(promptT2, /Data gaps/)
  assert.match(promptT2, /2026 年细分市场规模/)
  await coordinator.leader({ mission_id: id, stage: 'review', node_id: 'T2' }, exec)
  await coordinator.expert({ mission_id: id, node_id: 'T3' }, exec)
  reviewed = await coordinator.leader({ mission_id: id, stage: 'review', node_id: 'T3' }, exec)
  assert.equal(reviewed.data.status, 'ready_for_adjudication')
  await coordinator.leader({ mission_id: id, stage: 'adjudicate' }, exec)
  const done = await coordinator.leader({ mission_id: id, stage: 'synthesize' }, exec)
  assert.equal(done.data.status, 'delivered')
  const final = await fs.readFile(path.join(workspace, '.zongcai-en/runs', id, 'final/deliverable.md'), 'utf8')
  assert.match(final, /Data gaps and unfinished items \(system record\)/)
  assert.match(final, /2026 年细分市场规模/)
  const manifest = JSON.parse(await fs.readFile(path.join(workspace, '.zongcai-en/runs', id, 'manifest.json'), 'utf8'))
  assert.equal(manifest.node_status_counts.passed_with_gaps, 1)
  assert.ok(manifest.data_gaps.some(gap => gap.gap === '2026 年细分市场规模'))
})

test('关键依赖失败自动跳过下游，独立节点继续完成并生成带跳过原因的最终说明', async () => {
  const plan = {
    strategy: '先获取关键数据，再建模；风险审查独立执行', quality_weights: { 证据: 60, 风险: 40 },
    nodes: [
      { id: 'T1', title: '关键行业数据', owner: 'a', task: '获取关键行业数据', acceptance_criteria: ['取得关键数据'], deliverable: '数据表' },
      { id: 'T2', title: '关键数据建模', owner: 'b', task: '基于关键数据建模', depends_on: ['T1'], critical_depends_on: ['T1'], acceptance_criteria: ['完成模型'], deliverable: '模型' },
      { id: 'T3', title: '独立风险清单', owner: 'c', task: '独立风险审查', acceptance_criteria: ['列出风险'], deliverable: '风险清单' },
    ],
  }
  const resultA = { summary: '关键数据无法获得', content: '公开渠道与授权渠道均无法取得该年度关键数据。', completion_status: 'cannot_complete', data_gaps: [{ gap: '关键年度数据', why_unavailable: '公开渠道未披露，授权渠道不可用', impact: '无法建模' }] }
  const reviewIncomplete = { verdict: 'incomplete', score: 30, feedback: '核心数据不可获得，判定无法完成', defects: ['关键数据缺失'], required_changes: [] }
  const resultC = { summary: '风险清单', content: '列出可做的风险判断。' }
  const pass = { verdict: 'pass', score: 82, feedback: '通过' }
  const replies = [
    J(tolerantTriage()), J(plan), J(resultA), J(resultC), J(pass),
    J(simpleAdjudication('T3', ['T3'])),
    J(simpleSynthesis('带未完成事项的报告', '风险审查已完成；关键建模未完成。')),
  ]
  const { coordinator, workspace, exec, captured } = await fakeCtx(replies)
  const id = (await coordinator.start({ mission_json: J(mission), team_json: teamArgs() }, exec)).data.mission_id
  await coordinator.leader({ mission_id: id, stage: 'triage' }, exec)
  await coordinator.leader({ mission_id: id, stage: 'plan' }, exec)
  await coordinator.expert({ mission_id: id, node_id: 'T1' }, exec)
  let reviewed = await coordinator.leader({ mission_id: id, stage: 'review', node_id: 'T1' }, exec)
  assert.equal(reviewed.data.status, 'executing')
  assert.equal(reviewed.data.nodes.find(n => n.id === 'T1').status, 'incomplete')
  assert.equal(reviewed.data.nodes.find(n => n.id === 'T2').status, 'skipped')
  assert.match(reviewed.data.nodes.find(n => n.id === 'T2').skip_reason, /关键前置节点未完成/)
  const activationsBefore = captured.filter(x => x.kind === 'activation').length
  const skippedCall = await coordinator.expert({ mission_id: id, node_id: 'T2' }, exec)
  assert.match(skippedCall.message, /已因关键前置未完成而跳过/)
  assert.equal(captured.filter(x => x.kind === 'activation').length, activationsBefore)
  await coordinator.expert({ mission_id: id, node_id: 'T3' }, exec)
  reviewed = await coordinator.leader({ mission_id: id, stage: 'review', node_id: 'T3' }, exec)
  assert.equal(reviewed.data.status, 'ready_for_adjudication')
  await coordinator.leader({ mission_id: id, stage: 'adjudicate' }, exec)
  const done = await coordinator.leader({ mission_id: id, stage: 'synthesize' }, exec)
  assert.equal(done.data.status, 'delivered')
  const final = await fs.readFile(path.join(workspace, '.zongcai-en/runs', id, 'final/deliverable.md'), 'utf8')
    assert.match(final, /Incomplete node T1/)
    assert.match(final, /Skipped node T2/)
})

test('数据缺口返工有硬上限：超过 max_gap_reworks 自动转未完成，不再暂停等用户追加尝试', async () => {
  const plan = {
    strategy: '独立节点并进', quality_weights: {},
    nodes: [
      { id: 'T1', title: '数据检索', owner: 'a', task: '检索数据', acceptance_criteria: ['记录缺口'] },
      { id: 'T2', title: '分析', owner: 'b', task: '分析', acceptance_criteria: ['完成分析'] },
      { id: 'T3', title: '审查', owner: 'c', task: '审查', acceptance_criteria: ['完成审查'] },
    ],
  }
  const gapResult = { summary: '数据仍有缺口', content: '已尝试来源仍无关键数据。', completion_status: 'completed_with_gaps', data_gaps: [{ gap: '关键数据', why_unavailable: '公开来源未披露', impact: '结论有限' }] }
  const rework = { verdict: 'rework', score: 60, feedback: '请继续补充关键数据', defects: ['关键数据缺失'], required_changes: ['补充关键数据'] }
  const replies = [J(tolerantTriage()), J(plan), J(gapResult), J(rework), J(gapResult), J(rework)]
  const { coordinator, exec } = await fakeCtx(replies)
  const id = (await coordinator.start({ mission_json: J(mission), team_json: teamArgs(), options_json: J({ max_attempts: 4, max_gap_reworks: 1 }) }, exec)).data.mission_id
  await coordinator.leader({ mission_id: id, stage: 'triage' }, exec)
  await coordinator.leader({ mission_id: id, stage: 'plan' }, exec)
  await coordinator.expert({ mission_id: id, node_id: 'T1' }, exec)
  let reviewed = await coordinator.leader({ mission_id: id, stage: 'review', node_id: 'T1' }, exec)
  assert.equal(reviewed.data.nodes.find(n => n.id === 'T1').status, 'needs_rework')
  assert.equal(reviewed.data.nodes.find(n => n.id === 'T1').gap_rework_count, 1)
  await coordinator.expert({ mission_id: id, node_id: 'T1' }, exec)
  reviewed = await coordinator.leader({ mission_id: id, stage: 'review', node_id: 'T1' }, exec)
  const t1 = reviewed.data.nodes.find(n => n.id === 'T1')
  assert.equal(t1.status, 'incomplete')
  assert.equal(t1.incomplete_code, 'gap_rework_limit')
  assert.equal(t1.gap_rework_count, 2)
  assert.equal(reviewed.data.status, 'executing')
  assert.equal(reviewed.data.escalated, undefined)
  assert.match(reviewed.message, /数据缺口返工已达上限/)
  assert.ok(reviewed.data.incomplete_nodes.some(n => n.id === 'T1'))
})

test('所有节点都没有可用成果时仍交付任务未完成说明，不向裁决/综合角色索要虚假成品', async () => {
  const plan = {
    strategy: '串联关键节点，任一关键前置失败则跳过', quality_weights: {},
    nodes: [
      { id: 'T1', title: '关键数据', owner: 'a', task: '获取关键数据', acceptance_criteria: ['取得数据'] },
      { id: 'T2', title: '关键建模', owner: 'b', task: '建模', depends_on: ['T1'], critical_depends_on: ['T1'], acceptance_criteria: ['完成建模'] },
      { id: 'T3', title: '关键报告', owner: 'c', task: '报告', depends_on: ['T1'], critical_depends_on: ['T1'], acceptance_criteria: ['完成报告'] },
    ],
  }
  const replies = [J(tolerantTriage()), J(plan), '这不是合法 JSON', '这仍不是合法 JSON']
  const { coordinator, workspace, exec, captured } = await fakeCtx(replies)
  const id = (await coordinator.start({ mission_json: J(mission), team_json: teamArgs() }, exec)).data.mission_id
  await coordinator.leader({ mission_id: id, stage: 'triage' }, exec)
  await coordinator.leader({ mission_id: id, stage: 'plan' }, exec)
  await assert.rejects(() => coordinator.expert({ mission_id: id, node_id: 'T1' }, exec), /不符合 JSON 契约/)
  const settled = await coordinator.expert({ mission_id: id, node_id: 'T1' }, exec)
  assert.equal(settled.data.status, 'ready_for_adjudication')
  assert.equal(settled.data.nodes.find(n => n.id === 'T1').status, 'incomplete')
  assert.equal(settled.data.nodes.find(n => n.id === 'T2').status, 'skipped')
  const activationsBefore = captured.filter(x => x.kind === 'activation').length
  const done = await coordinator.leader({ mission_id: id, stage: 'adjudicate' }, exec)
  assert.equal(done.data.status, 'delivered')
  assert.equal(captured.filter(x => x.kind === 'activation').length, activationsBefore)
  const final = await fs.readFile(path.join(workspace, '.zongcai-en/runs', id, 'final/deliverable.md'), 'utf8')
  assert.match(final, /Mission incomplete/)
    assert.match(final, /Incomplete node T1/)
  const manifest = JSON.parse(await fs.readFile(path.join(workspace, '.zongcai-en/runs', id, 'manifest.json'), 'utf8'))
  assert.equal(manifest.unfinished, true)
})
